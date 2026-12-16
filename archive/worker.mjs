import { summarizeEvents } from "./events.mjs";

const firstDay = "2026-12-16";
const host = "recap.ouvo.ai";
const dayMs = 86400000;
const date = ms => new Date(ms).toISOString().slice(0,10);
const metrics = {
  fcp_ms: ["rumPerformanceEvents","firstContentfulPaintUs",1000],
  load_ms: ["rumPerformanceEvents","loadEventEndUs",1000],
  lcp_ms: ["rumWebvitalsEvents","largestContentfulPaintUs",1000],
  inp_ms: ["rumWebvitalsEvents","interactionToNextPaintUs",1000],
  cls: ["rumWebvitalsEvents","cumulativeLayoutShift",1]
};

// Re-read seven days for late events and extend the window after missed runs.
// Leave a margin inside Analytics Engine's three-month retention window.
export function windowFor(now, lastFinal, backfill=false) {
  const today = date(now);
  const cutoff = date(now-84*dayMs);
  const earliest = firstDay > cutoff ? firstDay : cutoff;
  let from = earliest;
  if (!backfill && lastFinal) {
    const next = date(Date.parse(lastFinal)+dayMs);
    const overlap = date(now-7*dayMs);
    from = next < overlap ? next : overlap;
    if (from < earliest) from = earliest;
  }
  return {from,today,updated:new Date(now).toISOString()};
}

const columns = [
  "day","updated_at","is_final","page_view","qr_visit","demo_open","copy_ai","copy_terminal",
  "copy_failed","github_click","poster_download","web_views","web_visits","web_nonbot_views",
  "web_nonbot_visits","breakdown","performance"
];
// One parameter, one atomic statement, even for a multi-week repair. Never
// increment a previously stored total or replace a newer/final row with stale data.
export const writeSql = `INSERT INTO recap_daily (${columns.join(",")})
  SELECT ${columns.map(c=>`json_extract(value, '$.${c}')`).join(",")}
  FROM json_each(?) WHERE 1
  ON CONFLICT(day) DO UPDATE SET
    ${columns.slice(1).map(c=>`${c}=excluded.${c}`).join(",\n    ")}
  WHERE excluded.updated_at >= recap_daily.updated_at
    AND excluded.is_final >= recap_daily.is_final
    AND (recap_daily.web_views=0 OR excluded.web_views>0)
    AND (recap_daily.page_view=0 OR excluded.page_view>0)
    AND (recap_daily.copy_ai + recap_daily.copy_terminal + recap_daily.copy_failed +
      recap_daily.demo_open + recap_daily.github_click + recap_daily.poster_download = 0 OR
      excluded.copy_ai + excluded.copy_terminal + excluded.copy_failed +
      excluded.demo_open + excluded.github_click + excluded.poster_download > 0)
    AND (recap_daily.performance='{}' OR excluded.performance!='{}')`;

function number(value, integer=true) {
  if (typeof value !== "number" && (typeof value !== "string" || !/^\d+(\.\d+)?$/.test(value))) {
    throw Error("Invalid archive value");
  }
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || (integer && !Number.isSafeInteger(n))) throw Error("Invalid archive number");
  return n;
}

export async function collect(analytics, range) {
  const {from,today,updated} = range;
  const days = new Map();
  for (let t=Date.parse(from); t<=Date.parse(today); t+=dayMs) {
    days.set(date(t), {events:[], performance:{}});
  }
  if (!days.size || days.size>85) throw Error("Invalid archive window");
  const times = {start:from+"T00:00:00Z", end:updated};
  const filter = "timestamp >= $start AND timestamp < $end";
  async function read(query, isWeb, apply) {
    const limit = isWeb ? 100 : 4000;
    const result = await analytics.query({
      query:query+" LIMIT "+limit, params:isWeb ? {...times,host} : times
    });
    if (!Array.isArray(result?.data) || result.rows!==result.data.length || result.rows>=limit) {
      throw Error("Incomplete analytics result");
    }
    const seen = new Set();
    for (const row of result.data) {
      const dest = days.get(row.day);
      const id = isWeb ? row.day : JSON.stringify([row.day,row.event_name,row.detail,row.theme]);
      if (!dest || seen.has(id)) throw Error("Unexpected or duplicate analytics group");
      seen.add(id);
      apply(dest,row);
    }
  }
  // Analytics SQL weights COUNT and countIf automatically; do not apply the
  // sampling factor twice. Only the explicit quantile needs sampleInterval.
  const sources = [
    read(`SELECT toDate(timestamp) AS day, blob1 AS event_name, blob2 AS detail,
      blob3 AS theme, COUNT(*) AS hits FROM events.analyticsEngine.ouvo_recap_events
      WHERE ${filter} GROUP BY day, event_name, detail, theme`,false,
      (dest,row)=>dest.events.push({...row,utc_day:row.day,hits:number(row.hits)})),
    read(`SELECT toDate(timestamp) AS day, COUNT(*) AS views,
      countIf(refererHost != requestHost) AS visits, countIf(bot = 0) AS nonbot_views,
      countIf(bot = 0 AND refererHost != requestHost) AS nonbot_visits
      FROM events.rumPageloadEvents WHERE requestHost = $host AND ${filter} GROUP BY day`,true,
      (dest,row)=>{dest.web={
        web_views:number(row.views),web_visits:number(row.visits),
        web_nonbot_views:number(row.nonbot_views),web_nonbot_visits:number(row.nonbot_visits)
      };})
  ];
  for (const [key,[table,field,scale]] of Object.entries(metrics)) {
    sources.push(read(`SELECT toDate(timestamp) AS day, COUNT(*) AS samples,
      quantileWeighted(0.75,${field},sampleInterval) AS p75 FROM events.${table}
      WHERE requestHost = $host AND ${filter} AND ${field} ${key==="cls"?">=":">"} 0 GROUP BY day`,true,
      (dest,row)=>{dest.performance[key]={samples:number(row.samples),p75:number(row.p75,false)/scale};}));
  }
  await Promise.all(sources);
  return Array.from(days,([day,{events,web,performance}])=>{
    const {total,appearances,copies,failures,downloads}=summarizeEvents(events);
    const traffic = web ?? {web_views:0,web_visits:0,web_nonbot_views:0,web_nonbot_visits:0};
    return {day,updated_at:updated,is_final:Number(day<today),...total,...traffic,
      breakdown:{appearances,copies,failures,downloads},performance};
  });
}

export async function archive(analytics, range, execute) {
  const rows = await collect(analytics,range);
  const result = await execute(writeSql,[JSON.stringify(rows)]);
  if (!result.success || result.meta?.changes!==rows.length) throw Error("Archive write incomplete or stale");
  return {from:range.from, through:range.today, days:rows.length, provisional:range.today};
}

export default {
  async scheduled(controller, env) {
    const last = await env.DB.prepare("SELECT MAX(day) AS day FROM recap_daily WHERE is_final=1").first("day");
    const range = windowFor(controller.scheduledTime,last);
    await archive(env.ANALYTICS,range,(sql,params)=>env.DB.prepare(sql).bind(...params).run());
  }
};
