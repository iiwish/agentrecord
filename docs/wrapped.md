# AgentRecord Wrapped

A local, calendar-year edition of the AI work record. The report presents monthly trends, tool shares, daily activity, project timelines, optional spending, achievements and an annual work type. It is not a rating, a bill, or proof of authorship.

## Data contract

- Timezone applies to timestamped events. Account day labels remain as supplied. Dates after generation are future, silence is unknown, and totals cover observed usage only.
- Each client has one primary ledger. Codex uses the account's daily series when available in the year. Local Codex events are an independent breakdown, never added to that series. Pending local days after the account cutoff are shown separately. Offline mode uses local event deltas. No prorating session totals.
- Local model, workspace, hour and delegation signals come from metadata only. Codex's thread index supplements sparse local files without adding tokens; automated reviews are excluded from session counts. Git context is opt-in, limited to local identity matches and counts on the peak date. Temporal overlap is not attribution.
- Only the poster is for sharing. Its input is an allowlist of numeric aggregates, year, cutoff, annual type and language. Specific themes add fixed tool or service marks and reporting periods. No owner, prompt, path, project, model, account ID, daily activity series, payments or Git metadata. Private outputs belong outside version control. No telemetry, CDN, remote summarization or write access to source stores.

## Local sources

No sign-in, subscription or console import is required. With dependencies installed, `node src/cli.mjs wrapped --year 2026 --no-account-usage` scans local records without launching the Codex account client. A normal scan falls back to local events if the client is missing or signed out. No dated usage in any source produces an error, not a fabricated report. `--from-ledger` replays the stored edition, including any account days already in it.

Use Node.js 24+ for native Zstandard streams and read-only SQLite queries. Older runtimes without `node:sqlite` need an external `sqlite3` with JSON support for database sources; the incremental ledger requires the built-in engine.

The CLI expands `~/` using the native home, including `USERPROFILE` on Windows. Run `npx.cmd` in Windows PowerShell and `npx` in macOS, Linux or WSL. The site suggests a command for the browser host; select WSL explicitly for a Linux distribution. Only the active environment is searched. No automatic merging across mounted Windows and Linux homes. `doctor` lists the runtime and default locations. `CODEX_HOME`, `CLAUDE_CONFIG_DIR` and `XDG_DATA_HOME` select client-specific roots; explicit CLI paths take precedence. The default Codex home includes both `sessions` and `archived_sessions` and the latest numbered thread index.

For `--png`, set `CHROME_PATH` to a local Chromium-compatible executable if it is not auto-detected. A browser is not needed to write HTML and JSON. Example:

```sh
node src/cli.mjs wrapped --year 2026 --locale zh-CN --timezone Asia/Tokyo --git-root ~/projects --png
```

- Codex: `~/.codex/sessions` and `archived_sessions`, including `.jsonl.zst`. With the default roots and a local `state_N.sqlite`, match by thread ID rather than trusting old paths. Count unindexed files separately and skip them. A missing entry cannot establish deletion. No recovery or backup searches. A custom `--sessions-dir` scans only the specified roots; supply `--codex-state` to enforce an index. `--no-archive` disables account totals because daily aggregates cannot filter archives or deletions. Local deltas use per-session high-water marks, ignoring repeated counters and inherited fork baselines. A reset below the high-water mark can undercount.
- `--codex-days <file>` substitutes a private JSON array of `{"start_date":"2026-03-01","tokens":123}` for the account request. The array must have at most one entry per valid day. Account coverage is independent of local file retention. Daily totals have no project attribution. Account gaps cannot be interpreted as deletion counts.
- Claude Code: assistant usage under `~/.claude/projects`, keeping the largest usage per message ID. Claude web chats and subscription/quota percentages are not token ledgers.
- opencode: `message` and `session_message` in the local SQLite database. Use message creation times, not the last change to a session. Prefer the newer row for mirrored message IDs.
- Antigravity: conversation SQLite stores under `~/.gemini/antigravity{,-cli,-ide,-acp}`. Decode generation metadata with the [community field mapping](https://github.com/miiiiiiich/agent-walker/blob/main/docs/agy.md) and [CodeBurn's format notes](https://github.com/getagentseal/codeburn/blob/main/docs/providers/antigravity.md). Require output = reasoning + response. Include input and cache fields once; the input split is not independently verifiable. Use generation timestamps or response-matched step timestamps. Deduplicate response IDs. Skip unreadable, undated and inconsistent records. No quota conversion or assumed tokens per turn.
- `--project-root` groups by direct child directory and omits outside paths. Without it, matching folder names are grouped together. `--git-root` defaults the project root and adds same-day non-merge commit counts on HEAD whose author email matches the repo's configured user email. No diffs, subjects or emails in outputs.

- DeepSeek Harness: `~/.dsh/sessions/**/session.v*.jsonl.zstd` contains concatenated frames. Read assistant usage, prefer `totalTokens` and deduplicate by message ID. For custom Codex roots, pass `--deepseek-dir` explicitly. Disable with `--no-deepseek`. Local model totals identify observed requests and are never another line in the headline total.
- WorkBuddy: `~/.workbuddy/projects/**/*.jsonl` includes assistant messages, tool calls and subagents. Use millisecond timestamps and deduplicate by provider message ID (event ID fallback). Count one total per response, including cached input. Skip conflicting usage mirrors. Pass `--workbuddy-dir <projects-directory>` for alternate locations or when using custom Codex roots. Disable with `--no-workbuddy`. WorkBuddy is a local client, not a separate provider bill.

## Incremental ledger

`sync --year 2026` opts in to a private SQLite ledger at `~/.agentrecord/ledger-2026.sqlite`. Run again to refresh. Uses Node 24 and the same source flags as wrapped. `--ledger <file>` chooses another location. Use one file per year, timezone, source configuration and account. No background job is installed.

An existing ledger without a WorkBuddy setting accepts the default WorkBuddy source or `--no-workbuddy` on its next sync if all other source settings match. Further scope changes require a separate ledger.

`wrapped --from-ledger --year 2026` replays the ledger without reading traces, Git or the account service. Fingerprints track source files including SQLite WALs; changed files are rescanned as units. HMAC keys deduplicate events and pseudonymize sessions and projects. The database includes hourly event metadata, model names and account day totals, not prompts or project paths. It is private, not encrypted. Keep it outside version control. Refreshing an account day replaces its value. A local record may outlive the source. `sync --prune` rebuilds from the currently available sources, dropping old entries. Verify mounts, source access and identity first. `sync --purge --confirm` clears that year's ledger contents, not reports or backups.

## Posters

The private report defaults to dark. Its light/dark switch redraws charts and previews in place, and PNG downloads match the selected appearance. The browser stores only the preference (`agentrecord.recap.appearance`). With storage blocked, switching still works until reload. Appearance is independent of the CLI poster selector.

The gallery presents up to three full-color previews: annual recap, tool rankings and provider usage. Open any poster to inspect its caption, browse adjacent posters or download a PNG. The annual brand switch only changes the annual preview and its downloads. Each QR encodes only `https://recap.ouvo.ai/?from=poster`. This shared source label is the same for every user, year and poster. Captions use the untagged address. Visits are counted on the public homepage only, subject to [privacy preferences](https://recap.ouvo.ai/#statistics). Offline marks use [Lobe Icons](https://github.com/lobehub/lobe-icons) (MIT; license included in the generated assets).

`--theme` selects the standalone `share.html` and optional `wrapped.png` export.

- `annual` (default) includes the token curve, work type, streak, peak usage and achievement count without provider names.

- `tracks` pairs each tool logo with its rounded token count and share. It requires a full breakdown matching the recorded total.
- `mix` pairs the monthly tool curve with a service lineup from `--billing`. The lineup is not an allocation of the total. The site also supports manual brand selection.
- `meters` requires positive token readings from `--billing`. It shows up to eight readings with their own periods, keeping API, plan and platform figures distinct. Approximate figures carry an approximation sign. No provider figures are added to the tool total. This theme is unavailable from the site's JSON import because the private JSON omits provider readings.

Additional CLI-only exports include `identity`, `tools`, `tokens`, `streak`, `peak` and:

- `passport` and `anonymous` need verified service activity via `--billing`. The former shows service logos in a fixed order unrelated to spending. The latter displays only numbered stamps.
- `duo` names the most frequent pair of fixed client labels and counts co-active days, not simultaneous sessions. Multi-tool days count once for each active pair.

## Interpretation

The report's local session/child counts are not a count of human conversations. Project tracks use active dates, not effort estimates. Session coverage varies by client. The four annual letters are separate from the profile's ability model: W/F (10+ regular projects), R/S (10+ days with child markers), M/A (20+ multi-client days), S/B (21+ day streak). The first letter of each pair denotes reaching the threshold. A regular project has at least three active days. Below seven active days or ten local sessions the type remains OPEN. Thirteen hidden milestones each show a measured value and threshold when earned.

Default outputs are under `profiles/<owner>/wrapped/<year>`. Use `--output` for a dedicated directory. The report is standalone HTML; offline viewing does not require the CLI. Poster artwork reflects rounded monthly shares, not the private daily series. Inspect the marked reporting cutoff before sharing.

## Private billing

`wrapped --billing <file>` accepts a local JSON array up to 1 MiB / 5,000 rows. See the [input example and supported providers](../skills/recap-usage/SKILL.md) and [console reference](../skills/recap-usage/references/consoles.md). Keep the input, `wrapped.html` and `wrapped.json` private. Monetary records appear only in the private HTML. The JSON includes only `serviceCount` and the allowlisted `serviceBrands` from billing. The count includes services with positive payments, spend or usage, not top-ups or savings alone. Subscription and API usage on one service count once. Google AI and Google AI Studio are distinct products. Billing never enters the sync ledger or annual token totals.

- `kind` is `api`, `subscription` or `platform` (an unsplit total). Inclusive periods for a provider, kind, unit and metric must not overlap. A platform total also conflicts with its component series. Consolidate same-day payments before import.
- CNY/USD `metric` is `paid` (default for legacy currency entries), `topup` (credit purchases), `cost` (provider spend) or `savings` (provider-reported discounts, not subtracted again). Only paid subscriptions are subtotaled, in integer cents per currency. For ChatGPT, Claude and Google AI orders billed through Google Play use `source: "google-play"`. Omit disputed transactions. Zero, `status: "cancelled"` and `status: "refunded"` subscription orders are excluded, not negative payments.
- Group subscription payments by product and month for a twelve-month chart. Multi-month totals disable peak-month comparisons in their currency. Use `rollingDays` for explicit provider windows within the reporting year. Do not extrapolate partial data or infer free usage from zero spend.
- Counts use whole `tokens` or `requests`. Mark rounded dashboard counts with `approximate: true`. Credits and percentages are separate measures, never a proxy for tokens.

## Design contract

A record sleeve and listening notes for a year of AI work. Paper #f7f6f0, ink #171819, vermilion #fa4824, blue #234dd9 and pale mint #d8f2df. Heavy sans display and monospaced track labels; editorial rules, not dashboard cards. The record's radial grooves encode the daily series clockwise from January; the orange peak remains legible at phone size. Reprise the record on the 1080 x 1440 poster. Desktop has paired columns and full-width plots; phones stack, preserving labels. Month exploration, date inspection, chapter links and download work locally. Entrance motion 650 ms, controls 160 ms, no motion required to read. Respect reduced motion.

## Verification

Exercise duplicate and boundary records, year and timezone changes, sparse and missing data, stable personality results, hostile labels and share isolation. Inspect the static report, controls and poster at 1440, 390 and 320 px. Keep ordinary profile generation and the package entry point intact.
