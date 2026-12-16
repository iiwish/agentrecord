import { validEvent } from "../site/analytics.mjs";

function totals() {
  return {page_view:0, qr_visit:0, demo_open:0, copy_ai:0, copy_terminal:0, copy_failed:0, github_click:0, poster_download:0};
}

export function summarizeEvents(rows) {
  const total = totals(), daily = {}, appearances = {light:0,dark:0}, copies = {}, downloads = {}, failures = {};
  for (const {utc_day:day, event_name:event, detail, theme, hits} of rows) {
    const n = Number(hits);
    const validHits = typeof hits === "number" || (typeof hits === "string" && /^\d+$/.test(hits));
    if (!validHits || !validEvent(event,detail,theme) || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isSafeInteger(n) || n < 0) {
      throw Error("统计结果不符合官网事件格式。");
    }
    daily[day] ??= totals();
    for (const row of [total, daily[day]]) {
      row[event] += n;
      if (event === "page_view" && detail === "poster") row.qr_visit += n;
    }
    if (event === "page_view") appearances[theme] += n;
    const group = {copy_ai:copies, copy_terminal:copies, poster_download:downloads, copy_failed:failures}[event];
    if (group) group[detail] = (group[detail] ?? 0) + n;
  }
  return {total,daily,appearances,copies,downloads,failures};
}
