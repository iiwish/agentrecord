import fs from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { summarize } from "../src/wrapped/annual.mjs";
import { glyph } from "../src/wrapped/glyphs.mjs";
import { instructions, platforms, detectPlatform } from "./instructions.mjs";
import { analyticsPrivacy, startAnalytics, validEvent } from "./analytics.mjs";
import { appearance, renderReport, posterInput, matrix, studio, brandIcon, galleryStyles } from "../src/wrapped/render.mjs";
import { names } from "../src/wrapped/identity.mjs";
import { brands, clientMarks, iconLicense } from "../src/wrapped/brands.mjs";
import { clientTracks, tokenPoster } from "../src/wrapped/token-posters.mjs";
import { record, story, poster, bindStudio, topPair } from "../src/wrapped/record.mjs";

const here=path.dirname(fileURLToPath(import.meta.url));
const out=path.resolve(here,"../site-dist");
const {version}=JSON.parse(fs.readFileSync(path.join(here,"../package.json")));
const year=2026;
const commands=Object.fromEntries(Object.keys(platforms).map(p=>[p,instructions(year,version,p)]));
const options=Object.entries(platforms).map(([id,label])=>`<option value="${id}">${label}</option>`).join("");
const read=f=>fs.readFileSync(path.join(here,f),"utf8");
const write=(f,s)=>fs.writeFileSync(path.join(out,f),s);

// Entirely synthetic fixture. The site builder never imports or discovers personal reports.
const dates=Array.from({length:310},(_,i)=>new Date(Date.UTC(year,0,12+i)).toISOString().slice(0,10));
const usage={},sessions=[];
for(const [i,date] of dates.entries()){
  if(i%7===4 && (i<156||i>206) || i%17===5 && i<140) continue;
  const n=1+Math.floor(2e7*(1+Math.sin(i*9.81))*(1+.9*Math.cos(i*.065)));
  usage[date]={codex:n,claude:i%3===0?Math.round(n*.49):0,opencode:i%8===0?430000:0,
    antigravity:i>200&&i%9===0?200000:0,deepseek:i>120&&i%11===0?700000:0,workbuddy:i>220&&i%13===0?850000:0};
  for(let j=0;j<1+i%6;j++)sessions.push({date,hour:(i*7+j*3)%16+7,client:"codex",model:"demo",child:j===3});
  for(const key of Object.keys(clientMarks))if(key!=="codex"&&usage[date][key])sessions.push({date,hour:10+i%10,client:key,child:false});
}
const projects=["Daylight","Tape Deck","Bookmarks","Studio","Drafts","Tracker","Console","Portfolio","Lab","Notes","Stack","Atlas"].map((name,i)=>{
  const rows=sessions.filter((_,j)=>j%12===i);
  return {name,sessions:rows.length,dates:[...new Set(rows.map(s=>s.date))]};
});
const demo=summarize({usage,sessions,projects,warnings:[]},[],{year,asOf:dates.at(-1),timezone:"UTC"});
const report=renderReport(demo,"zh-CN","虚构数据示例").replace('class="brand" href="#s1"','class="brand" href="../" aria-label="AI Recap 官网"');
// Wrangler uploads the entire directory. Reject extra files, including private reports.
const publicFiles=new Set(["index.html","demo/index.html","app.css","app.js","_headers"]);
function checkDirectory(rel="") {
  const dir=path.join(out,rel);
  if (!fs.existsSync(dir)) return;
  if (!fs.lstatSync(dir).isDirectory()) throw Error("Expected an ordinary site directory");
  for(const entry of fs.readdirSync(dir,{withFileTypes:true})) {
    const name=rel+entry.name;
    if(name==="demo" && entry.isDirectory()) checkDirectory("demo/");
    else if(!entry.isFile() || !publicFiles.has(name)) throw Error("Unexpected site asset: "+name);
  }
}
checkDirectory();
const marks=Object.keys(brands).map(key=>`<label><input type="checkbox" value="${key}">${brandIcon(key)}${brands[key].label}</label>`).join("");
const lineup=Object.keys(clientMarks)
  .map(key=>`<span>${brandIcon(key)}${clientMarks[key].label}</span>`).join("");
const guard=`const recapPrivacy=(${analyticsPrivacy})();`;
const guardHash=createHash("sha256").update(guard).digest("base64");
const home=read("index.html").replace("<!--privacy-->",()=>`<script>${guard}</script>`)
  .replace("<!--studio-->",studio(true)).replace("<!--stamps-->",marks)
  .replace("<!--clients-->",lineup).replace("<!--platforms-->",options)
  .replaceAll("{{version}}",version).replace("{{sync}}",commands.linux.sync)
  .replace(/\{\{icon:([\w-]+)\}\}/g,(_,name)=>glyph(name));
if(home.includes("{{") || home.includes(">undefined<") || !home.includes(commands.linux.sync)) throw Error("Incomplete site template");
fs.mkdirSync(path.join(out,"demo"),{recursive:true});
write("demo/index.html",report);
write("index.html",home);
write("app.css",read("app.css")+"\n"+galleryStyles);
write("app.js",`"use strict";
${iconLicense}
const icons=${JSON.stringify({...brands,...clientMarks})};
const providers=${JSON.stringify(Object.keys(brands))};
const example=${JSON.stringify({...posterInput(demo,"zh-CN"),services:7,brandIds:Object.keys(brands).slice(0,7)})};
const names=${JSON.stringify(names)};
const values=${JSON.stringify(demo.days.map(d=>d.tokens))};
const matrix=${JSON.stringify(matrix)};
const instructions=${JSON.stringify(commands)};
${detectPlatform}
${validEvent}
${startAnalytics}
(${appearance})();
${topPair}
${clientTracks}
${tokenPoster}
${record}
${story}
${poster}
${bindStudio}
${read("app.js")}`);
write("_headers",`/*
  X-Content-Type-Options: nosniff
  Permissions-Policy: camera=(), microphone=(), geolocation=()
/
  Referrer-Policy: strict-origin
  Content-Security-Policy: default-src 'none'; img-src 'self' data:; script-src 'self' 'sha256-${guardHash}' https://static.cloudflareinsights.com/beacon.min.js/ https://static.cloudflareinsights.com/beacon.min.js; style-src 'self'; connect-src https://recap.ouvo.ai/_events https://recap.ouvo.ai/cdn-cgi/rum https://recap.ouvo.ai/cdn-cgi/rum/; frame-ancestors 'none'; form-action 'none'; base-uri 'none'
/demo/*
  Referrer-Policy: no-referrer
  Cache-Control: public, max-age=0, must-revalidate, no-transform
  Content-Security-Policy: default-src 'none'; img-src data:; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'
  X-Robots-Tag: noindex
`);
console.log("Built synthetic recap site",version);
