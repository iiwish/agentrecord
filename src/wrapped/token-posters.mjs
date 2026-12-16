// Also embedded in the offline studio. Never use client-provided text as a
// label, or show percentages if these clients do not explain the total.
export function clientTracks(sources,total,compact) {
  const keys=["codex","claude","opencode","antigravity","deepseek","workbuddy"];
  const used=sources.filter(s=>s.total>0);
  if (!Number.isSafeInteger(total) || total<=0 || used.some(s=>!keys.includes(s.client)||!Number.isSafeInteger(s.total)) ||
      new Set(used.map(s=>s.client)).size!==used.length || used.reduce((sum,s)=>sum+s.total,0)!==total) return [];
  return used.sort((a,b)=>b.total-a.total).map(s=>{
    const share=s.total/total;
    const percent=share<.001?"<0.1%":share>.999 && share<1?">99.9%":(share*100).toFixed(1)+"%";
    return {id:s.client,amount:compact(s.total),share:Math.round(share*100000),percent};
  });
}

// Input is validated by billingRows. Keep API and plan readings separate,
// and only expose the time span of a continuous observation.
export function meterTracks(rows,compact,zh) {
  const groups=new Map();
  for(const r of rows) {
    if (r.unit!=="tokens") continue;
    const key=r.provider+":"+r.kind;
    if(!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(r);
  }
  const totals=[];
  for(const group of groups.values()) {
    group.sort((a,b)=>a.start.localeCompare(b.start));
    const start=group[0], end=group.at(-1);
    const value=group.reduce((sum,r)=>sum+r.value,0);
    if (!value) continue;
    if (!Number.isSafeInteger(value)) throw Error("Provider token total out of range");
    const gaps=group.some((r,i)=>i && Date.parse(r.start)-Date.parse(group[i-1].end)!==86400000);
    const period=gaps ? group.length+(zh?" 个区间":" periods")
      : group.length===1 && start.rollingDays ? (zh?`近 ${start.rollingDays} 天`:`Last ${start.rollingDays} days`)
      : [start.start,end.end].map(date=>date.slice(5).replace("-",".")).join(" - ");
    const kind=start.kind==="api"?"API":start.kind==="subscription"?(zh?"订阅":"Plan"):(zh?"平台":"Platform");
    totals.push({id:start.provider,value,period,kind,approx:group.some(r=>r.approximate),end:end.end});
  }
  totals.sort((a,b)=>b.value-a.value);
  return totals.map(({id,value,period,kind,approx,end})=>({
    id,period,kind,amount:(approx?"≈ ":"")+compact(value),end
  }));
}

// Drawn at export resolution. All marks are bundled path data, no image
// loads, font downloads or asynchronous updates before PNG capture.
export function tokenPoster(c,meta,cover,icons) {
  const {zh,year,asOf,light}=meta;
  const {kind,total,active,brands,rows}=cover;
  const mix=kind==="mix" || kind==="annual", tracks=kind==="tracks";
  const paper="#fafbf8", black="#101413", orange="#fc5129", lime=light?"#006948":"#c7fa65";
  const fg=light?black:paper, bg=light?paper:black, muted=light?"#515e59":"#b0bcb6";
  const accent=mix?lime:tracks?orange:"#204adb";
  const t=(a,b)=>zh?a:b;
  function rect(x,y,w,h,color) {
    c.fillStyle=color;c.fillRect(x,y,w,h);
  }
  function text(value,x,y,size,width,color=fg,weight=700,align="left",mono=false) {
    const family=mono?"'SFMono-Regular',Menlo,monospace":"Arial,'PingFang SC','Microsoft YaHei',sans-serif";
    c.font=weight+" "+size+"px "+family;
    const scale=Math.min(1,width/Math.max(1,c.measureText(value).width));
    c.font=weight+" "+Math.floor(scale*size)+"px "+family;
    c.textAlign=align;c.fillStyle=color;c.fillText(value,x,y,width);
  }
  function mark(key,x,y,size,color) {
    c.save();c.translate(x-size/2,y-size/2);c.scale(size/24,size/24);
    c.fillStyle=color;
    for(const [path,alpha=1] of icons[key].paths) {
      c.globalAlpha=alpha;c.fill(new Path2D(path),"evenodd");
    }
    c.restore();
  }
  function circle(x,y,r,fill) {
    c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fillStyle=fill;c.fill();
  }
  function album(row,x,y,r) {
    c.save();c.translate(x,y);
    c.shadowColor="#110b0890";c.shadowBlur=16;c.shadowOffsetX=-9;c.shadowOffsetY=4;
    circle(0,0,r,"#111317");c.shadowColor="transparent";
    const sheen=c.createConicGradient(0,0,0);
    for(const [offset,color] of [[0,"#111317"],[.12,"#383a3d"],[.19,"#17181b"],[.34,"#111216"],
      [.45,"#47494b"],[.5,"#17191d"],[.62,"#343637"],[.7,"#0b0b0d"],[.89,"#191b21"],[.94,"#58595c"],[1,"#111317"]])
      sheen.addColorStop(offset,color);
    circle(0,0,r-4,sheen);
    for(let i=r*.42;i<r-5;i+=3.3){
      c.beginPath();c.arc(0,0,i,0,Math.PI*2);c.strokeStyle="#ffffff35";c.lineWidth=.9;c.stroke();
    }
    circle(0,0,r*.426,"#111317");circle(0,0,r*.402,icons[row.id].color);
    mark(row.id,0,0,r*.46,"#fff");
    c.restore();
  }
  function wave() {
    const values=meta.months;
    const max=Math.max(1,...values);
    const x=i=>66+i*948/11;
    const base=686, height=258;
    // Horizontal tangents stay bounded by the samples, with no invented peaks.
    const path=depth=>{
      const y=i=>base+depth*12-values[i]/max*height*(1-depth*.94);
      c.beginPath();c.moveTo(0,y(0));c.lineTo(x(0),y(0));
      for(let i=1;i<12;i++){
        const mid=(x(i-1)+x(i))*.5;
        c.bezierCurveTo(mid,y(i-1),mid,y(i),x(i),y(i));
      }
      c.lineTo(1080,y(11));
    };
    for(let i=0;i<12;i++)rect(x(i),417,1,base-417,light?"#102c2028":"#ffffff22");
    for(let i=32;i>=0;i--) {
      const d=i/32;
      path(d);
      c.strokeStyle=i===0?lime:light
        ? `hsl(${150+85*d},77%,${33+22*d}%)` : `hsl(${81+120*d},82%,${63-24*d}%)`;
      c.lineWidth=i===0?5:1.9;c.stroke();
    }
    const month=values.indexOf(max);
    if (month>=0 && Math.max(...values.slice(0,5))<max*.5 && values.lastIndexOf(max)===month) {
      text(t(`${month+1} 月占全年用量`,`MONTH ${month+1} SHARE`),60,466,29,325,muted);
      text((max/10).toFixed(1)+"%",57,549,78,316,lime);
    }
    for(let i=0;i<12;i++) {
      const y=base-values[i]/max*height;
      if(values[i])circle(x(i),y,values[i]===max?9:5,lime);
      text(String(i+1).padStart(2,"0"),x(i),740,24,65,values[i]===max?lime:muted,600,"center",true);
    }
  }
  c.save();
  rect(0,0,1080,1440,bg);
  [18,33,47,31,19].forEach((h,i)=>rect(60+i*10,70-h/2,7,h,accent));
  text("AI Recap",122,84,41,216);
  text(year+"   /   "+(kind==="annual"?"YEAR IN REVIEW":mix?"TOKEN MIX":tracks?"TOP TRACKS":"API & PLANS"),1020,81,28,558,fg,700,"right",true);
  rect(60,118,960,2,fg);
  if(mix || tracks) {
    text(t(`${cover.count} 款工具的年度用量`,`Recorded usage · ${cover.count} tool${cover.count===1?"":"s"}`),60,189,34,495,fg);
    text(t(`活跃 ${active} 天`,`${active} active days`),1020,189,32,452,fg,600,"right");
    text(total,51,351,164,762,mix?lime:fg,800);
    text("TOKEN",1020,347,48,186,fg,800,"right");
  }
  if(mix) {
    wave();
    text(brands?t(`我的 ${brands.length} 款 AI 服务`,`My ${brands.length} AI services`):t("年度 AI 人格","My AI work type"),60,837,44,710);
    text(brands?"LINEUP":"HIGHLIGHTS",1020,833,25,220,muted,600,"right",true);
    rect(60,866,960,1,"#565b5d");
    if(!brands) {
      text(cover.name,56,997,96,960,lime,800);
      [[cover.streak,t("最长连续 / 天","Streak / days")],[cover.peak,t("单日最高 / Token","Peak / tokens")],
        [cover.badges,t("解锁成就","Achievements")]].forEach(([v,label],i)=>{
        const x=60+i*332;
        text(v,x,1110,54,292);
        text(label,x,1160,29,292,muted,500);
      });
    }
    const cols=brands && (brands.length<7?brands.length:Math.ceil(brands.length/2));
    brands?.forEach((id,i)=>{
      const line=Math.floor(i/cols), n=Math.min(cols,brands.length-line*cols);
      const step=Math.min(960/cols,212);
      const x=540+(i%cols-(n-1)/2)*step;
      const y=brands.length>6?949+143*line:1016;
      mark(id,x,y,brands.length>6?68:86,fg);
      text(icons[id].label,x,y+(brands.length>6?66:79),25,step-10,fg,600,"center");
    });
  } else if(tracks) {
    rect(0,407,1080,346,light?orange:"#ae391e");
    const step=rows.length===6?184:Math.min(232,814/Math.max(1,rows.length-1));
    const radius=rows.length===6?138:157;
    rows.forEach((row,i)=>album(row,540+(i-(rows.length-1)/2)*step,580,radius));
    let left=60;
    rows.forEach((row,i)=>{
      const w=i===rows.length-1?1020-left:960*row.share/100000;
      rect(left,802,w,30,icons[row.id].color);left+=w;
    });
    const slot=322/Math.max(2,rows.length);
    rows.forEach((row,i)=>{
      const y=887+i*slot+(5-rows.length)*9;
      rect(60,y-25,20,20,icons[row.id].color);
      text(icons[row.id].label,104,y,36,433);
      text(row.amount,802,y,36,248,fg,700,"right");
      text(row.percent,1020,y,34,186,muted,600,"right");
    });
  } else {
    const count=Math.min(2,rows.length);
    const rest=rows.slice(count);
    const h=rest.length?Math.min(628,934-rest.length*91):826;
    text(t("各平台 Token 用量","Tokens by provider"),58,210,64,707,fg,800);
    if(cover.truncated) text(t("用量前 8 项","Top 8 readings"),1020,207,27,247,muted,600,"right");
    // Different windows cannot support a common denominator. Headline the
    // two largest readings at equal size rather than drawing a pie chart.
    rows.slice(0,count).forEach((row,i)=>{
      const width=1080/count, x=(i+.5)*width;
      const item=icons[row.id], color=i && light?black:paper;
      rect(i*width,254,width,h,i?(light?"#b7e5ff":"#185770"):accent);
      mark(row.id,x,254+h*.245,h*.31,color);
      text(item.label,x,254+h*.54,Math.min(58,h*.11),width-80,color,700,"center");
      text(row.amount,x,254+h*.80,Math.min(122,h*.22),width-68,color,800,"center");
      text(row.kind+" · "+row.period,x,254+h*.927,Math.min(36,h*.076),width-80,color,500,"center");
    });
    const step=Math.min(135,(1125-254-h)/Math.max(1,rest.length));
    rest.forEach((row,i)=>{
      const y=254+h+step*(i+.55);
      const item=icons[row.id];
      if(i)rect(60,y-step/2,960,1,light?"#b6b9b5":"#506058");
      mark(row.id,91,y,57,light?item.color:fg);
      text(item.label,149,y+12,36,278);
      text(row.kind+" · "+row.period,443,y+9,26,306,muted,500);
      text(row.amount,1020,y+13,39,256,fg,700,"right");
    });
    text(t("各平台按标注的周期统计，用量不相加。","Each reading covers the period shown. Totals are not additive."),60,1175,27,960,muted,500);
  }
  rect(60,1205,960,2,fg);
  text("recap.ouvo.ai",60,1300,46,661,fg,700,"left",true);
  text((mix||tracks?t("工具记录截至 ","Tool data through "):t("平台记录截至 ","Provider data through "))+
    (cover.through||asOf),60,1361,28,660,muted,500);
  c.restore();
}
