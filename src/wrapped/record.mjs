import { tokenPoster } from "./token-posters.mjs";

// Shared by the private daily chart and the anonymous, month-level poster.
export function record(ctx, x, y, size, values, label, subtitle, palette={}) {
  const black = "#171819", red = palette.high || "#fa4824", paper = "#f7f6f0";
  const circle = (radius, color, width) => {
    ctx.beginPath(); ctx.arc(0, 0, radius, 0, Math.PI * 2);
    if (width) { ctx.lineWidth = width; ctx.strokeStyle = color; ctx.stroke(); }
    else { ctx.fillStyle = color; ctx.fill(); }
  };
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 720, size / 720);
  const max = Math.max(1, ...values);
  const daily = values.length > 12;
  for (const rad of [211, 248, 285, 322]) circle(rad, palette.grid || "#c7c6be", 0.8);
  const count = daily ? values.length : 360;
  const tau = Math.PI * 2;
  for (let i = 0; i < count; i++) {
    const value = daily ? values[i] : values[Math.floor(i / 30)];
    const amplitude = Math.sqrt((value || 0) / max);
    const wave = daily ? 1 : 0.48 + 0.52 * Math.abs(Math.cos(i * .51) * Math.sin(i * .059));
    const height = value ? 34 + 122 * amplitude * wave : 13;
    ctx.save();
    ctx.rotate(tau * i / count);
    ctx.fillStyle = !value ? (palette.grid || "#bbbcb6") : amplitude > .81 ? red :
      amplitude > .53 ? (palette.mid || "#234dd9") : (palette.low || black);
    ctx.fillRect(-1.15, -166 - height, 2.3, height + 1);
    if (daily && value === max) {
      ctx.translate(0, -332); circle(5, red);
    }
    ctx.restore();
  }
  circle(168, black);
  for (let r = 106; r < 165; r += 3.2) circle(r, r % 4 < 1 ? "#65645e" : "#373838", .85);
  circle(99, palette.center || red);
  circle(92, black, .9);
  circle(7, paper);
  ctx.textAlign = "center";
  ctx.fillStyle = black;
  ctx.font = "bold 52px Arial, sans-serif";
  ctx.fillText(label, 0, -17, 147);
  ctx.font = "bold 15px 'PingFang SC', Arial, sans-serif";
  ctx.fillText(subtitle, 0, 39, 140);
  ctx.font = "bold 13px monospace";
  ctx.fillText((label==="B"?"B":"A")+"  /  33 RPM", 0, 61);
  ctx.fillStyle = palette.low || black;
  for (let m = 0; m < 12; m++) {
    const angle = Math.PI * m / 6;
    ctx.font = "bold 17px monospace";
    ctx.fillText(String(m + 1).padStart(2, "0"), Math.sin(angle) * 346, -Math.cos(angle) * 346 + 6);
  }
  ctx.restore();
}

// Derive both records from fixed client fields. Neither IDs nor daily values
// cross the poster boundary.
export function topPair(days) {
  const keys=["codex","claude","opencode","antigravity","deepseek","workbuddy"];
  let best=null;
  for (let a=0;a<keys.length;a++) {
    for (let b=a+1;b<keys.length;b++) {
      const count=days.filter(day=>day[keys[a]]>0 && day[keys[b]]>0).length;
      if (count && (!best || count>best.count)) best={a,b,count};
    }
  }
  if (!best) return null;
  const byMonth=key=>{
    const months=Array(12).fill(0);
    for (const day of days) {
      const value=day[key];
      if(Number.isSafeInteger(value) && value>0) months[Number(day.date.slice(5,7))-1]+=value;
    }
    const total=months.reduce((a,b)=>a+b,0);
    return months.map(n=>Math.round(1000*n/Math.max(1,total)));
  };
  return {...best,left:byMonth(keys[best.a]),right:byMonth(keys[best.b])};
}

export function story(info, theme) {
  const {zh, toolCount:n, active, projects, mixed, total, streak, peak, name, relay, quartet} = info;
  const line = (a,b) => zh?a:b;
  const facts = [
    [active, line("活跃天数","Active days")], [streak,line("最长连续活跃 / 天","Longest streak")],
    [info.badges,line("解锁成就","Achievements")]
  ];
  if(theme==="annual") return {
    title:total+(zh?" Token":" tokens"),
    subtitle:line(`${active} 个活跃日，最长连续 ${streak} 天。今年的 AI 人格：${name}。`,
      `${active} active days, a ${streak}-day streak. My AI work type: ${name}.`),
    cover:{kind:theme,total,active,count:n,name,peak,streak,badges:info.badges}
  };
  if(theme==="mix") return {
    title:total+(zh?" Token":" tokens"),
    subtitle:line(`${active} 个活跃日，${n} 款工具留下了这条用量曲线。我的年度阵容：${info.brandIds.length} 款 AI 服务。`,
      `${active} active days across ${n} tool${n===1?"":"s"}. My AI lineup: ${info.brandIds.length} services.`),
    cover:{kind:theme,total,active,count:n,brands:info.brandIds}
  };
  if(theme==="tracks") return {
    title:total+(zh?" Token":" tokens"),
    subtitle:line(`${n} 款工具，${active} 个活跃日。你的主力是哪款？`,`${n} tool${n===1?"":"s"} across ${active} active days. What's your top pick?`),
    cover:{kind:theme,total,active,count:n,rows:info.tracks}
  };
  if(theme==="meters") return {
    title:line("各平台 Token 用量","Tokens by provider"),
    subtitle:line("来自各平台的用量记录，统计周期不同，不作加总。","Provider readings cover different periods and are not additive."),
    cover:{kind:theme,rows:info.meters.slice(0,8),truncated:info.meters.length>8,
      through:info.meters.slice(0,8).map(r=>r.end).sort().at(-1)}
  };
  if ((theme === "passport" || theme === "anonymous") && info.services) return {
    title:line(`${info.services} 枚 AI 印章`,`${info.services} AI stamps`),
    subtitle:line("每枚印章，代表今年用过或订阅过的一款 AI 服务。","One stamp for each AI service I used or subscribed to."),
    facts:[facts[0],[n,line("本地 AI 工具","Local AI tools")],facts[2]],
    accent:"#234dd9",label:"06  /  AI PASSPORT",stamps:info.services,
    brandIds:theme==="passport" ? info.brandIds : undefined
  };
  if (theme === "duo" && info.pair) {
    const tools=["Codex","Claude Code","opencode","Antigravity","DeepSeek Harness","WorkBuddy"];
    const {a,b,count}=info.pair;
    const duo=tools[a]+" × "+tools[b];
    return {
      title:line(`同框 ${count} 天`,`${count} days together`),
      subtitle:line(`${duo}，我最常在同一天用的组合。`,`${duo}. My most frequent pairing.`),
      facts:[facts[0],[mixed,line("多工具日","Multi-tool days")],[info.trio,line("至少三种工具 / 天","Days with 3+ tools")]],
      accent:"#c83418",label:"07  /  TOP DUO",sides:[info.pair.left,info.pair.right]
    };
  }
  if (theme === "tokens") return {
    title: total + (zh ? " Token" : " tokens"),
    subtitle: line(`这是我在 ${active} 个活跃日里留下的用量记录。`,`Recorded across ${active} active days.`),
    facts, accent:"#fa4824", label:"01  /  TOKENS"
  };
  if (theme === "streak") return {
    title: line(`连续 ${streak} 天`,`${streak} days straight`),
    subtitle: line("这段时间，每一天都有我和 AI 的工作记录。","An unbroken run of days with AI activity."),
    facts:[facts[0],[mixed,line("多工具日","Multi-tool days")],facts[2]], accent:"#13855e",label:"02  /  STREAK"
  };
  if (theme === "peak") return {
    title: line(`一天 ${peak} Token`,`${peak} tokens in a day`),
    subtitle: line(`最高峰那天的用量，是活跃日中位数的 ${info.ratio} 倍。`,`My busiest day was ${info.ratio} times the median active day.`),
    facts,accent:"#234dd9",label:"03  /  PEAK"
  };
  if (theme === "tools") return {
    title: line(`${n} 个 AI 搭档`,`${n} AI tools`),
    subtitle: n===1 ? line(`一个搭档，留下了 ${active} 天的记录。`,`One tool across ${active} days.`)
      : line(`有 ${mixed} 天，我用的不只一种 AI。`+(quartet?`其中 ${quartet} 天用到至少四种。`:""),`I used multiple AI tools on ${mixed} days.`),
    facts:[facts[0],[mixed,line("多工具日","Multi-tool days")],[info.trio,line("至少三种工具 / 天","Days with 3+ tools")]],
    accent:"#234dd9",label:"04  /  TOOLS"
  };
  return {
    title:name,
    subtitle:info.code==="WRMS" ? line(`一个人，${projects} 个项目，${n} 个 AI 搭档。`,`One person. ${projects} projects. ${n} AI tools.`)
      : line(`${active} 个活跃日，${mixed} 天用到不止一种 AI。`,`${active} active days. ${mixed} with more than one tool.`),
    facts:[facts[0],facts[1],[relay,line("出现子任务 / 天","Days with subtasks")]],accent:"#fa4824",label:"05  /  MY AI TYPE"
  };
}

export function poster(canvas, info, draw, theme, qr, describe, icons) {
  const ctx = canvas.getContext("2d");
  const ink = "#171819";
  const {title,subtitle,facts,accent,label,stamps,sides,brandIds,cover} = describe(info,theme);
  const scale=Math.floor((cover?190:224)/(qr.length+8));
  const size=scale*(qr.length+8), left=1020-size, top=cover?1228:1173;
  function code(){
    ctx.fillStyle="white";ctx.fillRect(left,top,size,size);
    ctx.fillStyle="#000";
    qr.forEach((row,y)=>{for(let x=0;x<row.length;x++)if(row[x]==="1")ctx.fillRect(left+(x+4)*scale,top+(y+4)*scale,scale,scale);});
  }
  if (cover) {
    tokenPoster(ctx,info,cover,icons);
    code();
    return;
  }
  ctx.fillStyle = theme==="streak" ? "#e0f6e8" : theme==="tools" ? "#eef1ff" :
    stamps ? "#f1f5ea" : theme==="duo" ? "#fff3eb" : "#f7f6f0";
  ctx.fillRect(0,0,1080,1440);
  function line(y) { ctx.fillStyle=ink;ctx.fillRect(60,y,960,2); }
  function text(value,x,y,size,width,color=ink,mono=false,align="left") {
    ctx.fillStyle=color;
    const font = s=>"bold "+s+"px "+(mono?"monospace":"Arial, 'PingFang SC', 'Microsoft YaHei', sans-serif");
    ctx.font=font(size);
    const measure=ctx.measureText(String(value)).width;
    if (measure>width) ctx.font=font(Math.floor(size*width/measure));
    ctx.textAlign=align;
    ctx.fillText(String(value),x,y,width);
  }
  [19,34,47,28,17].forEach((h,i)=>{ctx.fillStyle=accent;ctx.fillRect(60+i*10,70-h/2,7,h);});
  text("AI Recap",122,85,44,260);
  text("by OUVO",336,82,23,140);
  text(label,1020,80,27,480,ink,true,"right");
  line(115);
  text(title,54,256,128,965,accent);
  text(subtitle,60,333,38,960);
  if (stamps) {
    const cols=Math.min(stamps,stamps<=6?3:4), rows=Math.ceil(stamps/cols);
    const step=Math.min(234,560/rows);
    for (let i=0;i<stamps;i++) {
      const row=Math.floor(i/cols), rowSize=Math.min(cols,stamps-row*cols);
      ctx.save();
      ctx.translate(540+(i%cols-(rowSize-1)/2)*step*1.13,651+(row-(rows-1)/2)*step);
      ctx.rotate([-.14,.06,-.07,.13,.04][i%5]);
      ctx.scale(step/196,step/196);
      const mark=brandIds && icons[brandIds[i]];
      const color=mark?.color ?? ["#234dd9","#ab381e","#087654","#22272c"][i%4];
      ctx.fillStyle=ctx.strokeStyle=color;
      ctx.beginPath();
      const points=[72,8,6,48,4][i%5];
      for(let j=0;j<points;j++){
        const angle=j*Math.PI*2/points+(points<=8 ? Math.PI/points : 0);
        const radius=points===4 ? 109 : points===48 && j%2 ? 80 : 88;
        ctx.lineTo(radius*Math.cos(angle),radius*Math.sin(angle));
      }
      ctx.closePath();ctx.lineWidth=4;ctx.stroke();
      ctx.setLineDash([3,4]);ctx.lineWidth=2;
      ctx.beginPath();ctx.arc(0,0,68,0,Math.PI*2);ctx.stroke();
      ctx.setLineDash([]);
      if (mark) {
        ctx.save();
        ctx.translate(-34,-42);ctx.scale(68/24,68/24);
        for (const [path,opacity=1] of mark.paths) {
          ctx.globalAlpha=opacity;
          ctx.fill(new Path2D(path),"evenodd");
        }
        ctx.restore();
        text(mark.label,0,46,18,93,color,false,"center");
      } else {
        text("AI  /  "+info.year,0,-35,14,88,color,true,"center");
        text(String(i+1).padStart(2,"0"),0,23,68,98,color,false,"center");
        for(let j=0;j<9;j++) {
          const h=5+Math.abs(Math.sin((j+1)*(i+1)))*10;
          ctx.fillRect(j*7-30,42-h/2,4,h);
        }
      }
      ctx.restore();
    }
  } else if(sides) {
    draw(ctx,287,603,445,sides[0],"A","SIDE ONE");
    draw(ctx,793,699,445,sides[1],"B","SIDE TWO");
    text("×",540,667,62,58,accent,false,"center");
  } else draw(ctx,540,651,595,info.months,String(info.year),"AI RECAP");
  line(966);
  facts.forEach(([value,name],i)=>{
    const x=60+i*326;
    text(name,x,1026,28,301);
    text(value,x-3,1112,78,287,i?ink:accent);
  });
  line(1150);
  text(info.zh?"扫码生成你的 AI 年报":"Scan to make your AI Recap",60,1245,43,695);
  text("recap.ouvo.ai",60,1306,36,680,ink,true);
  text((info.zh?"本机记录截至 ":"Local data through ")+info.asOf+"   /   AgentRecord",60,1375,24,716);
  code();
}

export function bindStudio(info,qr,theme,draw,paint,describe,icons,onDownload) {
  const root=document.getElementById("studio");
  const dialog=root.querySelector("dialog");
  const toggle=root.querySelector("[data-brands]");
  const note=dialog.querySelector("textarea");
  const full=dialog.querySelector("canvas");
  const t=(cn,en)=>info.zh?cn:en;
  // The public studio can switch reports without navigating away.
  if (dialog.open) dialog.close();
  full.getContext("2d").clearRect(0,0,full.width,full.height);
  note.value="";
  dialog.querySelector("h3").textContent="";
  const enabled={annual:true,tracks:!!info.tracks?.length,meters:!!info.meters?.length};
  const cards=[...root.querySelectorAll("[data-card]")].filter(card=>{
    card.hidden=!enabled[card.dataset.card];
    if(card.hidden){
      const surface=card.querySelector("canvas");
      surface.getContext("2d").clearRect(0,0,surface.width,surface.height);
      card.querySelectorAll("button").forEach(button=>button.onclick=null);
    }
    return !card.hidden;
  });
  let index=0;
  const current=card=>card.dataset.card==="annual" && toggle.checked?"mix":card.dataset.card;
  const canvas=card=>card.querySelector("canvas");
  const render=card=>paint(canvas(card),{...info,light:document.documentElement.dataset.appearance==="light"},
    draw,current(card),qr,describe,icons);
  const caption=card=>{
    const item=describe(info,current(card));
    return info.year+" · "+item.title+"\n"+item.subtitle+"\nhttps://recap.ouvo.ai/";
  };
  const open=i=>{
    index=(i+cards.length)%cards.length;
    const card=cards[index];
    dialog.querySelector("h3").textContent=card.querySelector("h3").textContent;
    dialog.querySelector("span").textContent=(index+1)+" / "+cards.length;
    note.value=caption(card);
    full.getContext("2d").drawImage(canvas(card),0,0);
    if (!dialog.open) dialog.showModal();
  };
  function flash(message){
    const out=(dialog.open?dialog:root).querySelector("output");
    clearTimeout(out.timer);
    out.textContent=message;
    out.timer=setTimeout(()=>{out.textContent="";},2100);
  }
  const actions=(container,getCard)=>{
    container.querySelector("[data-save]").onclick=()=>{
      const card=getCard(), link=document.createElement("a");
      link.download="AI-Recap-"+info.year+"-"+current(card)+".png";
      link.href=canvas(card).toDataURL("image/png");
      link.click();
      onDownload?.(card.dataset.card);
    };
    container.querySelector("[data-copy]").onclick=async()=>{
      const card=getCard();
      try {
        await navigator.clipboard.writeText(caption(card));
        flash(t("已复制文案","Caption copied"));
      } catch {
        open(cards.indexOf(card));
        note.focus(); note.select();
        flash(t("已选中文案","Caption selected"));
      }
    };
  };
  toggle.parentElement.hidden=!info.brandIds?.length;
  toggle.checked=!!info.brandIds?.length && ["mix","passport"].includes(theme);
  toggle.onchange=()=>render(cards[0]);
  cards.forEach((card,i)=>{
    render(card);
    card.querySelector(".proof").onclick=()=>open(i);
    actions(card,()=>card);
  });
  if (document.querySelector("[data-palette]")) {
    // A new import must release the previous report's redraw callback.
    if(root.redraw) document.removeEventListener("recap:appearance",root.redraw);
    root.redraw=()=>{
      cards.forEach(render);
      if(dialog.open)open(index);
    };
    document.addEventListener("recap:appearance",root.redraw);
  }
  actions(dialog,()=>cards[index]);
  for (const [key,dir] of [["prev",-1],["next",1]]) {
    const button=dialog.querySelector("[data-"+key+"]");
    button.disabled=cards.length===1;
    button.onclick=()=>open(index+dir);
  }
  dialog.querySelector("[data-close]").onclick=()=>dialog.close();
  dialog.onkeydown=e=>{
    if(e.target===note)return;
    if(e.key==="ArrowLeft") open(index-1);
    if(e.key==="ArrowRight") open(index+1);
  };
  dialog.onclick=e=>{
    if(e.target!==dialog)return;
    const b=dialog.getBoundingClientRect();
    if(e.clientX<b.left || e.clientX>b.right || e.clientY<b.top || e.clientY>b.bottom)dialog.close();
  };
}
