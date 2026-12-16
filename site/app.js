const el=id=>document.getElementById(id);
const countEvent=typeof recapPrivacy==="undefined" ? ()=>{} : startAnalytics(recapPrivacy);
function vinyl(){
  const dark=document.documentElement.dataset.appearance==="dark";
  const ctx=el("vinyl").getContext("2d");
  ctx.clearRect(0,0,1440,1440);
  record(ctx,720,720,1440,values,"2026","AI RECAP",{
    grid:dark?"#424e48":"#c7d0c9",low:dark?"#dcece2":"#163c35",
    mid:dark?"#7bbdff":"#2860bc",high:dark?"#c5fc68":"#00825e",center:"#c5fc68"
  });
}
vinyl();
document.addEventListener("recap:appearance",vinyl);

const dialog=el("instructions"), account=el("account"), promptBox=el("prompt");
const controls=document.querySelectorAll("[data-mode]");
const platform=el("platform");
platform.value=detectPlatform(navigator);
const selected=()=>instructions[platform.value];
el("sync").textContent=selected().sync;
platform.onchange=()=>{
  el("sync").textContent=selected().sync;
  switchMode(mode);
};
let mode="agent", request=0;
function switchMode(next){
  mode=next;
  request++;
  controls.forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.mode===mode)));
  promptBox.value=selected()[account.checked?"account":"local"][mode];
  promptBox.rows=mode==="agent"?11:6;
  promptBox.scrollTop=0;
  el("copy").querySelector("span").textContent=mode==="agent"?"复制给 AI":"复制终端命令";
  el("hint").textContent=mode==="agent"?"适用于能运行本机命令的助手，如 Codex、Claude Code。":
    platform.value==="wsl"?"在记录所在的 WSL 发行版中运行，使用 Node.js 24+。同目录的年报会被覆盖。":
    "推荐 Node.js 24+，无需另装 SQLite。首次运行可能联网下载，同目录的年报会被覆盖。";
  el("result").textContent="";
}
function preview(next){
  el("quick-status").textContent="";
  account.checked=false;
  switchMode(next);
  dialog.showModal();
}
controls.forEach(b=>b.onclick=()=>switchMode(b.dataset.mode));
document.querySelectorAll("[data-preview]").forEach(b=>b.onclick=e=>{
  e.preventDefault();
  preview(b.dataset.preview);
});
account.onchange=()=>switchMode(mode);
el("dismiss").onclick=()=>dialog.close();
dialog.onclose=()=>{account.checked=false;switchMode("agent");};
dialog.onclick=e=>{
  if(e.target!==dialog)return;
  const b=dialog.getBoundingClientRect();
  if(e.clientX<b.left || e.clientX>b.right || e.clientY<b.top || e.clientY>b.bottom)dialog.close();
};
async function copy(quick){
  const id=++request;
  const action=quick?"agent":mode, targetPlatform=platform.value;
  const result=el(quick?"quick-status":"result");
  result.textContent="";
  try{
    await navigator.clipboard.writeText(quick?selected().local.agent:promptBox.value);
    countEvent(action==="agent"?"copy_ai":"copy_terminal",targetPlatform);
    if(id!==request)return;
    result.textContent=quick?"已复制，请粘贴到本机的 Codex 或 Claude Code。":
      mode==="agent"?"已复制 AI 指令":"已复制终端命令";
    setTimeout(()=>{if(id===request)result.textContent="";},4800);
  }catch{
    countEvent("copy_failed",action);
    if(id!==request)return;
    if(quick)preview("agent");
    promptBox.focus();
    promptBox.select();
    el("result").textContent="已选中，请手动复制";
  }
}
el("quick-copy").onclick=()=>copy(true);
el("copy").onclick=()=>copy(false);

function presentation(r){
  const numeric=v=>{if(!Number.isSafeInteger(v)||v<0)throw Error();return v;};
  if(r.schema!=="agentrecord.wrapped.v1" || !Object.hasOwn(names,r.persona.code) ||
     !/^\d{4}-\d{2}-\d{2}$/.test(r.asOf) || !r.asOf.startsWith(numeric(r.year)+"-") ||
     !Array.isArray(r.days)||r.days.length<365||r.days.length>366)throw Error();
  const months=Array(12).fill(0);
  let sum=0,active=0,peak=0;
  r.days.forEach((d,i)=>{
    const date=new Date(Date.UTC(r.year,0,1+i));
    if(date.toISOString().slice(0,10)!==d.date || date.getUTCFullYear()!==r.year)throw Error();
    const n=numeric(d.tokens);
    sum+=n;
    months[date.getUTCMonth()]+=n;
    if(n>0)active++;
    peak=Math.max(peak,n);
  });
  if(!sum||sum!==r.total||r.active!==active||r.days.at(-1).date.slice(-5)!=="12-31"||
    !Array.isArray(r.sources)||!Array.isArray(r.badges)||!Array.isArray(r.projects)||!(r.median>0))throw Error();
  const pretty=n=>n>=1e8?Number((n/1e8).toFixed(2)).toLocaleString("en-US")+" 亿":n>=1e4?Number((n/1e4).toFixed(2))+" 万":n.toLocaleString("en-US");
  const services=numeric(r.serviceCount??0);
  const available=providers;
  if(services>available.length)throw Error();
  const brandIds=available.filter(key=>Array.isArray(r.serviceBrands)&&r.serviceBrands.includes(key));
  if(r.serviceBrands!==undefined && (!Array.isArray(r.serviceBrands)||brandIds.length!==services||r.serviceBrands.length!==services))throw Error();
  return {zh:true,name:names[r.persona.code][0],code:r.persona.code,year:r.year,active,asOf:r.asOf,
    pair:topPair(r.days),services,brandIds,tracks:clientTracks(r.sources,sum,pretty),
    total:pretty(sum),peak:pretty(peak),ratio:Number((peak/r.median).toFixed(1)),
    mixed:numeric(r.mixed),trio:numeric(r.trio),quartet:numeric(r.quartet),projects:r.projects.length,
    badges:r.badges.length,streak:numeric(r.streak.length),relay:numeric(r.relay),
    toolCount:r.sources.filter(s=>numeric(s.total)>0).length,months:months.map(n=>Math.round(n/sum*1000))};
}
const markChoices=[...document.querySelectorAll(".stamp-options input")];
function show(info){
  const preview=(brandIds,count,branded)=>{
    el("stamp-count").textContent=brandIds.length+" / "+markChoices.length;
    const theme=brandIds.length && branded ? "mix" : "annual";
    bindStudio({...info,brandIds,services:count},matrix,theme,record,poster,story,icons,
      card=>countEvent("poster_download",card));
  };
  for(const choice of markChoices){
    choice.checked=info.brandIds.includes(choice.value);
    choice.onchange=()=>{
      const picked=markChoices.filter(c=>c.checked).map(c=>c.value);
      const toggle=document.querySelector("#studio [data-brands]");
      preview(picked,picked.length,toggle.parentElement.hidden || toggle.checked);
    };
  }
  preview(info.brandIds,info.services,info===example);
  el("clear").hidden=info===example;
}
show(example);
el("file").onchange=async()=>{
  const file=el("file").files[0];
  if(!file)return;
  try{
    if(file.size>16*1024*1024)throw Error();
    const info=presentation(JSON.parse(await file.text()));
    show(info);
    el("status").textContent="已导入 "+info.year+" 年记录，仅保留在当前页面。";
  }catch{
    show(example);
    el("status").textContent="未能导入，当前为示例。请选择完整的 wrapped.json（最大 16 MB）。";
  }finally{el("file").value="";}
};
el("clear").onclick=()=>{
  show(example);
  el("status").textContent="已清除，当前显示示例数据。";
};
