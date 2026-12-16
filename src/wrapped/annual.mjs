const dayMs = 86400000;
const span = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / dayMs);

export function accountDays(buckets, year, asOf) {
  const account = new Map();
  for (const { start_date: date, tokens } of buckets) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) ||
        new Date(date).toISOString().slice(0, 10) !== date || !Number.isSafeInteger(tokens) || tokens < 0) {
      throw Error("Invalid account day or token count");
    }
    if (!date.startsWith(year + "-") || date > asOf) continue;
    if (account.has(date)) throw Error("Duplicate account day: " + date);
    account.set(date, tokens);
  }
  return account;
}

function longest(days) {
  let best = { length: 0 }, run = 0;
  for (const [i, d] of days.entries()) {
    run = d.tokens ? run + 1 : 0;
    if (run > best.length) best = { length: run, start: days[i + 1 - run].date, end: d.date };
  }
  return best;
}

function identity({ active, sessions, regular, relay, mixed, streak }) {
  if (active < 7 || sessions < 10) return { code: "OPEN", axes: [] };
  const axes = [
    [regular, 10, "W", "F"], [relay, 10, "R", "S"],
    [mixed, 20, "M", "A"], [streak.length, 21, "S", "B"]
  ].map(([value, threshold, yes, no]) => ({ value, threshold, letter: value >= threshold ? yes : no }));
  return { code: axes.map(a => a.letter).join(""), axes };
}

function achievements(r) {
  const milestones = [
    ["century", r.active, 100], ["streak", r.streak.length, 30],
    ["dawn", r.night, 20], ["parallel", r.parallel, 5],
    ["comeback", r.comeback?.gap || 0, 45], ["orbit", r.longestProject?.span || 0, 180],
    ["ensemble", r.relay, 20], ["mix", r.trio, 1], ["quartet", r.quartet, 1],
    ["billion", Math.floor(r.total / 1e9), 10], ["regular", r.regular, 10],
    ["seasons", r.quarters.filter(q => q.active >= 15).length, 4],
    ["focus", r.projects[0]?.dates.length || 0, 60]
  ];
  return milestones.filter(([, value, threshold]) => value >= threshold)
    .map(([id, value, threshold]) => ({ id, value, threshold }));
}

export function summarize(local, buckets, { year, asOf, timezone }) {
  const account = accountDays(buckets, year, asOf);
  const dates = [...account.keys()].sort();
  const accountEnd = dates.at(-1) || null;
  const days = [], totals = { codex: 0, claude: 0, opencode: 0, antigravity: 0, deepseek: 0, workbuddy: 0 };
  let pending = 0, mixed = 0, trio = 0, quartet = 0, localCodex = 0;
  for (let ms = Date.UTC(year, 0, 1); ms < Date.UTC(year + 1, 0, 1); ms += dayMs) {
    const date = new Date(ms).toISOString().slice(0, 10);
    const raw = date <= asOf ? local.usage[date] : null;
    const row = Object.fromEntries(Object.keys(totals).map(key => [key,raw?.[key] || 0]));
    if (account.size) row.codex = account.get(date) || 0;
    localCodex += raw?.codex || 0;
    if (accountEnd && date > accountEnd) pending += raw?.codex || 0;
    for (const key of Object.keys(totals)) totals[key] += row[key];
    const clients = Object.values(row).filter(Boolean).length;
    if (clients >= 2) mixed++;
    if (clients >= 3) trio++;
    if (clients >= 4) quartet++;
    const tokens = Object.values(row).reduce((a,b)=>a+b,0);
    const status = date > asOf ? "future" : tokens ? "active" : account.has(date) ? "reported" : "unknown";
    days.push({ date, tokens, status, ...row });
  }
  const active = days.filter(d => d.tokens);
  const ranked = [...active].sort((a, b) => b.tokens - a.tokens);
  const total = Object.values(totals).reduce((x, y) => x + y, 0);
  if (!Number.isSafeInteger(total)) throw Error("Token total exceeds safe integer precision");
  const middle = Math.floor(active.length / 2);
  const median = active.length ? (ranked[middle].tokens + ranked[Math.floor((active.length - 1) / 2)].tokens) / 2 : null;
  const projects = local.projects.filter(p => p.dates.length).map(p => ({
    ...p, span: span(p.dates[0], p.dates.at(-1)) + 1
  })).sort((a, b) => b.dates.length - a.dates.length || b.sessions - a.sessions || a.name.localeCompare(b.name));
  const byDate = new Map();
  let comeback = null;
  for (const project of projects) {
    project.dates.forEach((date, i) => {
      byDate.set(date, (byDate.get(date) || 0) + 1);
      const gap = i ? span(project.dates[i - 1], date) - 1 : 0;
      if (gap > (comeback?.gap || 0)) comeback = { name: project.name, gap, date, from: project.dates[i - 1] };
    });
  }
  const models = new Map(), hours = Array(24).fill(0), night = new Set(), relay = new Set();
  const quarters = Array.from({ length: 4 }, (_, i) => ({
    quarter: i + 1, sessions: 0, children: 0, active: 0, tokens: 0
  }));
  const quarter = date => quarters[Math.floor((Number(date.slice(5, 7)) - 1) / 3)];
  for (const day of active) {
    quarter(day.date).active++;
    quarter(day.date).tokens += day.tokens;
  }
  for (const s of local.sessions) {
    hours[s.hour]++;
    if (s.hour < 5) night.add(s.date);
    if (s.model) models.set(s.model, (models.get(s.model) || 0) + 1);
    quarter(s.date).sessions++;
    if (s.child) {
      quarter(s.date).children++;
      relay.add(s.date);
    }
  }
  const sources = Object.keys(totals).map(client => {
    const list = active.filter(d => d[client]);
    return { client, total: totals[client], active: list.length,
      first: list[0]?.date || null, last: list.at(-1)?.date || null,
      sessions: local.sessions.filter(s => s.client === client).length };
  }).sort((a, b) => b.total - a.total);
  const r = {
    schema: "agentrecord.wrapped.v1", year, timezone, asOf, accountEnd, accountStart: dates[0] || null, pending,
    total, days, active: active.length, median, peak: ranked[0] || null,
    first: active[0]?.date || null, last: active.at(-1)?.date || null, streak: longest(days),
    sources, hours, quarters, sessions: local.sessions.length, mixed, trio, night: night.size, relay: relay.size,
    models: [...models].sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count })),
    projects, regular: projects.filter(p => p.dates.length >= 3).length, parallel: Math.max(0, ...byDate.values()),
    longestProject: [...projects].sort((a, b) => b.span - a.span)[0] || null,
    comeback, quartet, localCodex, git: [], warnings: local.warnings, audit: local.audit, agy: local.agy,
    modelUsage: local.modelUsage || []
  };
  return { ...r, persona: identity(r), badges: achievements(r), possibleBadges: 13 };
}
