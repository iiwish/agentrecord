import fs from "node:fs";
import path from "node:path";
import { clientPaths, runtimePlatform } from "../core/config.mjs";

export async function runDoctor({ version }) {
  const locations = clientPaths();
  const defaultCodexSessionsDir = locations.sessions;
  const defaultOpencodeDataDir = locations.opencode;
  const defaultOpencodeDatabase = path.join(defaultOpencodeDataDir, "opencode.db");
  const defaultClaudeCodeProjectsDir = locations.claude;

  console.log(JSON.stringify({
    ok: true,
    package: "agentrecord",
    version,
    node: process.version,
    platform: runtimePlatform(),
    sqlite: process.getBuiltinModule?.("node:sqlite")?.DatabaseSync ? "node:sqlite" : "external",
    extra_sources: {
      codex_archive: fs.existsSync(locations.archive),
      workbuddy: fs.existsSync(locations.workbuddy),
      deepseek: fs.existsSync(locations.deepseek),
      antigravity: locations.antigravity.some(dir => fs.existsSync(path.join(dir, "conversations")))
    },
    cwd: process.cwd(),
    config_exists: fs.existsSync(path.resolve(process.cwd(), "agentrecord.config.json")),
    codex_sessions_default: {
      path: defaultCodexSessionsDir,
      exists: fs.existsSync(defaultCodexSessionsDir)
    },
    opencode_default: {
      data_dir: defaultOpencodeDataDir,
      data_dir_exists: fs.existsSync(defaultOpencodeDataDir),
      database_path: defaultOpencodeDatabase,
      database_exists: fs.existsSync(defaultOpencodeDatabase)
    },
    claude_code_default: {
      projects_dir: defaultClaudeCodeProjectsDir,
      projects_dir_exists: fs.existsSync(defaultClaudeCodeProjectsDir)
    }
  }, null, 2));
}
