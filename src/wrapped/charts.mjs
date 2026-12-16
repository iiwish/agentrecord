const colors={codex:"var(--codex)",claude:"var(--claude)",opencode:"var(--opencode)",
  antigravity:"var(--antigravity)",deepseek:"var(--deepseek)",workbuddy:"var(--workbuddy)"};
const pad=n=>String(n).padStart(2,"0");

export function monthlyChart(r,clients,short,t) {
  const tools=r.sources.filter(s=>s.total);
  const months=Array.from({length:12},(_,i)=>{
    const days=r.days.filter(d=>+d.date.slice(5,7)===i+1);
    const tokens=days.reduce((s,d)=>s+d.tokens,0);
    const active=days.filter(d=>d.tokens>0).length;
    const parts=tools.map(({client})=>({client,value:days.reduce((n,d)=>n+(d[client]||0),0)}));
    const name=t(`${i+1} 月`,new Date(Date.UTC(r.year,i,1)).toLocaleString("en-US",{month:"short",timeZone:"UTC"}));
    const blank=days.every(d=>d.status==="future") ? t("尚未到来","Upcoming")
      : days.some(d=>d.status==="reported") ? t("已记录 0","Reported zero") : t("无记录","No records");
    const label=name+" · "+(tokens ? `${short(tokens)} Token · ${active} ${t("天活跃","active days")}` : blank);
    return {label,parts,tokens,active,name,observed:days.some(d=>d.status==="active"||d.status==="reported")};
  });
  const peak=Math.max(0,...months.map(m=>m.tokens));
  const selected=months.findIndex(m=>m.tokens===peak);
  function ticks(max,format) {
    if(!max)return "";
    const base=10**Math.floor(Math.log10(max/3));
    const target=max/(3*base);
    const nice=[1,2,2.5,5,10].reduce((a,b)=>Math.abs(a-target)<Math.abs(b-target)?a:b);
    const step=Math.max(1,Math.ceil(nice*base));
    return Array.from({length:Math.floor(max/step)+1},(_,i)=>
      `<span style="bottom:${i*step/max*100}%"><i>${format(i*step)}</i></span>`).join("");
  }
  const bars=months.map((m,i)=>{
    const stacks=m.parts.filter(p=>p.value).map(p=>`<i style="background:${colors[p.client]};height:${100*p.value/(peak||1)}%"></i>`).join("");
    const amounts=m.parts.filter(p=>p.value).map(p=>clients[p.client]+": "+p.value.toLocaleString("en-US")).join(" · ");
    return `<button type="button" aria-label="${m.label}" aria-pressed="${i===selected}" title="${amounts||m.label}"
      data-total="${m.tokens}" data-days="${m.active}" data-gap="${!m.observed}">
      <span class="stack">${stacks}</span><b>${pad(i+1)}</b></button>`;
  }).join("");
  return `<figure class="monthly" aria-label="${t("逐月活跃趋势","Monthly activity")}">
    <div class="chart-head">
      <div class="chart-mode" role="group" aria-label="${t("月度图表","Monthly chart")}">
      <button aria-pressed="true">${t("Token 用量","Tokens")}</button>
      <button aria-pressed="false">${t("活跃天数","Active days")}</button>
      <button aria-pressed="false">${t("工具分布","By tool")}</button></div>
      <output id="month-readout">${months[selected].label}</output>
    </div>
    <div class="trend">
      <div class="scale token-scale" aria-hidden="true">${ticks(peak,short)}</div>
      <div class="scale activity-scale" aria-hidden="true">${ticks(Math.max(...months.map(m=>m.active)),String)}</div>
      <canvas aria-hidden="true"></canvas><div class="columns">${bars}</div></div>
    <div class="chart-key">${tools.map((s,i)=>`<span><i style="background:${colors[s.client]}"></i>${clients[s.client]} <b
      data-amounts="${months.map(m=>m.parts[i].value ? short(m.parts[i].value) : "-").join("|")}"></b></span>`).join("")}</div>
  </figure>`;
}

export function shareRing(r,clients,short,t,icon) {
  const tools=r.sources.filter(s=>s.total>0).sort((a,b)=>b.total-a.total);
  if(!tools.length) return "";
  let sum=0;
  const stops=tools.map(s=>{
    const start=sum;
    sum+=s.total/r.total*100;
    return `${colors[s.client]} ${start}% ${sum}%`;
  });
  const percent=s=>s.total/r.total<.001?"&lt;0.1%":(100*s.total/r.total).toFixed(1)+"%";
  return `<div class="mix">
    <div class="share-ring" aria-hidden="true" style="background:conic-gradient(${stops.join(",")})">
      <div class="grooves"><div><strong>${percent(tools[0])}</strong><span>${clients[tools[0].client]}</span></div></div></div>
    <div class="mix-list">
      <div class="tool-row axis"><span>${t("工具","Tool")}</span><span>${t("活跃天数","Days")}</span><span>Token</span><span>${t("占比","Share")}</span></div>
      ${tools.map((s,i)=>`<button class="tool-row" aria-pressed="${i===0}" style="--tool:${colors[s.client]}">
        <span>${icon(s.client)}<b>${clients[s.client]}</b></span><span>${s.active}</span>
        <span>${short(s.total)}</span><strong>${percent(s)}</strong></button>`).join("")}
    </div></div>`;
}

export function bindTrend() {
  const chart=document.querySelector(".monthly");
  const modes=[...chart.querySelectorAll(".chart-mode button")];
  const bars=[...chart.querySelectorAll(".columns button")];
  const canvas=chart.querySelector("canvas");
  const c=canvas.getContext("2d");
  const readout=chart.querySelector("output");
  let index=bars.findIndex(b=>b.getAttribute("aria-pressed")==="true");
  let mode=0;
  function plot(){
    const {width:w,height:h}=canvas.getBoundingClientRect();
    if(!w || !h)return;
    const dpr=Math.min(3,window.devicePixelRatio||1);
    canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
    c.scale(dpr,dpr);
    const values=bars.map(b=>Number(mode===1?b.dataset.days:b.dataset.total));
    const max=Math.max(...values,1);
    const step=w/12, x=i=>(i+.5)*step;
    const base=h-8, height=h-24;
    const y=(i,f)=>base-height*(values[i]/max)*f;
    const light=document.documentElement.dataset.appearance==="light";
    const stroke=light?"#00704f":"#ceff69";
    // A single monthly series; contours scale down towards its baseline.
    // Horizontal tangents keep the outline inside neighboring observations.
    for (let i=0;i<12;i++) {
      c.fillStyle=light ? (i===index?"#075c435e":"#2049371a") : (i===index?"#ccdace55":"#b9d8ca1c");
      c.fillRect(x(i),0,1,h);
    }
    c.fillStyle=light?"#20493738":"#b9d8ca32";
    c.fillRect(0,base,w,1);
    if(mode===2)return;
    const count=w>700?36:23;
    for(let layer=0;layer<=count;layer++){
      const f=layer/count;
      c.beginPath();
      for(let i=0;i<12;i++){
        if(bars[i].dataset.gap==="true")continue;
        if(!i || bars[i-1].dataset.gap==="true"){
          c.moveTo(x(i),y(i,f));
          continue;
        }
        const mid=step*i;
        c.bezierCurveTo(mid,y(i-1,f),mid,y(i,f),x(i),y(i,f));
      }
      c.strokeStyle=layer===count?stroke:light
        ? `hsl(${235-f*85},77%,${55-f*22}%)` : `hsl(${211-f*132},85%,${53+f*17}%)`;
      c.globalAlpha=.48+.52*f;
      c.lineWidth=layer===count?2.8:1.2;
      c.stroke();
    }
    function dot(i,r,fill) {
      c.beginPath();c.arc(x(i),y(i,1),r,0,Math.PI*2);c.fillStyle=fill;c.fill();
    }
    for(let i=0;i<12;i++) if(values[i])dot(i,3.2,stroke);
    if (bars[index].dataset.gap!=="true"){
      dot(index,8,stroke);dot(index,4,light?"#fff":"#101413");
    }
  }
  function select(i){
    bars[index].setAttribute("aria-pressed","false");
    index=i;
    bars[index].setAttribute("aria-pressed","true");
    readout.textContent=bars[index].getAttribute("aria-label");
    if(mode===2)chart.querySelectorAll("[data-amounts]").forEach(b=>{
      b.textContent=b.dataset.amounts.split("|")[index];
    });
    plot();
  }
  modes.forEach((button,i)=>button.onclick=()=>{
    mode=i;
    modes.forEach((b,j)=>b.setAttribute("aria-pressed",String(i===j)));
    chart.classList.toggle("stacked",mode===2);
    chart.classList.toggle("active-days",mode===1);
    const key=mode===1?"days":"total";
    const values=bars.map(b=>Number(b.dataset[key]));
    select(values.indexOf(Math.max(...values)));
  });
  bars.forEach((b,i)=>{
    for (const event of ["pointerenter","focus","click"])b.addEventListener(event,()=>select(i));
    b.onkeydown=e=>{
      if(e.key==="ArrowRight" || e.key==="ArrowLeft"){
        e.preventDefault();bars[(i+(e.key==="ArrowRight"?1:11))%12].focus();
      }
    };
  });
  plot();
  document.addEventListener("recap:appearance",plot);
  new ResizeObserver(plot).observe(canvas.parentElement);
  const tools=document.querySelectorAll("button.tool-row");
  const ring=document.querySelector(".share-ring");
  tools.forEach(button=>{
    button.onclick=()=>{
      tools.forEach(b=>b.setAttribute("aria-pressed",String(b===button)));
      ring.querySelector("strong").textContent=button.querySelector("strong").textContent;
      ring.querySelector("span").textContent=button.querySelector("b").textContent;
      ring.style.setProperty("--highlight",button.style.getPropertyValue("--tool"));
    };
  });
}
