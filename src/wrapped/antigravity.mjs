import fs from "node:fs";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { BinaryReader } from "@bufbuild/protobuf/wire";

// Unofficial field map: github.com/miiiiiiich/agent-walker/blob/main/docs/agy.md
// Only select the required metadata; payloads, commands and transcripts are not queried.
function fields(data, numbers) {
  const values = {};
  if (!Buffer.isBuffer(data) && !(data instanceof Uint8Array)) return values;
  const reader = new BinaryReader(data);
  while (reader.pos < reader.len) {
    const [tag, type] = reader.tag();
    if (numbers.includes(tag) && type === 0) values[tag] = Number(reader.uint64());
    else if (numbers.includes(tag) && type === 2) values[tag] = reader.bytes();
    else reader.skip(type, tag);
  }
  return values;
}

const text = value => value instanceof Uint8Array && value.length < 256 ? Buffer.from(value).toString("utf8") : "";
function timestamp(bytes) {
  const seconds = fields(bytes, [1])[1];
  return Number.isSafeInteger(seconds) && seconds > 0 && seconds < 32503680000 ? seconds * 1000 : null;
}

export function generation(data) {
  const model = fields(fields(data, [1])[1], [4, 9, 19]);
  if (!model[4]) return null;
  const u = fields(model[4], [2, 3, 4, 5, 9, 10, 11]);
  const [input, output, write, read, thought, response] = [2, 3, 4, 5, 9, 10].map(i => u[i] ?? 0);
  if (![input, output, read, write, thought, response].every(Number.isSafeInteger) ||
      output !== thought + response) throw Error("inconsistent usage");
  return { key: text(u[11]), tokens: input + output + read + write,
    time: timestamp(fields(model[9], [4])[4]), model: text(model[19]) };
}

function query(file, sql) {
  const before = fs.statSync(file);
  const wal = () => fs.existsSync(file + "-wal") || fs.existsSync(file + "-journal");
  const live = wal();
  const uri = pathToFileURL(file).href + (live ? "?mode=ro" : "?immutable=1");
  const result = execFileSync("sqlite3", ["-readonly", "-json", uri, sql], {
    stdio: ["ignore", "pipe", "ignore"], encoding: "utf8", maxBuffer: 128 * 1024 * 1024
  });
  if (!live && (wal() || fs.statSync(file).mtimeMs !== before.mtimeMs)) throw Error("store changed");
  return result ? JSON.parse(result) : [];
}

function workspace(uri) {
  try { return fileURLToPath(uri); } catch { return null; }
}

export function collectAntigravity(roots, add, warnings, ledger) {
  const audit = { databases: 0, accepted: 0, duplicates: 0, undated: 0, inconsistent: 0, empty: 0, unavailable: 0 };
  const seen = new Set();
  for (const root of roots) {
    const dir = path.join(root, "conversations");
    if (!fs.existsSync(dir)) continue;
    const summary = path.join(root, "conversation_summaries.db");
    const sessions = new Map();
    try {
      if (fs.existsSync(summary)) {
        const list = query(summary, "SELECT conversation_id, nesting_depth, CASE WHEN json_valid(workspace_uris) THEN json_extract(workspace_uris,'$[0]') END AS uri FROM conversation_summaries");
        for (const row of list) sessions.set(row.conversation_id, row);
      }
    } catch { warnings.add("agySummary"); }
    for (const file of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!file.isFile() || !file.name.endsWith(".db")) continue;
      const db = path.join(dir, file.name);
      const id = path.basename(file.name, ".db");
      const session = sessions.get(id);
      const cwd = workspace(session?.uri);
      audit.databases++;
      if (ledger && !ledger.changed(db,[cwd,session?.nesting_depth])) continue;
      try {
        const steps = new Map();
        const data = query(db, "SELECT idx, hex(data) AS raw FROM gen_metadata");
        const items = [];
        for (const row of data) {
          try {
            const item = generation(Buffer.from(row.raw, "hex"));
            if (!item?.tokens) { audit.empty++; continue; }
            items.push({ ...item, idx: row.idx });
          } catch { audit.inconsistent++; }
        }
        if (items.some(r => !r.time)) {
          for (const row of query(db, "SELECT hex(metadata) AS raw FROM steps WHERE metadata IS NOT NULL")) {
            const meta = fields(Buffer.from(row.raw, "hex"), [1, 9]);
            const key = text(fields(meta[9], [11])[11]);
            const time = timestamp(meta[1]);
            if (key && time && !steps.has(key)) steps.set(key, time);
          }
        }
        for (const item of items) {
          const time = item.time || steps.get(item.key);
          if (!time) { audit.undated++; continue; }
          const key = item.key || id + ":" + item.idx;
          if (seen.has(key)) { audit.duplicates++; continue; }
          seen.add(key);
          add("antigravity", id, time, item.tokens, cwd, item.model, session?.nesting_depth > 0, key);
          audit.accepted++;
        }
      } catch { audit.unavailable++; }
    }
  }
  if (audit.inconsistent || audit.undated || audit.unavailable) warnings.add("antigravity");
  return audit;
}
