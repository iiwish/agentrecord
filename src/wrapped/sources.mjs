import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createInterface } from "node:readline";
import zlib from "node:zlib";
import { decompress } from "fzstd";
import { collectAntigravity } from "./antigravity.mjs";

function* files(root, match, warnings) {
  if (!root || !fs.existsSync(root)) return;
  let entries;
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    warnings.add("unreadable");
    return;
  }
  for (const entry of entries) {
    const item = path.join(root, entry.name);
    if (entry.isDirectory()) yield* files(item, match, warnings);
    else if (entry.isFile() && match.test(entry.name)) yield item;
  }
}

// Do not retain conversations or load an entire rollout (potentially several GB).
async function* rows(file, filter, warnings, malformed = filter === codexTypes ? "codexLine" : "claudeLine") {
  try {
    const compressed = file.endsWith(".zst");
    if (compressed && !zlib.createZstdDecompress) {
      warnings.add("zstd");
      return;
    }
    const input = fs.createReadStream(file, { highWaterMark: 256 * 1024 });
    const stream = compressed ? input.pipe(zlib.createZstdDecompress({ chunkSize: 256 * 1024 })) : input;
    if (compressed) input.on("error", error => stream.destroy(error));
    stream.setEncoding("utf8");
    const lines = createInterface({ input: stream, crlfDelay: Infinity });
    for await (const line of lines) {
      if (!filter.test(filter === codexTypes ? line.slice(0, 256) : line)) continue;
      try { yield JSON.parse(line); } catch { warnings.add(malformed); }
    }
  } catch {
    warnings.add("unreadable");
  }
}

function sqlite(file, query) {
  const out = execFileSync("sqlite3", ["-readonly", "-json", file, query], {
    encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 128 * 1024 * 1024
  });
  return out ? JSON.parse(out) : [];
}

const n = x => Number.isSafeInteger(x) && x > 0 ? x : 0;

const codexTypes = /"session_meta"|"turn_context"|"token_count"/;

async function codex(roots, state, add, warnings, includeArchive, ledger) {
  const audit = { indexed: 0, archived: 0, compressed: 0, unindexed: 0, files: 0, missing: 0, mismatched: 0 };
  const index = new Map();
  const indexed = state && fs.existsSync(state);
  if (indexed) {
    try {
      const edges = sqlite(state, "SELECT name FROM sqlite_master WHERE name='thread_spawn_edges'").length;
      const children = edges ? "EXISTS(SELECT 1 FROM thread_spawn_edges WHERE child_thread_id=t.id)" : "0";
      const rows = sqlite(state, "SELECT id, created_at, cwd, model, archived, tokens_used>0 AS used, " + children +
        " AS child FROM threads t");
      for (const row of rows) index.set(row.id, row);
      audit.indexed = index.size;
    } catch { warnings.add("codexIndex"); }
  }
  const seen = new Map();
  const matched = new Set();
  for (const root of new Set(roots)) {
    for (const file of files(root, /^rollout-.*\.jsonl(?:\.zst)?$/, warnings)) {
      const key = file.match(/([a-f0-9-]{36})\.jsonl(?:\.zst)?$/i)?.[1];
      const info = index.get(key);
      if (indexed && !info) {
        audit.unindexed++;
        continue;
      }
      if (info) matched.add(key);
      const archived = info ? !!info.archived : path.basename(path.dirname(file)) === "archived_sessions";
      if (archived && !includeArchive) continue;
      audit.files++;
      if (archived) audit.archived++;
      if (file.endsWith(".zst")) audit.compressed++;
      if (ledger && !ledger.changed(file,info)) continue;
      let id = key || path.basename(file), cwd, model, child, start, fork;
      for await (const { type, payload: p, timestamp } of rows(file, codexTypes, warnings)) {
        if (type === "session_meta" && p) {
          // Some forks embed parent headers. Never attribute those to the child.
          if (start !== undefined && p.id !== id) continue;
          id = p.id || id;
          if (info && id !== key) { warnings.add("identity"); audit.mismatched++; break; }
          cwd = p.cwd;
          start = Date.parse(p.timestamp);
          child = !!p.source?.subagent;
          fork = !!p.forked_from_id;
        } else if (type === "turn_context") {
          model = p?.model || model;
        } else if (type === "event_msg" && p?.type === "token_count") {
          const total = n(p.info?.total_token_usage?.total_tokens);
          const time = Date.parse(timestamp);
          if (!total || !Number.isFinite(time)) continue;
          const previous = seen.get(id) || 0;
          if (total <= previous) continue;
          // High-water mark also absorbs duplicated files and replayed counts.
          seen.set(id, total);
          if (time < start) continue;
          const delta = fork && !previous ? n(p.info?.last_token_usage?.total_tokens) : total - previous;
          if (delta) add("codex", id, time, delta, cwd, info?.model === "codex-auto-review" ? info.model : model, child, id+":"+total);
        }
      }
      if (info?.used) add("codex", info.id, info.created_at * 1000, 0, info.cwd, info.model, !!info.child, "index:"+info.id);
    }
  }
  audit.missing = index.size - matched.size;
  return audit;
}

async function claude(root, add, warnings, ledger) {
  const messages = new Map();
  for (const file of files(root, /\.jsonl$/, warnings)) {
    if (ledger && !ledger.changed(file)) continue;
    for await (const row of rows(file, /"usage"|"usage_metadata"/, warnings)) {
      if (row.type !== "assistant") continue;
      const m = row.message || {};
      const u = m.usage || row.usage || m.usage_metadata || row.usage_metadata;
      if (!u) continue;
      const tokens = n(u.total_tokens) || n(u.input_tokens) + n(u.output_tokens)
        + n(u.cache_read_input_tokens) + n(u.cache_creation_input_tokens);
      const key = m.id || row.uuid;
      if (!tokens || !key || (messages.get(key)?.tokens || 0) >= tokens) continue;
      messages.set(key, { id: row.sessionId || path.basename(file), time: Date.parse(row.timestamp),
        tokens, cwd: row.cwd, model: m.model, child: !!row.isSidechain });
    }
  }
  for (const [key,r] of messages) add("claude", r.id, r.time, r.tokens, r.cwd, r.model, r.child, key);
}

async function workbuddy(root, add, warnings, ledger) {
  const messages = new Map();
  for (const file of files(root, /\.jsonl$/, warnings)) {
    if (ledger && !ledger.changed(file)) continue;
    const child = path.basename(path.dirname(file)) === "subagents";
    for await (const row of rows(file, /"(?:usage|rawUsage)"\s*:/, warnings, "workbuddy")) {
      if (row?.type !== "function_call" && !(row?.type === "message" && row.role === "assistant")) continue;
      const p = row.providerData;
      // These are mirrors of one response. Cached input is already in the total.
      const totals = [row.message?.usage?.total_tokens, p?.usage?.totalTokens, p?.rawUsage?.total_tokens]
        .filter(value => value != null);
      if (!totals.length || totals.every(value => value === 0)) continue;
      const tokens = n(totals[0]);
      const key = p?.messageId || row.id;
      if (!tokens || totals.some(value => value !== tokens) || typeof key !== "string" || !key ||
          typeof row.sessionId !== "string" || !row.sessionId || !Number.isSafeInteger(row.timestamp) ||
          !Number.isFinite(new Date(row.timestamp).getTime())) {
        warnings.add("workbuddy");
        continue;
      }
      if ((messages.get(key)?.tokens || 0) >= tokens) continue;
      messages.set(key, { id: row.sessionId, time: row.timestamp, tokens, cwd: row.cwd, model: p?.model, child });
    }
  }
  for (const [key,r] of messages) add("workbuddy", r.id, r.time, r.tokens, r.cwd, r.model, r.child, key);
}

function deepseek(root, add, warnings, ledger) {
  const seen = new Set();
  for (const file of files(root, /^session\.v\d+\.jsonl(?:\.zstd)?$/, warnings)) {
    if (ledger && !ledger.changed(file)) continue;
    try {
      const bytes = fs.readFileSync(file);
      // DSH appends independent Zstd frames; decoding only frame one yields just the header.
      const text = file.endsWith(".zstd") ? Buffer.from(decompress(bytes)).toString("utf8") : bytes.toString("utf8");
      let session, model;
      for (const line of text.split("\n")) {
        if (!/"session"|"request\/context"|"assistant\/message"/.test(line.slice(0,160))) continue;
        const row = JSON.parse(line);
        if (row.type === "session") session = row;
        if (row.type === "request/context") model = row.data?.model;
        if (row.type !== "assistant/message" || !session?.id || !row.data?.usage) continue;
        const u = row.data.usage;
        const tokens = n(u.totalTokens) || n(u.inputTokens) + n(u.outputTokens) + n(u.cacheReadTokens) + n(u.cacheWriteTokens);
        const key = row.data.message?.id || session.id + ":" + row.seq;
        if (!tokens || seen.has(key)) continue;
        seen.add(key);
        add("deepseek", session.id, row.time, tokens, session.cwd, model, session.delegationDepth > 0, key);
      }
    } catch { warnings.add("deepseek"); }
  }
}

function opencode(db, add, warnings, ledger) {
  if (!db || !fs.existsSync(db)) return;
  if (ledger && !ledger.changed(db)) return;
  try {
    const tables = sqlite(db, "SELECT name FROM sqlite_master WHERE type='table'").map(r => r.name);
    const seen = new Set();
    let supported = false;
    for (const [messages, sessions] of [["session_message", "session_v2"], ["message", "session"]]) {
      if (!tables.includes(messages) || !tables.includes(sessions)) continue;
      const v2 = messages === "session_message";
      const query = "SELECT m.id, m.session_id, m.time_created, s.directory, " +
        "json_extract(m.data,'$.tokens') AS usage, json_extract(m.data,'" + (v2 ? "$.model.id" : "$.modelID") + "') AS model " +
        "FROM " + messages + " m LEFT JOIN " + sessions + " s ON m.session_id=s.id " +
        "WHERE " + (v2 ? "m.type" : "json_extract(m.data,'$.role')") + "='assistant'";
      for (const row of sqlite(db, query)) {
        if (seen.has(row.id)) continue;
        const u = JSON.parse(row.usage || "{}") || {};
        const tokens = n(u.total) || n(u.input) + n(u.output) + n(u.reasoning) + n(u.cache?.read) + n(u.cache?.write);
        if (!tokens) continue;
        seen.add(row.id);
        add("opencode", row.session_id, row.time_created, tokens, row.directory, row.model, false, row.id);
      }
      supported = true;
    }
    if (!supported) warnings.add("opencode");
  } catch { warnings.add("opencode"); }
}

function workspace(cwd, root) {
  if (!cwd || typeof cwd !== "string" || !path.isAbsolute(cwd)) return null;
  if (!root) return path.basename(cwd);
  const relative = path.relative(root, cwd);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) return null;
  return relative.split(path.sep)[0];
}

export async function collectLocal(config, { year, asOf, timezone, state, projectRoot, includeArchive = true, ledger }) {
  const fmt = new Intl.DateTimeFormat("sv-SE", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const sessions = new Map(), projects = new Map(), usage = new Map(), warnings = new Set();
  const byModel = new Map();
  function add(client, id, time, tokens, cwd, model, child, event) {
    if (!Number.isFinite(time)) return;
    const stamp = fmt.format(time);
    const date = stamp.slice(0, 10);
    if (date.slice(0, 4) !== String(year) || date > asOf) return;
    const name = workspace(cwd, projectRoot);
    if (ledger) {
      const ref = name && process.platform === "darwin" ? name.toLowerCase() : name;
      ledger.add(client,id,stamp,tokens,ref,model,child,event);
    } else consume(client,id,stamp,tokens,name,model,child);
  }
  function consume(client,id,stamp,tokens,name,model,child) {
    const date = stamp.slice(0,10);
    if (date > asOf) return;
    if (tokens) {
      if (!usage.has(date)) usage.set(date, { codex: 0, claude: 0, opencode: 0, antigravity: 0, deepseek: 0, workbuddy: 0 });
      usage.get(date)[client] += tokens;
      if (typeof model === "string" && /^[a-z0-9_./:-]{1,80}$/i.test(model) && model !== "codex-auto-review") {
        const modelKey = client+":"+model;
        if (!byModel.has(modelKey)) byModel.set(modelKey,{ client, model, tokens:0 });
        byModel.get(modelKey).tokens += tokens;
      }
    }
    if (model === "codex-auto-review") return;
    const key = client + ":" + id;
    const group = sessions.get(key) || { client };
    if (!group.time || stamp < group.time) {
      group.date = date;
      group.hour = Number(stamp.slice(11, 13));
      group.time = stamp;
    }
    group.model ||= typeof model === "string" && model !== "<synthetic>" ? model.slice(0, 80) : null;
    group.child ||= !!child;
    sessions.set(key, group);
    if (!name) return;
    const ref = process.platform === "darwin" ? name.toLowerCase() : name;
    if (!projects.has(ref)) projects.set(ref, { name, dates: new Set(), sessions: new Set() });
    const project = projects.get(ref);
    project.dates.add(date);
    project.sessions.add(key);
  }
  let audit, agy;
  if (!ledger?.readOnly) {
    audit = await codex(config.codex.sessionRoots, state, add, warnings, includeArchive, ledger);
    if (config.opencode.enabled) opencode(config.opencode.databasePath, add, warnings, ledger);
    if (config.claudeCode.enabled) await claude(config.claudeCode.projectsDir, add, warnings, ledger);
    if (config.deepseek) deepseek(config.deepseek,add,warnings,ledger);
    if (config.workbuddy) await workbuddy(config.workbuddy,add,warnings,ledger);
    agy = collectAntigravity(config.antigravity || [], add, warnings, ledger);
  }
  if (ledger) {
    const meta = ledger.metadata({audit, agy, warnings:[...warnings]});
    audit = meta.audit;
    agy = meta.agy;
    for (const w of meta.warnings || []) warnings.add(w);
    ledger.replay(consume);
  }
  return {
    modelUsage: [...byModel.values()].sort((a,b)=>b.tokens-a.tokens),
    usage: Object.fromEntries(usage), sessions: [...sessions.values()],
    projects: [...projects.values()].map(p => ({ name: p.name, dates: [...p.dates].sort(), sessions: p.sessions.size })),
    warnings: [...warnings], audit, agy
  };
}

// Only explicitly selected roots, no remote lookup and no commit message or author output.
export function peakGit(root, date, timezone) {
  if (!date || !root) return [];
  const fmt = new Intl.DateTimeFormat("sv-SE", { timeZone: timezone });
  const midnight = Date.parse(date + "T00:00:00Z") / 1000;
  const result = [];
  for (const dir of fs.readdirSync(root, { withFileTypes: true })) {
    const cwd = path.join(root, dir.name);
    if (!dir.isDirectory() || dir.name.startsWith(".") || !fs.existsSync(path.join(cwd, ".git"))) continue;
    const git = (...args) => execFileSync("git", ["--no-pager", ...args], {
      cwd, encoding: "utf8", timeout: 4000, stdio: ["ignore", "pipe", "ignore"],
      env: { ...process.env, GIT_NO_LAZY_FETCH: "1", GIT_TERMINAL_PROMPT: "0" }
    }).trim();
    try {
      const email = git("config", "--get", "user.email");
      if (!email) continue;
      const log = git("log", "--no-merges", "--format=%ct%x09%ae", "--since=@" + (midnight - 86400),
        "--until=@" + (midnight + 172800), "HEAD", "--");
      const count = log.split("\n").filter(line => {
        const [ts, author] = line.split("\t");
        return author === email && fmt.format(Number(ts) * 1000) === date;
      }).length;
      if (count) result.push({ name: dir.name, count });
    } catch { /* Empty, unavailable or unconfigured repository. */ }
  }
  return result.sort((a, b) => b.count - a.count);
}
