#!/usr/bin/env node

import { readFileSync } from "node:fs";

import { runBuild } from "./commands/build.mjs";
import { runDoctor } from "./commands/doctor.mjs";
import { runGenerate } from "./commands/generate.mjs";
import { runInit } from "./commands/init.mjs";
import { runOpen } from "./commands/open.mjs";
import { runScan } from "./commands/scan.mjs";
import { runValidate } from "./commands/validate.mjs";
import { parseArgs } from "./core/args.mjs";

const packageJson = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const VERSION = packageJson.version;

const help = `AgentRecord ${VERSION}

Local-first, auditable AI work profiles from agent traces.

Usage:
  agentrecord --help
  agentrecord --version
  agentrecord doctor
  agentrecord generate [--open] [--config <file>] [--owner <id>] [--display-name <name>] [--no-account-usage]
  agentrecord wrapped [--year YYYY] [--timezone Area/City] [--output <dir>] [--open] [--png]
  agentrecord sync [--year YYYY] [--ledger <file>] [--prune | --purge --confirm]
  agentrecord init [--dry-run] [--owner <id>] [--display-name <name>] [--profiles-dir <dir>] [--output <dir>]
  agentrecord scan [--config <file>] [--sessions-dir <dir>] [--opencode-db <file>] [--claude-code-projects-dir <dir>]
  agentrecord build [--config <file>] [--owner <id>] [--locale <locale>] [--display-name <name>] [--agent-context] [--no-account-usage] [--account-usage-timeout-ms <ms>] [--sessions-dir <dir>] [--opencode-db <file>] [--opencode-data-dir <dir>] [--no-opencode] [--claude-code-projects-dir <dir>] [--no-claude-code]
  agentrecord validate [--config <file>]
  agentrecord open [--config <file>] [--owner <owner>]

Commands:
  agentrecord doctor     Check local runtime and source availability
  agentrecord generate   Initialize if needed, build, validate, and optionally open
  agentrecord wrapped    Generate a private annual report and anonymous poster
  agentrecord init       Create agentrecord.config.json
  agentrecord scan       Discover local AI-agent trace sources
  agentrecord build      Generate profile.json, evidence.jsonl, and HTML report
  agentrecord validate   Check schema, privacy boundary, and report integrity
  agentrecord open       Open profiles/<owner>/index.html

Wrapped options:
  --year <YYYY> --timezone <zone>       Calendar year and IANA zone (default: local)
  --output <dir>                       Output directory (default: profiles/<owner>/wrapped/<year>)
  --project-root <dir>                 Group workspaces under immediate child folders
  --git-root <dir>                     Also count peak-day Git activity under this root
  --codex-days <file>                  Local array of {start_date,tokens}, no account request
  --codex-state <file>                 Override the local thread index
  --no-archive                         Exclude Codex archives and use local tokens only
  --antigravity-dir <dir>              Antigravity data root with conversations/*.db
  --deepseek-dir <dir>                 DeepSeek Harness sessions directory
  --no-deepseek                        Skip DeepSeek Harness
  --workbuddy-dir <dir>                WorkBuddy projects directory (default ~/.workbuddy/projects)
  --no-workbuddy                       Skip WorkBuddy
  --from-ledger                        Read a prior sync without scanning sources
  --ledger <file>                       Override local annual SQLite ledger
  --theme <id>                          annual (default), tracks (tool shares), meters (provider tokens),
                                        mix (branded annual); also accepts identity, tools, tokens,
                                        streak, peak, duo, passport and anonymous
  --billing <file>                      Private billing comparison JSON; never added to token totals
  --no-antigravity                     Skip Antigravity
  --png                                Render wrapped.png using local Chrome/Chromium

Build options:
  --config <file>                       Read a specific agentrecord.config.json
  --owner <id>                          Override stable owner id and output path
  --locale <locale>                     Override report locale (en-US, zh-CN, auto)
  --display-name <name>                 Override owner display name without changing owner id/path
  --open                                Open index.html after generate succeeds
  --agent-context                       Also write agent-context.md and agent-context.json
  --no-account-usage                    Skip Codex CLI account usage lookup
  --account-usage-timeout-ms <ms>       Timeout for Codex CLI account usage lookup
  --sessions-dir <dir>                  Read Codex session rollouts from this directory
  --opencode-db <file>                  Read opencode aggregate metadata from a local opencode.db
  --opencode-data-dir <dir>             Read opencode data from a custom data directory
  --no-opencode                         Disable opencode local database scanning
  --claude-code-projects-dir <dir>      Read Claude Code aggregate metadata from local project JSONL logs
  --no-claude-code                      Disable Claude Code local project scanning
`;

const { options, positional } = parseArgs(process.argv.slice(2));
const command = positional[0];

if (options.version || command === "version") {
  console.log(VERSION);
  process.exit(0);
}

if (options.help || !command || command === "help") {
  console.log(help);
  process.exit(0);
}

const commands = {
  sync: async ({options}) => {
    try {
      const { buildAnnual } = await import("./commands/wrapped.mjs");
      console.log(JSON.stringify(await buildAnnual(options,true),null,2));
    } catch (error) {
      console.error("Sync:",error.message);
      process.exitCode = 1;
    }
  },
  wrapped: async args => {
    try {
      const { runWrapped } = await import("./commands/wrapped.mjs");
      await runWrapped(args);
    } catch (error) {
      console.error("Wrapped:", error.message);
      process.exitCode = 1;
    }
  },
  doctor: runDoctor,
  generate: runGenerate,
  init: runInit,
  scan: runScan,
  build: runBuild,
  validate: runValidate,
  open: runOpen
};

const handler = commands[command];

if (handler) {
  await handler({
    version: VERSION,
    options,
    args: positional.slice(1)
  });
  process.exit(process.exitCode || 0);
}

console.error(`Unknown command: ${command}`);
console.error("Run `agentrecord --help` for usage.");
process.exit(1);
