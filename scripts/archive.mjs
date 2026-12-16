import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { credentials } from "./stats.mjs";
import { archive, collect, windowFor } from "../archive/worker.mjs";

const name="ouvo-recap-archive";

// Only the operator CLI talks to the management API. Production Cron uses
// native bindings and has neither credentials nor an HTTP route.
async function connect() {
  const {account,token}=credentials({analyticsOnly:false});
  async function call(path,body) {
    const response=await fetch("https://api.cloudflare.com/client/v4/"+path,{
      method:body?"POST":"GET", headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
      body:body?JSON.stringify(body):undefined,redirect:"error",signal:AbortSignal.timeout(45000)
    });
    const data=await response.json().catch(()=>null);
    if (!response.ok || !data || data.success===false) throw Error(`Cloudflare 查询失败 (HTTP ${response.status})，请检查权限或重试。`);
    return data;
  }
  const ANALYTICS={query:query=>call("analytics/sql",{...query,scope:{accountTag:account}})};
  const root=`accounts/${account}/d1/database`;
  const instances=(await call(root+"?name="+name)).result.filter(db=>db.name===name);
  if (instances.length!==1) throw Error("找不到唯一的官网归档库。");
  async function execute(sql,params=[]) {
    const result=(await call(root+"/"+instances[0].uuid+"/query",{sql,params})).result;
    if (result.length!==1 || !result[0].success) throw Error("D1 未返回完整结果。");
    return result[0];
  }
  return {ANALYTICS,execute};
}

export function period(input) {
  const match=/^(\d{4})(?:-(0[1-9]|1[0-2])|-Q([1-4]))?$/.exec(input);
  if (!match || +match[1]<2000 || +match[1]>9998) throw Error("日期示例：2026、2026-Q4、2026-12");
  const [,year,month,quarter]=match;
  const start=month?Number(month)-1:quarter?(Number(quarter)-1)*3:0;
  return [start,start+(month?1:quarter?3:12)].map(m=>new Date(Date.UTC(+year,m,1)).toISOString().slice(0,10));
}

export function report(rows) {
  const keys=["page_view","qr_visit","demo_open","copy_ai","copy_terminal","copy_failed","github_click",
    "poster_download","web_views","web_visits","web_nonbot_views","web_nonbot_visits"];
  const total=Object.fromEntries(keys.map(k=>[k,0]));
  const daily=rows.map(r=>{
    for (const k of keys) total[k]+=r[k];
    return {...r,breakdown:JSON.parse(r.breakdown),performance:JSON.parse(r.performance)};
  });
  return {total,daily};
}

async function main([action,...args]) {
  if (action==="report") {
    const params=args.filter(s=>s!=="--json");
    if (params.length>1) throw Error("用法：pnpm stats:archive [YYYY|YYYY-Qn|YYYY-MM] [--json]");
    const input=params[0]??String(new Date().getUTCFullYear());
    const range=period(input);
    const {execute}=await connect();
    const {results}=await execute("SELECT * FROM recap_daily WHERE day>=? AND day<? ORDER BY day DESC",range);
    const data=report(results);
    if (args.includes("--json")) return console.log(JSON.stringify(data,null,2));
    console.log("AI Recap ·",input,"· UTC · 含暂存日，次数非人数");
    if (!results.length) return console.log("该时段暂无归档。");
    const show=r=>({"日期":r.day?(r.is_final?r.day:r.day+" 暂存"):"合计","首页":r.page_view,
      "海报回流":r.qr_visit,"示例":r.demo_open,"复制 AI":r.copy_ai,"命令":r.copy_terminal,
      "失败":r.copy_failed,"GitHub":r.github_click,"下载":r.poster_download,
      "Web 浏览":r.web_views,"Web 访问":r.web_visits,"排除自动程序的访问":r.web_nonbot_visits});
    console.table([show(data.total),...results.map(show)]);
    console.log("最近写入",results[0].updated_at);
    return;
  }
  if (action!=="backfill" || args.some(a=>!["--init","--dry-run"].includes(a))) {
    throw Error("用法：pnpm stats:backfill [--init|--dry-run]");
  }
  const env=await connect();
  if (args.includes("--dry-run")) {
    const rows=await collect(env.ANALYTICS,windowFor(Date.now(),null,true));
    return console.log("只读预览：",rows.length,"天，最新一天",rows.at(-1));
  }
  if (args.includes("--init")) await env.execute(readFileSync(new URL("../archive/schema.sql",import.meta.url),"utf8"));
  console.log("已归档",await archive(env.ANALYTICS,windowFor(Date.now(),null,true),env.execute));
}

if (process.argv[1]===fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1;});
}
