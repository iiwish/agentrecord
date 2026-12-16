import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { loadConfig, resolvePath, expandHome } from "../core/config.mjs";
import { readCodexAccountUsage } from "../build/codex-account.mjs";
import { collectLocal, peakGit } from "../wrapped/sources.mjs";
import { accountDays, summarize } from "../wrapped/annual.mjs";
import { openFile } from "./open.mjs";
import { loadBilling, billingProfile } from "../wrapped/billing.mjs";

function defaultIndex() {
  const root = expandHome("~/.codex");
  if (!fs.existsSync(root)) return null;
  const file = fs.readdirSync(root).filter(f => /^state_\d+\.sqlite$/.test(f))
    .sort((a, b) => b.localeCompare(a, "en", { numeric: true }))[0];
  return file ? path.join(root, file) : null;
}

function renderPng(html, output) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agentrecord-poster-"));
  try {
    const file = path.join(dir, "poster.html");
    const png = path.join(dir, "poster.png");
    fs.writeFileSync(file, html);
    const apps = process.env.CHROME_PATH ? [process.env.CHROME_PATH] : [
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "google-chrome", "chromium", "chromium-browser"
    ];
    for (const app of apps) {
      try {
        execFileSync(app, ["--headless", "--disable-background-networking", "--no-first-run", "--disable-sync",
          "--disable-extensions", "--hide-scrollbars", "--force-device-scale-factor=1", "--window-size=1080,1440",
          "--user-data-dir=" + path.join(dir, "profile"), "--screenshot=" + png, pathToFileURL(file).href],
          { timeout: 30000, stdio: "ignore" });
        const bytes = fs.readFileSync(png);
        if (bytes.length < 10000 || bytes.readUInt32BE(16) !== 1080 || bytes.readUInt32BE(20) !== 1440) continue;
        fs.writeFileSync(output, bytes);
        return;
      } catch { /* Try the next installed browser. */ }
    }
    throw Error("PNG unavailable. Set CHROME_PATH or download the poster from wrapped.html.");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}

export async function buildAnnual(options, sync = false) {
  const config = loadConfig(options).resolved;
  const timezone = options.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: timezone }).format(new Date());
  const year = Number(options.year ?? today.slice(0, 4));
  if (!Number.isInteger(year) || year < 1970 || year > Number(today.slice(0, 4))) throw Error("Invalid or future year");
  const asOf = today.startsWith(year + "-") ? today : year + "-12-31";
  const billing = options.billing && !sync ? loadBilling(resolvePath(options.billing),year,asOf) : null;
  const file = resolvePath(options.ledger || `~/.agentrecord/ledger-${year}.sqlite`);
  if (sync && options.purge) {
    if (options.confirm !== true) throw Error("Purging the ledger requires --confirm");
    const { openLedger } = await import("../wrapped/ledger.mjs");
    await openLedger(file,{ year,purge:true });
    return {purged:true};
  }
  if (options.fromLedger && (sync || options.archive===false || options.codexDays)) throw Error("--from-ledger reads a full saved edition; cannot filter or append");
  const defaults = config.codex.sessionRoots.length === 1 && config.codex.sessionRoots[0] === expandHome("~/.codex/sessions");
  const includeArchive = options.archive !== false;
  if (defaults && includeArchive) config.codex.sessionRoots.push(expandHome("~/.codex/archived_sessions"));
  const state = options.fromLedger ? null : options.codexState ? resolvePath(options.codexState) : defaults ? defaultIndex() : null;
  if (state && !fs.existsSync(state)) throw Error("Codex index not found");
  config.antigravity = options.antigravity === false ? [] : options.antigravityDir ? [resolvePath(options.antigravityDir)]
    : ["antigravity", "antigravity-cli", "antigravity-ide", "antigravity-acp"].map(d => expandHome("~/.gemini/" + d));
  config.deepseek = options.deepseek === false || (!defaults && !options.deepseekDir) ? null
    : resolvePath(options.deepseekDir || "~/.dsh/sessions");
  config.workbuddy = options.workbuddy === false || (!defaults && !options.workbuddyDir) ? null
    : resolvePath(options.workbuddyDir || "~/.workbuddy/projects");
  const projectRoot = resolvePath(options.projectRoot || options.gitRoot);
  const input = { year, timezone, asOf, state, projectRoot, includeArchive };
  let buckets = [], unavailable = false;
  if (options.fromLedger) {
    // Replay without scanning local files, asking the account, or fetching Git context.
  } else if (options.codexDays) {
    if (!includeArchive) throw Error("--codex-days is incompatible with --no-archive");
    buckets = JSON.parse(fs.readFileSync(resolvePath(options.codexDays), "utf8"));
    if (!Array.isArray(buckets)) throw Error("Expected an array of daily usage buckets");
  } else if (includeArchive && (defaults || options.accountUsage === true) && config.codex.accountUsage.enabled) {
    const account = await readCodexAccountUsage(config.codex.accountUsage);
    buckets = account.daily_usage_buckets || [];
    unavailable = !buckets.length;
  }
  let report, ledger;
  if (sync || options.fromLedger) {
    const { openLedger } = await import("../wrapped/ledger.mjs");
    const previousScope = [config.codex.sessionRoots,state,config.opencode,config.claudeCode,config.antigravity,
      config.deepseek,includeArchive,projectRoot,options.accountUsage!==false];
    ledger = await openLedger(file,{ year, timezone, scope:[...previousScope,config.workbuddy],
      previousScope:options.workbuddyDir ? undefined : previousScope, readOnly:!sync, prune:options.prune===true });
  }
  try {
    const local = await collectLocal(config, {...input,ledger});
    if (unavailable) local.warnings.push("account");
    if (ledger) {
      const days = accountDays(buckets,year,asOf);
      buckets = ledger.mergeAccount([...days].map(([start_date,tokens])=>({start_date,tokens})));
    }
    report = summarize(local, buckets, input);
    report.archiveIncluded = options.fromLedger ? undefined : includeArchive;
    if (sync) {
      ledger.commit(local.warnings);
      return {ok:true, year, ledger:file, ...ledger.stats,total:report.total,active:report.active,warnings:local.warnings};
    }
    if (options.fromLedger) report.fromLedger = true;
    if (billing) report.billing = billing;
    if (!ledger && options.gitRoot && report.peak) report.git = peakGit(resolvePath(options.gitRoot), report.peak.date, timezone);
  } finally { ledger?.close(); }
  const locale = config.report.locale === "auto"
    ? (/^zh/i.test(process.env.LANG || Intl.DateTimeFormat().resolvedOptions().locale) ? "zh-CN" : config.report.fallbackLocale)
    : config.report.locale;
  return { report, locale, name: config.ownerDisplayName,
    dir: options.output ? resolvePath(options.output) : path.join(config.profileDir, "wrapped", String(year)) };
}

export async function runWrapped({ options }) {
  const { report, locale, name, dir } = await buildAnnual(options);
  if (!report.total) throw Error("No dated token records in the requested year. Check sources, archives and runtime.");
  const { renderReport, renderShare } = await import("../wrapped/render.mjs");
  const privateHtml = renderReport(report, locale, name, options.theme);
  const share = renderShare(report, locale, options.theme);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, "wrapped.html");
  const save = (dest, content) => {
    const tmp = dest + "." + process.pid + ".tmp";
    fs.writeFileSync(tmp, content, { mode: 0o600, flag: "wx" });
    fs.renameSync(tmp, dest);
  };
  save(file, privateHtml);
  // The portable JSON feeds the local poster studio. Never ship monetary rows.
  const {billing, ...portable} = report;
  if (billing) {
    const {services,serviceBrands}=billingProfile(billing);
    portable.serviceCount=services;
    portable.serviceBrands=serviceBrands;
  }
  save(path.join(dir, "wrapped.json"), JSON.stringify(portable, null, 2) + "\n");
  save(path.join(dir, "share.html"), share);
  if (options.png) renderPng(share, path.join(dir, "wrapped.png"));
  if (options.open) {
    const result = await openFile(file);
    if (!result.ok) throw Error(result.message);
  }
  console.log(JSON.stringify({ ok: true, dir, year: report.year, as_of: report.asOf, active: report.active,
    codex_account_end: report.accountEnd, total: report.total, code: report.persona.code,
    warnings: report.warnings, private: ["wrapped.html", "wrapped.json"],
    share: options.png ? ["share.html", "wrapped.png"] : ["share.html"] }, null, 2));
}
