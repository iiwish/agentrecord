import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { execFileSync } from "node:child_process";
import { readSqlite } from "../src/core/sqlite.mjs";
import { runtimePlatform, expandHome } from "../src/core/config.mjs";
import { openerCandidates, browserCandidates } from "../src/commands/open.mjs";
import { codexCommand } from "../src/build/codex-account.mjs";

function temporary(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "recap # 测试 & "));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}

test("Native home and WSL detection do not depend on the current directory",()=>{
  for (const s of ["~/dir", "~\\dir"]) assert.equal(expandHome(s),path.join(os.homedir(),"dir"));
  assert.equal(runtimePlatform("win32",{WSL_DISTRO_NAME:"Ubuntu"}),"win32");
  assert.equal(runtimePlatform("linux",{WSL_INTEROP:"socket"},"generic"),"wsl");
  assert.equal(runtimePlatform("linux",{},"5.15-microsoft-standard-WSL2"),"wsl");
  assert.equal(runtimePlatform("linux",{},"6.8-generic"),"linux");
  assert.equal(runtimePlatform("darwin"),"darwin");
});

test("Native openers and browser paths treat filenames as data", t=>{
  const file = "C:\\Test & A\\#1 (work)\\wrapped.html";
  const [win] = openerCandidates(file,"win32");
  assert.equal(win.env.AGENTRECORD_OPEN_FILE,file);
  assert(!win.args.join(" ").includes(file));
  assert.equal(openerCandidates(file,"wsl")[0].command,"wslview");
  assert.equal(openerCandidates(file,"linux")[0].command,"xdg-open");
  assert.equal(openerCandidates(file,"darwin")[0].command,"open");
  const browsers = browserCandidates("win32",{ProgramFiles:"C:\\Program Files","ProgramFiles(x86)":"C:\\Program Files (x86)"});
  assert(browsers.includes("C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"));
  assert(browsers.includes("C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"));
  assert.deepEqual(browserCandidates("linux",{CHROME_PATH:"custom"}),["custom"]);
  const root=temporary(t), script=path.join(root,"node_modules/@openai/codex/bin/codex.js");
  fs.mkdirSync(path.dirname(script),{recursive:true});
  fs.writeFileSync(script,"");
  fs.writeFileSync(path.join(root,"codex.cmd"),"");
  assert.deepEqual(codexCommand("codex","win32",root),[process.execPath,[script,"app-server"]]);
});

test("Read-only SQLite handles special paths, WAL and immutable files without an external CLI",t=>{
  const dir=temporary(t), file=path.join(dir,"# test.db");
  const db=new DatabaseSync(file);
  try {
    db.exec("PRAGMA journal_mode=WAL; CREATE TABLE usage(n INTEGER); INSERT INTO usage VALUES(27)");
    assert.equal(readSqlite(file,"SELECT n FROM usage")[0].n,27);
    assert.throws(()=>readSqlite(file,"DELETE FROM usage"));
  } finally { db.close(); }
  assert.equal(readSqlite(file,"SELECT n FROM usage",{immutable:true})[0].n,27);
  const missing=path.join(dir,"missing.db");
  assert.throws(()=>readSqlite(missing,"SELECT 1"));
  assert(!fs.existsSync(missing));
});

test("No-login CLI respects native and overridden homes with no sqlite3 in PATH",t=>{
  const home=temporary(t),cwd=path.join(home,"empty workspace");
  const env={USERPROFILE:home,PATH:cwd,SystemRoot:process.env.SystemRoot,
    CODEX_HOME:path.join(home,"agent home"),CLAUDE_CONFIG_DIR:path.join(home,"claude"),
    XDG_DATA_HOME:path.join(home,"data")};
  if(process.platform!=="win32") env.HOME=home;
  fs.mkdirSync(cwd);
  const cli=(...args)=>JSON.parse(execFileSync(process.execPath,[path.resolve("src/cli.mjs"),...args],
    {cwd,env,encoding:"utf8",stdio:["ignore","pipe","pipe"]}));
  const archive=path.join(env.CODEX_HOME,"archived_sessions");
  fs.mkdirSync(archive,{recursive:true});
  const id="aaaa0000-0000-0000-0000-000000000012",timestamp="2025-04-20T12:00:00Z";
  fs.writeFileSync(path.join(archive,"rollout-"+id+".jsonl"),[
    {type:"session_meta",payload:{id,timestamp,cwd}},
    {type:"event_msg",timestamp,payload:{type:"token_count",info:{total_token_usage:{total_tokens:53}}}}
  ].map(row=>JSON.stringify(row)).join("\r\n"));
  const db=new DatabaseSync(path.join(env.CODEX_HOME,"state_5.sqlite"));
  db.exec("CREATE TABLE threads(id,created_at,cwd,model,tokens_used,archived)");
  db.prepare("INSERT INTO threads VALUES(?,?,?,?,?,?)").run(id,Date.parse(timestamp)/1000,cwd,"demo",53,1);
  db.close();
  const status=cli("doctor");
  assert.equal(status.sqlite,"node:sqlite");
  assert.equal(status.extra_sources.codex_archive,true);
  assert.equal(status.claude_code_default.projects_dir,path.join(env.CLAUDE_CONFIG_DIR,"projects"));
  assert.equal(status.opencode_default.data_dir,path.join(env.XDG_DATA_HOME,"opencode"));
  // This PATH intentionally has no browser, wslview or PowerShell launcher.
  const report=cli("wrapped","--year","2025","--no-account-usage","--output","~/.agentrecord/recaps/2025-local",
    ...(process.platform==="linux"?["--open"]:[]));
  assert.equal(report.total,53);
  assert.deepEqual(report.warnings,[]);
  assert.equal(report.dir,path.join(home,".agentrecord/recaps/2025-local"));
  assert(fs.existsSync(path.join(report.dir,"wrapped.html")));
  assert.deepEqual(fs.readdirSync(cwd),[]);
});
