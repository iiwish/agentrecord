import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { validEvent } from "../site/analytics.mjs";

export function query(days) {
  if (!Number.isInteger(days) || days < 1 || days > 90) throw Error("用法：pnpm stats [1-90] [--json]");
  return `SELECT formatDateTime(timestamp, '%Y-%m-%d', 'Etc/UTC') AS utc_day,
    blob1 AS event_name, blob2 AS detail, blob3 AS theme, SUM(_sample_interval) AS hits
    FROM ouvo_recap_events WHERE timestamp > NOW() - INTERVAL '${days}' DAY
    GROUP BY utc_day, event_name, detail, theme ORDER BY utc_day DESC LIMIT 10000 FORMAT JSON`;
}

function credentials() {
  let { CLOUDFLARE_ACCOUNT_ID: account, CF_ANALYTICS_TOKEN: token } = process.env;
  if (!token) {
    // Keep Wrangler's authentication output in memory, including on errors.
    const bin = fileURLToPath(new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url));
    const config = fileURLToPath(new URL("../site/wrangler.jsonc", import.meta.url));
    function wrangler(...args) {
      try {
        return JSON.parse(execFileSync(process.execPath, [bin, ...args, "--json", "--config", config], {
          encoding:"utf8", stdio:["ignore","pipe","ignore"], timeout:30000
        }));
      } catch { throw Error("请先安装开发依赖并使用 pnpm exec wrangler login 登录。"); }
    }
    if (!account) {
      const { accounts } = wrangler("whoami");
      if (accounts?.length !== 1) throw Error("请设置 CLOUDFLARE_ACCOUNT_ID 指定统计所属账户。");
      account = accounts[0].id;
    }
    token = wrangler("auth", "token").token;
  }
  if (!token || !/^[a-f0-9]{32}$/i.test(account)) throw Error("请检查 Cloudflare 账户和只读统计权限。");
  return {account,token};
}

function totals() {
  return {page_view:0, qr_visit:0, demo_open:0, copy_ai:0, copy_terminal:0, copy_failed:0, github_click:0, poster_download:0};
}

export function summarizeEvents(rows) {
  const total = totals(), daily = {}, appearances = {light:0,dark:0}, copies = {}, downloads = {}, failures = {};
  for (const {utc_day:day, event_name:event, detail, theme, hits} of rows) {
    const n = Number(hits);
    if (!validEvent(event,detail,theme) || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isSafeInteger(n) || n < 0) {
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

function print(result) {
  const {days,total,daily,appearances,copies,downloads,failures} = result;
  const row = t => ({
    "首页":t.page_view, "其中海报":t.qr_visit, "示例":t.demo_open, "复制给 AI":t.copy_ai,
    "复制命令":t.copy_terminal, "复制失败":t.copy_failed, "GitHub":t.github_click, "官网海报下载":t.poster_download
  });
  const ratio = (a,b) => b ? (a / b * 100).toFixed(1) + "%" : "暂无";
  const copied = total.copy_ai + total.copy_terminal;
  console.log(`AI Recap · 近 ${days} 天（滚动窗口，按 UTC 分日，次数非人数）`);
  console.table({"合计":row(total), ...Object.fromEntries(Object.entries(daily).map(([day,t])=>[day,row(t)]))});
  console.log("海报来源占比",ratio(total.qr_visit,total.page_view),"复制成功率",ratio(copied,copied+total.copy_failed));
  console.log("首页外观",appearances,"复制成功环境",copies,"复制失败入口",failures,"下载类型",downloads);
}

async function main(args) {
  const params = args.filter(x=>x!=="--json");
  const days = params.length > 1 ? NaN : Number(params[0] ?? 7);
  const sql = query(days);
  const {account,token} = credentials();
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/analytics_engine/sql`, {
    method:"POST", headers:{Authorization:"Bearer "+token}, body:sql, redirect:"error", signal:AbortSignal.timeout(20000)
  }).catch(()=>{ throw Error("无法连接 Cloudflare Analytics Engine。"); });
  if (!response.ok) throw Error(`Cloudflare 统计查询失败 (HTTP ${response.status})。请检查 Account Analytics Read 权限及数据集。`);
  const data = await response.json().catch(()=>null);
  if (!Array.isArray(data?.data) || data.data.length >= 10000) throw Error("未获得完整的统计结果。");
  const result = {days, ...summarizeEvents(data.data)};
  if (args.includes("--json")) console.log(JSON.stringify(result,null,2));
  else print(result);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch(error=>{ console.error(error.message); process.exitCode=1; });
}
