import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import zlib from "node:zlib";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { collectLocal } from "../src/wrapped/sources.mjs";
import { summarize } from "../src/wrapped/annual.mjs";
import { renderReport, posterInput } from "../src/wrapped/render.mjs";
import { BinaryWriter } from "@bufbuild/protobuf/wire";
import { generation } from "../src/wrapped/antigravity.mjs";

function execute(file, sql) {
  const db = new DatabaseSync(file);
  try { db.exec(sql); } finally { db.close(); }
}

test("generation totals include cache, not the model enum or duplicate reasoning; reject schema drift", () => {
  const field = (i, bytes) => new BinaryWriter().tag(i, 2).bytes(bytes).finish();
  const usage = output => new BinaryWriter().tag(1, 0).uint32(500).tag(2, 0).uint32(100)
    .tag(3, 0).uint32(output).tag(4, 0).uint32(1).tag(5, 0).uint32(5000)
    .tag(9, 0).uint32(2).tag(10, 0).uint32(3).tag(11, 2).string("r").finish();
  const encode = output => field(1, field(4, usage(output)));
  assert.equal(generation(encode(5)).tokens, 5106);
  assert.equal(generation(encode(5)).key, "r");
  assert.throws(() => generation(encode(4)), /inconsistent/);
});

const opts = { year: 2026, timezone: "Asia/Tokyo", asOf: "2026-12-15" };
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agentrecord-year-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const config = { codex: { sessionRoots: [dir] }, opencode: { enabled: false }, claudeCode: { enabled: false } };
  const write = (file, rows) => fs.writeFileSync(path.join(dir, file), rows.map(x => JSON.stringify(x)).join("\n") + "\n");
  return { dir, config, write };
}

const meta = { type: "session_meta", payload: { id: "private-id", cwd: "/test/Private<Project>", timestamp: "2025-12-31T14:00:00Z" } };
const tick = (timestamp, total_tokens) => ({ timestamp, type: "event_msg", payload: { type: "token_count", info: { total_token_usage: { total_tokens } } } });
const local = (config, options = opts) => collectLocal(config, options);

test("compressed archive, stale .jsonl paths, no orphan or duplicate contribution", { skip: !zlib.zstdCompressSync }, async t => {
  const { dir, config } = fixture(t);
  const archive = path.join(dir, "archived_sessions");
  fs.mkdirSync(archive);
  const state = path.join(dir, "state.sqlite");
  const id = "aaaa0000-0000-0000-0000-000000000001";
  execute(state, "CREATE TABLE threads(id,created_at,cwd,model,tokens_used,archived); INSERT INTO threads VALUES ('" + id + "',1767300000,'/project','m',999,1);");
  for (const key of [id, id.replace(/1$/, "2")]) {
    const rows = [{ ...meta, payload: { ...meta.payload, id: key } }, tick("2026-01-04T00:00:00Z", 79)];
    fs.writeFileSync(path.join(archive, "rollout-" + key + ".jsonl.zst"), zlib.zstdCompressSync(rows.map(x => JSON.stringify(x)).join("\n")));
  }
  const data = await local(config, { ...opts, state });
  assert.equal(summarize(data, [], opts).total, 79);
  assert.equal(data.audit.unindexed, 1);
  assert.equal(data.audit.archived, 1);
  assert.equal(data.audit.compressed, 1);
  assert.equal(data.sessions.length, 1);
  const skipped = await local(config, { ...opts, state, includeArchive: false });
  assert.equal(summarize(skipped, [], opts).total, 0);
  execute(state, "DELETE FROM threads;");
  assert.equal((await local(config, { ...opts, state })).audit.unindexed, 2);
});

test("year boundaries, duplicated histories, repeated cumulative counts, no future data", async t => {
  const { config, write } = fixture(t);
  const rows = [meta, tick("2025-12-31T14:00:00Z", 90), tick("2025-12-31T15:00:00Z", 120),
    tick("2026-01-01T14:00:00Z", 120), tick("2026-01-01T15:00:00Z", 130), tick("2026-12-29T00:00:00Z", 150)];
  write("rollout-a.jsonl", rows);
  write("rollout-b.jsonl", rows);
  const data = await local(config);
  const r = summarize(data, [], opts);
  assert.equal(r.total, 40);
  assert.equal(r.days.length, 365);
  assert.equal(r.days[0].tokens, 30);
  assert.equal(r.days[1].tokens, 10);
  assert.equal(r.active, 2);
  assert.equal(r.sessions, 1);
  assert.equal(r.streak.length, 2);
  assert.equal(r.persona.code, "OPEN");
  const account = [{ start_date: "2026-01-01", tokens: 50 }, { start_date: "2025-01-01", tokens: 500 }];
  const a = summarize(data, account, opts);
  assert.equal(a.total, 50);
  assert.equal(a.pending, 10);
  assert.equal(a.active, 1);
  assert.throws(() => summarize(data, [...account, ...account], opts), /duplicate/i);
  assert.throws(() => summarize(data, [{ start_date: "2026-02-30", tokens: 44 }], opts), /invalid/i);
});

test("Claude streaming and mirrored messages count once, cache components once", async t => {
  const { dir, config, write } = fixture(t);
  config.claudeCode = { enabled: true, projectsDir: dir };
  const row = { type: "assistant", timestamp: "2026-01-10T04:00:00Z", sessionId: "xyz", requestId: "request",
    message: { id: "a", model: "test", usage: { input_tokens: 10, cache_read_input_tokens: 20, output_tokens: 4 } } };
  write("rows.jsonl", [row, { ...row, message: { ...row.message, usage: { input_tokens: 10 } } }, row]);
  const r = summarize(await local(config), [], opts);
  assert.equal(r.total, 34);
  assert.equal(r.sessions, 1);
  assert.equal(r.peak.date, "2026-01-10");
});

test("opencode v1/v2 mirror and actual per-message dates", async t => {
  const { dir, config } = fixture(t);
  const db = path.join(dir, "db");
  const ts = Date.parse("2026-02-02T16:00Z");
  const value = JSON.stringify({ role: "assistant", tokens: { input: 7, output: 2, reasoning: 1, cache: { read: 6, write: 1 } } });
  execute(db, "CREATE TABLE session (id,directory); INSERT INTO session VALUES (1,'/x/proj');" +
    "CREATE TABLE session_v2 AS SELECT * FROM session; CREATE TABLE message(id,session_id,time_created,data);" +
    "INSERT INTO message VALUES (1,1," + ts + ",'" + value + "');" +
    "CREATE TABLE session_message AS SELECT *, 'assistant' AS type FROM message; INSERT INTO session_message VALUES (2,1," + (ts + 86400000) + ",'" + value + "','assistant');");
  config.opencode = { enabled: true, databasePath: db };
  const r = summarize(await local(config), [], opts);
  assert.equal(r.total, 34);
  assert.equal(r.active, 2);
  assert.equal(r.first, "2026-02-03");
});

test("empty leap year, private markup escaped, public projection excludes labels", async t => {
  const { config, write } = fixture(t);
  const empty = summarize(await local(config), [], { ...opts, year: 2024, asOf: "2024-12-31" });
  assert.equal(empty.days.length, 366);
  assert.equal(empty.peak, null);
  assert.equal(empty.badges.length, 0);
  write("rollout-a.jsonl", [meta, tick("2026-01-01T00:00:00Z", 19)]);
  const r = summarize(await local(config), [], opts);
  const html = renderReport(r, "zh-CN", "secret</script><img src=x>");
  assert.ok(html.includes("Private&lt;Project&gt;"));
  assert.doesNotMatch(html, /<img src=x>|private-id|\/test\//);
  assert.doesNotMatch(JSON.stringify(posterInput(r, "zh-CN")), /Private|secret|private-id|2026-01-01|\/test\//);
  assert.ok(renderReport(empty, "en-US", "Test").includes("2024"));
});

test("stable annual identity and all-four achievement use dated activity, not total size", () => {
  const dates = Array.from({ length: 22 }, (_, i) => "2026-01-" + String(i + 1).padStart(2, "0"));
  const data = {
    warnings: [],
    sessions: dates.map(date => ({ date, hour: 12, child: true, client: "codex" })),
    projects: Array.from({ length: 10 }, (_, i) => ({ name: "project" + i, sessions: 3, dates: dates.slice(0, 3) })),
    usage: Object.fromEntries(dates.map((date, i) => [date, { codex: 2, claude: 3, opencode: 4, antigravity: i === 6 ? 5 : 0 }]))
  };
  const r = summarize(data, [], opts);
  assert.equal(r.persona.code, "WRMS");
  assert.equal(r.badges.find(b => b.id === "quartet").value, 1);
  assert.equal(r.total, 203);
  assert.equal(r.peak.date, dates[6]);
  assert.equal(r.sources.reduce((sum,s) => sum + s.total, 0), r.total);
  assert.deepEqual(r, summarize(data, [], opts));
});

test("wrapped CLI with isolated home, no private labels in poster and no profile overwrite", t => {
  const { dir, write } = fixture(t);
  write("rollout-a.jsonl", [{ ...meta, payload: { ...meta.payload, timestamp: "2024-02-29T12:00:00Z" } },
    tick("2024-02-29T13:00:00Z", 123)]);
  fs.writeFileSync(path.join(dir, "index.html"), "untouched");
  const args = ["src/cli.mjs", "wrapped", "--year", "2024", "--timezone", "UTC", "--sessions-dir", dir,
    "--display-name", "PrivateOwner", "--no-account-usage", "--no-claude-code", "--no-opencode", "--no-antigravity", "--output", dir];
  const run = (...flags) => execFileSync(process.execPath, [...args, ...flags],
    { env: { HOME: dir, USERPROFILE: dir, PATH: dir, SystemRoot: process.env.SystemRoot }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  assert.equal(JSON.parse(run()).total, 123);
  assert.equal(fs.readFileSync(path.join(dir, "index.html"), "utf8"), "untouched");
  assert.doesNotMatch(fs.readFileSync(path.join(dir, "share.html"), "utf8"), /PrivateOwner|Private<Project>|private-id|2024-02-29/);
  assert.throws(() => run("--year", "2999"), /future year/);
  assert.throws(() => run("--year", "2022"), /No dated/);
});
