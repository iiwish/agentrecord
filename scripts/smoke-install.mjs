#!/usr/bin/env node

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tempRoot = mkdtempSync(path.join(tmpdir(), "agentrecord-smoke-"));
const packDir = path.join(tempRoot, "pack");
const installDir = path.join(tempRoot, "install");
const expectedVersion = JSON.parse(readFileSync(path.join(repoRoot, "package.json"), "utf8")).version;

function run(command, args, options = {}) {
  if (process.platform === "win32") {
    // npm's .cmd shims require a shell. Let npm launch the installed bin.
    if (command.endsWith("agentrecord.cmd")) {
      command = "npm";
      args = ["exec", "--offline", "--", "agentrecord", ...args];
    }
    if (command === "npm") {
      const npm = /npm-cli\.js$/i.test(process.env.npm_execpath || "") ? process.env.npm_execpath :
        path.join(path.dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js");
      command = process.execPath;
      args = [npm, ...args];
    }
  }
  const result = spawnSync(command, args, {
    cwd: options.cwd || repoRoot,
    encoding: "utf8",
    shell: false,
    env: {
      ...process.env,
      ...(options.env || {}),
      npm_config_update_notifier: "false",
      npm_config_fund: "false",
      npm_config_audit: "false"
    }
  });

  if (result.status !== 0) {
    const stderr = result.stderr ? `\n${result.stderr.trim()}` : "";
    const stdout = result.stdout ? `\n${result.stdout.trim()}` : "";
    throw new Error(`${command} ${args.join(" ")} failed with exit ${result.status}${stdout}${stderr}`);
  }

  return result.stdout;
}

function assertEqual(actual, expected, label) {
  if (actual.trim() !== expected) {
    throw new Error(`${label} expected ${JSON.stringify(expected)} but received ${JSON.stringify(actual.trim())}`);
  }
}

try {
  mkdirSync(packDir, { recursive: true });
  mkdirSync(installDir, { recursive: true });
  const packOutput = run("npm", ["pack", "--json", "--pack-destination", packDir]);
  const packInfo = JSON.parse(packOutput)[0];
  const tarball = path.join(packDir, packInfo.filename);

  run("npm", ["install", "--ignore-scripts", tarball], { cwd: installDir });

  const bin = path.join(installDir, "node_modules", ".bin", process.platform === "win32" ? "agentrecord.cmd" : "agentrecord");

  assertEqual(run(bin, ["--version"], { cwd: installDir }), expectedVersion, "agentrecord --version");
  assertEqual(run(bin, ["version"], { cwd: installDir }), expectedVersion, "agentrecord version");

  run(bin, ["init", "--dry-run", "--owner", "smoke-owner"], { cwd: installDir });
  run(bin, ["doctor"], { cwd: installDir });
  const home = path.join(tempRoot, "home");
  const env = { HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, ".codex"),
    CLAUDE_CONFIG_DIR: path.join(home, ".claude"), XDG_DATA_HOME: path.join(home, "data"),
    AGENTRECORD_CONFIG: path.join(tempRoot, "agentrecord.config.json"),
    AGENTRECORD_CODEX_SESSIONS_DIR: "", AGENTRECORD_CLAUDE_CODE_PROJECTS_DIR: "",
    AGENTRECORD_OPENCODE_DB: "", AGENTRECORD_OPENCODE_DATA_DIR: "", AGENTRECORD_MEMORY_FILE: "" };
  const sessions = path.join(env.CODEX_HOME, "sessions");
  mkdirSync(sessions, {recursive:true});
  const timestamp = "2025-06-01T12:00:00Z";
  writeFileSync(path.join(sessions, "rollout-smoke.jsonl"), [
    {type:"session_meta",payload:{id:"fixture",timestamp,cwd:home}},
    {type:"event_msg",timestamp,payload:{type:"token_count",info:{total_token_usage:{total_tokens:731}}}}
  ].map(row=>JSON.stringify(row)).join("\n"));
  const recap = JSON.parse(run(bin, ["wrapped","--year","2025","--no-account-usage",
    "--output","~/.agentrecord/recaps/2025-local"], {cwd:installDir,env}));
  if (recap.total !== 731 || !existsSync(path.join(home,".agentrecord/recaps/2025-local/wrapped.html"))) {
    throw Error("Installed package did not generate the isolated annual report");
  }
  run(bin, [
    "generate",
    "--config", path.join(tempRoot, "agentrecord.config.json"),
    "--owner", "generated-owner",
    "--profiles-dir", path.join(tempRoot, "profiles"),
    "--no-account-usage"
  ], {
    cwd: installDir,
    env
  });

  console.log(JSON.stringify({
    ok: true,
    temp_dir: tempRoot,
    tarball: packInfo.filename,
    version: expectedVersion,
    commands: [
      "agentrecord --version",
      "agentrecord version",
      "agentrecord init --dry-run --owner smoke-owner",
      "agentrecord doctor",
      "agentrecord wrapped --no-account-usage",
      "agentrecord generate --no-account-usage"
    ]
  }, null, 2));
} finally {
  if (process.env.AGENTRECORD_KEEP_SMOKE_TEMP !== "1") {
    rmSync(tempRoot, { recursive: true, force: true });
  }
}
