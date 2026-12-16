import { glyph, glyphLicense } from "./glyphs.mjs";
import fs from "node:fs";
import { esc } from "../build/utils.mjs";
import { personality, badgeLabel } from "./identity.mjs";
import QRCode from "qrcode";
import { record, poster, story, bindStudio, topPair } from "./record.mjs";
import { billingProfile } from "./billing.mjs";
import { monthlyChart, shareRing, bindTrend } from "./charts.mjs";
import { brands, clientMarks, iconLicense } from "./brands.mjs";
import { clientTracks, meterTracks, tokenPoster } from "./token-posters.mjs";

const styles = fs.readFileSync(new URL("./wrapped.css", import.meta.url), "utf8");
export const galleryStyles = fs.readFileSync(new URL("./gallery.css", import.meta.url), "utf8");
const clients = Object.fromEntries(Object.entries(clientMarks).map(([id,mark])=>[id,mark.label]));
const format = n => n.toLocaleString("en-US");
function compact(n, zh) {
  const sizes = zh ? [[1e8, " 亿"], [1e4, " 万"]] : [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "K"]];
  for (const [size, unit] of sizes) if (n >= size) return Number((n / size).toFixed(2)).toLocaleString("en-US") + unit;
  return format(n);
}
const monthly = r => Array.from({ length: 12 }, (_, m) => r.days.filter(d => +d.date.slice(5, 7) === m + 1).reduce((s, d) => s + d.tokens, 0));
const data = x => JSON.stringify(x).replaceAll("<", "\\u003c");
function head(locale, title) {
  return `<!doctype html><html lang="${locale}"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
    <title>${esc(title)} · AgentRecord</title>`;
}

export function posterInput(r, locale) {
  const zh = locale === "zh-CN";
  const { name } = personality(r.persona.code, zh);
  return { zh, name, code: r.persona.code, year: r.year, active: r.active, asOf: r.asOf,
    projects:r.projects.length, relay:r.relay, mixed:r.mixed, trio:r.trio, quartet:r.quartet,
    peak:shortPeak(r,zh),ratio:r.median ? Number((r.peak.tokens/r.median).toFixed(1)) : 0,
    toolCount:r.sources.filter(s=>s.total>0).length, pair:topPair(r.days),
    tracks:clientTracks(r.sources,r.total,n=>compact(n,zh)),
    total: compact(r.total, zh), streak: r.streak.length, badges: r.badges.length,
    months: monthly(r).map(n => Math.round(n / Math.max(1, r.total) * 1000)) };
}
const canvas = `<canvas id="poster" role="img" width="1080" height="1440" aria-label="AI Recap"></canvas>`;
// CLI exports include single-topic posters not shown in the gallery.
const themes = new Set(["annual","tracks","meters","mix","identity","passport","anonymous","duo","tools","streak","peak","tokens"]);
const shortPeak = (r,zh) => compact(r.peak?.tokens||0,zh);
// One shared destination for every poster. No report, user or tool identifiers.
const qr = QRCode.create("https://recap.ouvo.ai/?from=poster", {errorCorrectionLevel:"M"}).modules;
export const matrix = Array.from({length:qr.size},(_,i)=>qr.data.slice(i*qr.size,(i+1)*qr.size).join(""));
export function studio(zh) {
  const t=(cn,en)=>zh?cn:en;
  const button=(icon,label,action)=>`<button type="button" data-${action} title="${label}" aria-label="${label}">${glyph(icon)}</button>`;
  const actions=button("copy",t("复制文案","Copy caption"),"copy")+button("download",t("下载 PNG","Download PNG"),"save");
  const list=[["annual",t("年度回顾","Annual recap")],["tracks",t("工具排行","Tool rankings")],["meters",t("平台用量","Provider usage")]];
  return `${glyphLicense}<div id="studio" class="gallery">
    <div class="gallery-head"><h2>${t("年度海报","Your posters")}</h2>
      <label hidden><input type="checkbox" role="switch" data-brands>${t("年度回顾显示品牌","Show brands on recap")}</label></div>
    <div class="prints">${list.map(([id,title])=>`<article data-card="${id}" hidden>
      <button type="button" class="proof" aria-label="${t("放大预览","Preview")}: ${title}" aria-haspopup="dialog">
      <canvas role="img" width="1080" height="1440" aria-label="${title}"></canvas>${glyph("expand")}</button>
      <div class="print-foot"><h3>${title}</h3>${actions}</div></article>`).join("")}</div>
    <output role="status"></output>
    <dialog aria-labelledby="proof-title">
      <div class="print-foot"><h3 id="proof-title"></h3>${button("x",t("关闭","Close"),"close")}</div>
      <canvas role="img" width="1080" height="1440" aria-labelledby="proof-title"></canvas>
      <textarea aria-label="${t("分享文案","Caption")}" rows="3" readonly></textarea>
      <div class="print-foot">${button("arrow-left",t("上一张","Previous poster"),"prev")}<span></span>
      ${button("arrow-right",t("下一张","Next poster"),"next")}${actions}</div>
      <output role="status"></output>
    </dialog>
  </div>`;
}
function paint(r, locale, theme, privatePage, profile) {
  if (!themes.has(theme)) throw Error("Unknown poster theme");
  const info=posterInput(r,locale);
  const passport=["passport","anonymous","mix"].includes(theme);
  if (privatePage || passport) {
    const summary=profile ?? billingProfile(r.billing ?? []);
    info.services=summary.services;
    if (privatePage || theme!=="anonymous") info.brandIds=summary.serviceBrands;
  }
  if (privatePage || theme==="meters") {
    info.meters=meterTracks(r.billing??[],n=>compact(n,info.zh),info.zh);
  }
  if (passport && !info.services) throw Error("This theme needs verified service activity via --billing");
  if (theme==="duo" && !info.pair) throw Error("The duo theme needs a day with two active tools");
  if (theme==="tracks" && !info.tracks.length) throw Error("Tool totals must match the report total");
  if (theme==="meters" && !info.meters.length) throw Error("Provider readings need token records via --billing");
  const view=story(info,theme);
  const marks={...brands,...clientMarks};
  const keys=new Set(info.brandIds);
  if(privatePage || theme==="tracks") for (const row of info.tracks) keys.add(row.id);
  if(theme==="meters") for (const row of view.cover.rows) keys.add(row.id);
  const art=keys.size
    ? iconLicense+"\nconst icons="+data(Object.fromEntries([...keys].map(id=>[id,marks[id]])))+";"
    : "const icons={};";
  const meta={zh:info.zh,year:info.year};
  if(theme!=="meters") meta.asOf=info.asOf;
  if(theme!=="tracks" && theme!=="meters") meta.months=info.months;
  const code=privatePage
    ? `${story}\n(${bindStudio})(${data(info)},${data(matrix)},${data(theme)},record,poster,story,icons);`
    : `poster(document.getElementById("poster"),${data(meta)},record,${data(theme)},${data(matrix)},()=> (${data(view)}),icons);`;
  return `<script>${art}\n${record}\n${privatePage||view.cover?tokenPoster:""}\n${poster}\n${code}</script>`;
}
export function renderShare(r, locale, theme="annual") {
  return head(locale, r.year + " AI Recap") + `<style>*{margin:0}body{background:#171819}canvas{display:block;width:min(100%,1080px);margin:auto}</style></head><body><a href="https://recap.ouvo.ai/" rel="noreferrer">${canvas}</a>${paint(r, locale,theme,false)}</body></html>`;
}

// Restore the palette before first paint. Some file:// viewers disallow storage.
export function appearance() {
  const root=document.documentElement;
  const key="agentrecord.recap.appearance";
  root.dataset.appearance="dark";
  try {
    if(localStorage.getItem(key)==="light")root.dataset.appearance="light";
  } catch {}
  document.addEventListener("DOMContentLoaded",()=>{
    const buttons=document.querySelectorAll("[data-palette]");
    function sync(){
      buttons.forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.palette===root.dataset.appearance)));
    }
    sync();
    buttons.forEach(button=>button.onclick=()=>{
      const next=button.dataset.palette;
      if(next===root.dataset.appearance)return;
      root.dataset.appearance=next;
      sync();
      try {localStorage.setItem(key,next);} catch {}
      document.dispatchEvent(new Event("recap:appearance"));
    });
  });
}

function interaction() {
  const note = document.getElementById("readout");
  const point = i => {
    document.querySelector(".cell.selected")?.classList.remove("selected");
    const target = document.getElementById("d" + i);
    if (!target) return;
    target.classList.add("selected");
    note.textContent = target.getAttribute("aria-label");
  };
  const cells = document.querySelectorAll(".cell");
  cells.forEach((el, i) => {
    for (const ev of ["focus", "pointerenter", "click"]) el.addEventListener(ev, () => point(i));
    el.addEventListener("keydown", e => {
      const move = { ArrowRight: 7, ArrowLeft: -7, ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (!move || !cells[i + move]) return;
      e.preventDefault();
      el.tabIndex = -1;
      cells[i + move].tabIndex = 0;
      cells[i + move].focus();
    });
  });
  const nav=[...document.querySelectorAll("nav a")];
  const sections=nav.map(b=>document.querySelector(b.hash));
  const header=document.querySelector("header");
  function syncNav(){
    const indices=sections.map(s=>s.getBoundingClientRect().top);
    const current=indices.findLastIndex(top=>top<=header.offsetHeight+24);
    nav.forEach((b,i)=>{
      if(i===Math.max(0,current))b.setAttribute("aria-current","location");
      else b.removeAttribute("aria-current");
    });
  }
  syncNav();
  window.addEventListener("scroll",syncNav,{passive:true});
}

export function brandIcon(key) {
  const {label,color,paths}=brands[key]??clientMarks[key];
  return `<svg viewBox="0 0 24 24" width="28" height="28" fill="${color}" fill-rule="evenodd" role="img" aria-label="${label}"><title>${label}</title>${paths.map(([path,opacity=1])=>`<path d="${path}" opacity="${opacity}"/>`).join("")}</svg>`;
}

function billingSection(rows, profile, t) {
  const {plans,services,subscriptions,metered}=profile;
  const usage = new Map();
  const orders = [];
  const period = ({start,end,rollingDays}) => rollingDays
    ? t(`近 ${rollingDays} 天 · ${end} 查询`,`Last ${rollingDays} days · checked ${end}`)
    : start===end ? start : start+" ~ "+end;
  const providerName = b => b.provider==="Bailian" ? t("阿里云百炼","Alibaba Cloud Bailian") :
    b.provider==="OpenAI" && b.source==="google-play" ? "ChatGPT" : esc(b.provider);
  const title = b => providerName(b) + (b.source==="google-play" ? " · Google Play" : "");
  const decimal = (value, min=0) => value.toLocaleString("en-US",{minimumFractionDigits:min, maximumFractionDigits:20});
  const amount = (unit, cents) => unit+" "+format(cents/100n)+"."+String(cents%100n).padStart(2,"0");
  const labels = {
    api:"API", subscription:t("订阅","Plan"), platform:t("平台","Platform"),
    paid:t("实付","Payment"), cost:t("消费","Spend"), topup:t("充值","Top-up"), savings:t("已节省","Savings"),
    tokens:"Token", requests:t("请求","Requests"), credits:t("已耗额度","Credits used"), percent:t("已用比例","Quota used")
  };
  for (const row of rows) {
    if (row.kind==="subscription" && row.metric==="paid") {
      orders.push(row);
    } else {
      const key = [row.provider,row.kind,row.rollingDays ?? row.start,row.end].join(":");
      if (!usage.has(key)) usage.set(key,[]);
      usage.get(key).push(row);
    }
  }
  const trend = (unit,months) => {
    const high=months.reduce((a,b)=>a>b?a:b);
    const peaks=months.flatMap((v,i)=>v===high ? [i+1] : []).join(", ");
    const bars=months.map((v,i)=>{
      const month=String(i+1).padStart(2,"0");
      const caption=month+" · "+(v ? amount(unit,v) : t("无付款记录","No payment recorded"));
      return `<div title="${caption}" aria-label="${caption}" role="img">
        <i class="${v===high?"highest":v?"":"empty"}" style="height:${Number(v)*76/Number(high)}px"></i>${month}</div>`;
    }).join("");
    return `<div class="bill-chart">${bars}</div><small>${t(`订阅付款最高：${peaks} 月`,`Peak subscription month: ${peaks}`)} · <b>${amount(unit,high)}</b></small>`;
  };
  const paid = [...plans].map(([unit,{total,items,months,dated}])=>`<div class="bill-plan">
    <small>${t("订阅订单合计","Subscription payments")}</small><strong>${amount(unit,total)}</strong>
    ${dated ? trend(unit,months) : ""}
    ${[...items.values()].sort((a,b)=>Number(b.cents-a.cents)).map(({provider,source,cents})=>`<div class="bill-line">
      <b>${title({provider,source})}</b><span>${amount(unit,cents)} · ${(Number(cents)*100/Number(total)).toFixed(1)}%</span>
      <div class="rail"><i style="width:${Number(cents)*100/Number(total)}%"></i></div>
    </div>`).join("")}</div>`).join("");
  const detail = orders.length ? `<details><summary>${t("订阅付款记录","Subscription payments by period")}</summary>
    ${orders.sort((a,b)=>a.start.localeCompare(b.start)).map(b=>`<div class="bill-line">
      <b>${title(b)}<small>${period(b)}</small></b><span>${b.unit} ${decimal(b.value,2)}</span></div>`).join("")}
    </details>` : "";
  const measure = b => {
    const slot = b.metric ? "money" : b.unit==="requests" ? "requests" : "volume";
    const value = b.metric ? b.unit+" "+decimal(b.value,2) : decimal(b.value)+(b.unit==="percent"?"%":"");
    return `<div class="bill-${slot}"><small>${labels[b.metric ?? b.unit]}</small>
      <span>${b.approximate?"≈ ":""}${value}</span></div>`;
  };
  const comparison = [...usage.values()].map(group=>{
    const first = group[0];
    return `<div class="bill-usage"><div><b>${providerName(first)} · ${labels[first.kind]}</b>
      <small>${period(first)}</small></div>
      ${group.map(measure).join("")}
    </div>`;
  }).join("");
  return `<section class="wrap billing" id="billing">
    <div class="title"><h2>${t("年度 AI 消费画像","My AI spending")}</h2>
      <small>${glyph("lock-keyhole")} ${t("仅私人年报可见","Private report only")}</small></div>
    <div class="bill-summary">
      <div class="brand-roll">${profile.serviceBrands.map(key=>`<span>${brandIcon(key)}${brands[key].label}</span>`).join("")}</div>
      <div class="metrics">
        <div><strong>${services}</strong><small>${t("AI 服务","Services")}</small></div>
        <div><strong>${subscriptions}</strong><small>${t("付费订阅","Subscriptions")}</small></div>
        <div><strong>${metered}</strong><small>${t("有用量记录","With tokens")}</small></div>
      </div>
    </div>
    ${paid ? `<details><summary>${t("订阅金额与月度趋势","Subscriptions by month")}</summary><div class="bill-plans">${paid}</div>${detail}</details>` : ""}
    ${comparison ? `<details><summary>${t("平台用量与费用","Provider activity")}</summary>
      <small>${t("各平台统计期不同，消费、节省与充值分列。平台用量不叠加到年度 Token。","Coverage varies. Spend, savings and top-ups are separate. Provider usage is excluded from annual tokens.")}</small>
      ${comparison}</details>` : ""}
  </section>`;
}

export function renderReport(r, locale, owner, theme="annual") {
  const profile=billingProfile(r.billing ?? []);
  const zh = locale === "zh-CN";
  const t = (cn, en) => zh ? cn : en;
  const short = n => compact(n, zh);
  const md = d => d ? (zh ? Number(d.slice(5, 7)) + " 月 " + Number(d.slice(8)) + " 日" : d.slice(5)) : "—";
  const metric = (value, title) => `<div><strong>${value}</strong><small>${title}</small></div>`;
  const empty = t("没有可核验的记录", "No verified records");
  const dayLabel = d => d.date + "   /   " + (d.tokens ? format(d.tokens) + " Token" : d.status === "future" ? t("尚未到来", "Upcoming") :
    d.status === "reported" ? t("已报告 0", "Reported zero") : t("无记录", "No record"));
  const firstOffset = (new Date(r.year + "-01-01").getUTCDay() + 6) % 7;
  const weeks = Math.ceil((r.days.length + firstOffset) / 7);
  const heat = r.days.map((d, i) => {
    const level = d.tokens ? Math.ceil(Math.pow(d.tokens / r.peak.tokens, .47) * 5) : d.status;
    const selected = d.date === r.peak?.date || (!r.peak && i === 0);
    return `<button id="d${i}" aria-label="${dayLabel(d)}" tabindex="${selected ? 0 : -1}" class="cell c${level}${selected ? " selected" : ""}"></button>`;
  }).join("");
  const persona = personality(r.persona.code, zh);
  const axes = zh ? ["活跃至少 3 天的项目", "出现子任务的天数", "多工具活跃日", "最长连续活跃天数"] :
    ["Projects active on 3+ days", "Days with child sessions", "Multi-tool days", "Longest streak"];
  const sourceRows = r.sources.map(s => `<div class="source">
    <b>${clients[s.client]}</b><span>${s.total ? short(s.total) : "—"}</span>
    <div class="rail"><i style="width:${100 * s.total / (r.total || 1)}%"></i></div>
    <small>${s.total ? `${(100 * s.total / r.total).toFixed(1)}% · ${s.first.slice(5)} ~ ${s.last.slice(5)}` : empty}</small>
    <small>${s.sessions} ${t("段本地会话", "local sessions")}</small>
  </div>`).join("");
  const projectRows = r.projects.map((p, i) => `<div class="project">
    <b>${esc(p.name)}</b>
    <div class="timeline" aria-hidden="true">${p.dates.map(d => `<i style="left:${(Date.parse(d) - Date.UTC(r.year, 0, 1)) / 864000 / r.days.length}%"></i>`).join("")}</div>
    <span>${p.dates.length} ${t("天", "d")}</span>
    <small>${p.sessions} ${t("段", "sessions")}</small></div>`);
  const hour = r.hours.indexOf(Math.max(...r.hours));
  const account = !!r.accountEnd;
  const quartetDays = r.days.filter(d => Object.keys(clients).filter(k=>d[k]).length>=4).map(d => md(d.date));
  const warnings = {
    unreadable: t("部分文件无法读取", "Some files unreadable"),
    identity: t("会话标识不一致，已跳过", "Skipped mismatched session IDs"),
    codexLine: t("跳过不完整的 Codex 日志行", "Incomplete Codex lines skipped"),
    claudeLine: t("跳过不完整的 Claude 日志行", "Incomplete Claude lines skipped"),
    codexIndex: t("索引不可用", "Thread index unavailable"),
    opencode: t("opencode 数据库读取不完整", "Incomplete opencode data"),
    deepseek: t("部分 DeepSeek Harness 记录无法读取", "Some DeepSeek Harness records unavailable"),
    workbuddy: t("部分 WorkBuddy 记录缺失或用量不一致，已跳过", "Skipped incomplete or conflicting WorkBuddy records"),
    zstd: t("当前 Node 不支持 Zstd，未读压缩文件", "Zstd unavailable; compressed files skipped"),
    agySummary: t("Antigravity 项目映射不完整", "Incomplete Antigravity workspace map"),
    antigravity: t("Antigravity 部分记录无法核实", "Some Antigravity rows unverifiable"),
    account: account ? t("本次账户查询不可用，保留已归档的日汇总","Using archived account days; refresh unavailable") : t("账户汇总不可用，采用本地日志", "Account unavailable; using local logs")
  };
  const note = t("本机记录只覆盖仍可读取的部分。空白不等于零，Token 不等于工时、费用或产出。",
    "Available records only. Gaps are not zeros. Tokens do not measure time, cost or output.");
  const tools=r.sources.filter(s=>s.total>0);
  const hasBilling=!!r.billing?.length;
  const marks={century:"calendar-days",streak:"flame",dawn:"moon",parallel:"layers",comeback:"repeat-2",
    orbit:"orbit",ensemble:"git-fork",mix:"audio-lines",quartet:"radio",billion:"zap",regular:"activity",seasons:"sparkles",focus:"focus"};
  const quarterTable=`<details><summary>${t("季度汇总","Quarterly summary")}</summary>
    <div class="quarter axis"><span></span><span>Token</span><span>${t("活跃日","Days")}</span><span>${t("会话","Sessions")}</span><span>${t("子会话","Children")}</span></div>
    ${r.quarters.map(q=>`<div class="quarter"><b>Q${q.quarter}</b><span>${q.tokens?short(q.tokens):"—"}</span><span>${q.active||"—"}</span><span>${q.sessions||"—"}</span><span>${q.sessions?q.children:"—"}</span></div>`).join("")}
    <small>${t("会话按年内首次可见时间统计，包含自动化与子会话。","Sessions include automation and child sessions, dated by their first observation this year.")}</small></details>`;
  return head(locale, r.year + t(" AI 年报", " AI Recap")) + `<script>(${appearance})();</script>
  <style>${styles}\n${galleryStyles}</style></head><body>
  <header><div class="wrap mast">
    <a class="brand" href="#s1"><i></i>AI Recap</a>
    <nav aria-label="${t("年报章节","Chapters")}">
      <a href="#s1">${t("总览","Overview")}</a><a href="#tools">${t("工具","Tools")}</a><a href="#rhythm">${t("节奏","Activity")}</a>
      ${hasBilling?`<a href="#billing">${t("消费","Spending")}</a>`:""}<a href="#profile">${t("画像","Profile")}</a>
    </nav>
    <div class="mast-actions">
      <div class="palette" role="group" aria-label="${t("外观","Appearance")}">
        <button type="button" data-palette="light" aria-label="${t("亮色","Light")}" title="${t("亮色","Light")}">${glyph("sun")}</button>
        <button type="button" data-palette="dark" aria-label="${t("暗色","Dark")}" title="${t("暗色","Dark")}">${glyph("moon")}</button>
      </div>
      <a class="jump" href="#studio">${t("年度海报","Posters")} ${glyph("arrow-up-right")}</a>
    </div>
  </div></header>
  <main>
  <section id="s1"><div class="wrap cover">
    <div class="intro">
      <div class="headline"><h1>${t(`我的 ${r.year} AI 年报`,`My ${r.year} AI year`)}</h1>
        <div><strong>${short(r.total)}</strong> <span>Token</span></div>
      </div>
      <div class="metrics">${metric(r.active,t("活跃天数","Active days"))}
        ${metric(format(r.sessions),t("本地会话","Local sessions"))}${metric(r.projects.length,t("参与项目","Projects"))}</div>
    </div>
    ${monthlyChart(r,clients,short,t)}
    <div class="cover-foot"><span>${r.first? r.first+" ~ "+r.asOf:empty}</span>
      <span>${account?t("含 Codex 账户日汇总","Includes Codex account totals"):t("仅本地工具记录","Local tools only")}</span>
      <span>${glyph("lock-keyhole")} ${esc(owner)}</span></div>
  </div></section>

  <section class="wrap tools" id="tools">
    <div class="title"><h2>${t("工具排行","Top tools")}</h2>
      <p>${t(`共用过 <b>${tools.length}</b> 款工具，<b>${r.mixed}</b> 天用到不止一款。`,`<b>${tools.length}</b> tools, <b>${r.mixed}</b> days with more than one.`)}</p></div>
    ${shareRing(r,clients,short,t,brandIcon)}
    <div class="notes">
      <details><summary>${t("工具与模型明细","Tool & model details")}</summary>
        ${sourceRows}
        ${r.modelUsage?.length ? `<details><summary>${t("各模型本地用量","Local tokens by model")}</summary>
        <small>${t("已含缓存。这是独立的本地明细，不追加到账户总数，也不代表订阅扣费。","Local events including recorded cache. Not added to account totals, not a billing statement.")}</small>
        ${r.modelUsage.map(m=>`<div class="model"><b>${esc(m.model)}<small>${clients[m.client]}</small></b>${format(m.tokens)}</div>`).join("")}</details>` : ""}
        <details><summary>${t("各模型本地会话","Sessions by model")}</summary><small>${t("每段本地会话取首个可识别模型，未识别的不列入。", "First recognized model per local session, where available.")}</small>
        ${r.models.map(m=>`<div class="model"><b>${esc(m.name)}</b>${m.count}</div>`).join("") || empty}</details>
      </details>
      ${quarterTable}
    </div>
  </section>

  <section class="rhythm" id="rhythm"><div class="wrap">
    <div class="title"><h2>${t("工作节奏","Activity")}</h2>
      <p>${r.streak.length ? t(`最长连续活跃 <b>${r.streak.length} 天</b>，${md(r.streak.start)} 至 ${md(r.streak.end)}。`,
        `Longest streak: <b>${r.streak.length} days</b>, ${md(r.streak.start)} to ${md(r.streak.end)}.`):empty}</p></div>
    <div class="plot">
      <div class="months">${monthly(r).map((v, i) => `<span title="${format(v)}">${String(i + 1).padStart(2,"0")}</span>`).join("")}</div>
      <div class="grid" style="--weeks:${weeks}">${firstOffset ? `<i style="grid-row:span ${firstOffset}"></i>` : ""}${heat}</div>
      <div class="caption"><output id="readout">${r.peak ? dayLabel(r.peak) : empty}</output><div class="legend">${t("无记录", "Unknown")}<i class="cunknown"></i> · ${t("低", "Low")}${[1,2,3,4,5].map(i=>`<i class="c${i}"></i>`).join("")}${t("高", "High")}</div></div>
    </div>
    <p class="peak">${r.peak ? t(`<b>${md(r.peak.date)}</b> 用量最高，单日 <b>${short(r.peak.tokens)} Token</b>，是活跃日中位数的 <b>${(r.peak.tokens/r.median).toFixed(1)} 倍</b>。`,
      `Peak: <b>${short(r.peak.tokens)} tokens</b> on ${md(r.peak.date)}, <b>${(r.peak.tokens/r.median).toFixed(1)}×</b> the active-day median.`):empty}</p>
    ${r.git.length ? `<details><summary>${t("当日 Git 提交","Git activity")}</summary><div class="credits">${r.git.map(g=>`<div><b>${esc(g.name)}</b><span>${g.count} commits</span></div>`).join("")}</div>
      <small>${t("当天与本地 Git 邮箱匹配的非合并提交。仅作同日对照，不把用量归给仓库。","Same-day non-merge commits matching local Git email. Not a token attribution.")}</small></details>` : ""}
    <div class="pair">
      <div><h3>${t("会话开始时间","Session start times")}</h3>
        <p>${r.sessions?t(`<b>${hour}:00 至 ${(hour+1)%24}:00</b> 开始的会话最多，<b>${r.night}</b> 天凌晨五点前有记录。`,
         `Most starts at <b>${hour}:00</b>. Records before 05:00 on ${r.night} days.`):empty}</p>
        <div class="hours">${r.hours.map((v,i)=>`<i title="${i}:00 · ${v}" style="height:${v / Math.max(1,...r.hours) * 100}%" class="${i===hour?"hot":""}"></i>`).join("")}</div>
        <div class="caption"><span>00</span><span>06</span><span>12</span><span>18</span><span>23</span></div>
      </div>
      <div><h3>${t("项目足迹","Project activity")}</h3>
        <p>${t(`<b>${r.regular}</b> 个项目活跃至少三天，单日最多涉及 <b>${r.parallel}</b> 个项目。`,`<b>${r.regular}</b> projects active on 3+ days, up to <b>${r.parallel}</b> in one day.`)}</p>
        <div class="projects">
          <div class="project axis"><span>${t("项目", "Project")}</span><div class="months">${Array.from({length:12},(_,i)=>`<span>${i+1}</span>`).join("")}</div><span>${t("活跃","Days")}</span><small>${t("会话","Sessions")}</small></div>
          ${projectRows.slice(0,4).join("") || empty}
          ${projectRows.length>4?`<details><summary>${t("其他项目","Other projects")} · ${projectRows.length-4}</summary>${projectRows.slice(4).join("")}</details>`:""}
        </div>
      </div>
    </div>
  </div></section>
  ${hasBilling ? billingSection(r.billing,profile,t) : ""}
  <section id="profile" class="profile"><div class="wrap pair">
    <div><h2>${t("年度 AI 人格","AI work type")}</h2><h3 class="typeName">${persona.name}</h3><p>${persona.line}</p>
      ${r.persona.axes.length ? `<details><summary>${t("这个称号的依据","Why this type?")}</summary>
        ${r.persona.axes.map((a,i)=>`<div class="model"><b>${a.letter} · ${axes[i]}</b>${a.value} / ${a.threshold}</div>`).join("")}
        <small>${t("左为观测值，右为分界。只描述工作节奏，不给能力评分。","Observed / threshold. This describes a rhythm, not a score.")}</small></details>` : ""}
    </div>
    <div><h2>${t("解锁成就","Achievements")} <span>${r.badges.length} / ${r.possibleBadges}</span></h2>
      <div class="badges">${r.badges.map(b=>{
        const [name,description]=badgeLabel(b.id,zh);
        return `<details class="badge"><summary>${glyph(marks[b.id])}<b>${name}</b></summary>
          <div>${description}<br><strong>${b.value}</strong> / ${t("门槛", "target")} ${b.threshold}
          ${b.id==="comeback" ? `<br>${esc(r.comeback.name)} · ${md(r.comeback.from)} ~ ${md(r.comeback.date)}` : ""}
          ${b.id==="quartet" ? `<br>${quartetDays.join(" · ")}` : ""}</div></details>`;
      }).join("") || t("还没有解锁成就","No achievements yet")}</div>
    </div>
  </div></section>
  <section class="posters"><div class="wrap">${studio(zh)}</div></section>
  <footer class="wrap">
    <details><summary>${t("数据覆盖与统计口径","Coverage and method")} · ${esc(r.timezone)} · ${r.asOf}</summary>
      <p>${note} ${t("请将 HTML 和 JSON 留在本机，仅分享海报。", "Keep the HTML and JSON private. Share the poster only.")}</p>
      ${r.fromLedger?`<p>${t("本页来自本地账本，项目已匿名。以下扫描信息仅反映上次同步，未重读的文件不会产生新的解析计数。","Replayed from local ledger. Project aliases are private. Scan metadata reflects the last sync; unchanged files add no parsing counts.")}</p>`:""}
      <p>${t("各工具按各自记录加总，含已记录的缓存用量。账户日期沿用原始日标签，本地时间按所选时区换算。", "Totals use each tool's recorded counts including reported cache. Original account day labels; local dates in the selected zone.")}</p>
      <p>${t("DeepSeek Harness 按每次回复记录的 Token 数去重。模型与客户端是同一次用量的两种分类。","DeepSeek Harness uses deduplicated assistant usage. Tool and model totals overlap.")}</p>
      ${r.sources.some(s=>s.client==="workbuddy" && s.total) ? `<p>${t("WorkBuddy 按消息 ID 去重，包含工具调用和子任务。缓存已计入总量。","WorkBuddy includes tool calls and subagents, deduplicated by message ID. Totals already include cached input.")}</p>` : ""}
      <p>Codex · ${account ? t(`采用账户日汇总 ${r.accountStart} 至 ${r.accountEnd}。账户保留的汇总可能包含已删除会话的用量，无法反推明细。本地事件合计 ${format(r.localCodex)}；账户截止日后本地另有 ${format(r.pending)} Token，均不叠加。`,
        `Account days ${r.accountStart} to ${r.accountEnd}. Aggregates may include deleted sessions; details are not recoverable from them. Local deltas: ${format(r.localCodex)}, including ${format(r.pending)} after cutoff. Neither is added.`) : t("按本地会话累计用量的正增量计算。","Local positive cumulative deltas.")}</p>
      ${r.audit ? `<p>${t(`扫描 ${r.audit.files} 个 Codex 文件，其中归档 ${r.audit.archived} 个，压缩 ${r.audit.compressed} 个。跳过 ${r.audit.unindexed} 个未匹配索引的文件，索引缺文件 ${r.audit.missing} 个。没有索引不代表已删除。自动评审不计入本地会话。`, `${r.audit.files} Codex files, ${r.audit.archived} archived, ${r.audit.compressed} compressed. ${r.audit.unindexed} unindexed skipped, ${r.audit.missing} missing. Unindexed does not imply deletion. Auto reviews excluded from session counts.`)}</p>` : ""}
      <p>${t("Claude Code 按消息去重；opencode 合并两代消息表并按消息 ID 去重。","Claude Code messages deduplicated; opencode message IDs reconciled across both schemas.")}</p>
      ${r.agy ? `<p>Antigravity · ${t(`本地数据库 ${r.agy.databases} 个，采用 ${r.agy.accepted} 条生成记录。字段映射非官方，核对输出分项；跳过无用量 ${r.agy.empty}、缺时间 ${r.agy.undated}、不一致 ${r.agy.inconsistent}、重复 ${r.agy.duplicates}，不可读库 ${r.agy.unavailable}。`, `${r.agy.databases} databases; ${r.agy.accepted} generations. Unofficial mapping with output checks. Skipped: ${r.agy.empty} empty, ${r.agy.undated} undated, ${r.agy.inconsistent} inconsistent, ${r.agy.duplicates} duplicates; ${r.agy.unavailable} stores unreadable.`)}</p>` : ""}
      ${r.warnings.map(w=>`<p>${esc(warnings[w]||w)}</p>`).join("")}
    </details>
    <div class="caption"><b>AgentRecord / ${r.year}</b><a href="#s1">${t("回到开头","Back to start")} ↑</a></div>
  </footer>
  </main>${paint(r,locale,theme,true,profile)}
  <script>(${bindTrend})();(${interaction})();</script>
  </body></html>`;
}
