import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import zlib from "node:zlib";
import { execFileSync } from "node:child_process";
import { collectLocal } from "../src/wrapped/sources.mjs";
import { openLedger } from "../src/wrapped/ledger.mjs";
import { summarize } from "../src/wrapped/annual.mjs";
import { posterInput, renderReport, renderShare } from "../src/wrapped/render.mjs";
import { billingProfile, billingRows, loadBilling } from "../src/wrapped/billing.mjs";
import { topPair } from "../src/wrapped/record.mjs";
import { clientTracks, meterTracks } from "../src/wrapped/token-posters.mjs";

test("billing comparison separates units, strips foreign fields, rejects duplicates and invalid percentages",t=>{
  const {dir}=setup(t);
  const file=path.join(dir,"billing.json");
  const item={provider:"Kimi",kind:"subscription",unit:"percent",start:"2026-01-01",end:"2026-01-31",value:30,account:"do-not-keep"};
  const read=rows=>{fs.writeFileSync(file,JSON.stringify(rows));return loadBilling(file,2026,"2026-12-15");};
  assert.equal(read([item])[0].account,undefined);
  assert.throws(()=>read([item,item]));
  assert.throws(()=>read([{...item,value:110}]));
  const r=summarize({sessions:[],projects:[],usage:{},warnings:[]},[{start_date:"2026-01-01",tokens:9}],opts);
  assert.equal(renderShare(r,"zh-CN"),renderShare({...r,billing:read([item])},"zh-CN"));
});

test("private statement separates payment channels, currencies, top-ups and rounded activity",t=>{
  const {dir,root,cli}=setup(t);
  const file=path.join(dir,"billing.json");
  const order={provider:"OpenAI",kind:"subscription",unit:"USD",start:"2026-01-01",end:"2026-01-01",
    value:9.95,metric:"paid",source:"google-play",status:"paid",orderId:"secret-receipt"};
  const activity={provider:"OpenRouter",kind:"platform",start:"2026-01-01",end:"2026-01-02",unit:"USD"};
  const rows=[order,{...order,provider:"Claude",value:7.15},{...order,provider:"Google AI",value:2.99},
    {...order,status:"refunded",value:901},{...order,status:"cancelled",value:902},{...order,value:0},
    {provider:"Kimi",kind:"subscription",unit:"CNY",start:order.start,end:order.end,value:89},
    {...activity,metric:"cost",value:8.0318},{...activity,metric:"topup",value:15},
    {...activity,unit:"tokens",value:2600000,approximate:true},{...activity,unit:"requests",value:125}];
  fs.writeFileSync(file,JSON.stringify(rows));
  fs.writeFileSync(path.join(root,"rollout-test.jsonl"),jsonl([meta,count(781)]));
  const original=cli("wrapped");
  const read=name=>fs.readFileSync(path.join(dir,name),"utf8");
  const share=read("share.html"), base=JSON.parse(read("wrapped.json"));
  assert.doesNotMatch(read("wrapped.html"),/id="billing"/);
  assert.deepEqual(cli("wrapped","--billing",file),original);
  const portable=JSON.parse(read("wrapped.json"));
  assert.equal(portable.serviceCount,5);
  assert.equal(portable.billing,undefined);
  assert.deepEqual(portable.serviceBrands,["OpenAI","Claude","Google AI","Kimi","OpenRouter"]);
  assert.doesNotMatch(read("wrapped.json"),/secret-receipt|8\.0318|google-play|USD/);
  assert.match(read("wrapped.html"),/USD 20\.09/);
  const r={...portable,billing:loadBilling(file,opts.year,opts.asOf)};
  assert.equal(r.billing.length,8);
  assert.doesNotMatch(JSON.stringify(r.billing),/secret-receipt|901|902/);
  assert.equal(r.total,781);
  assert.equal(read("share.html"),share);
  assert.equal(renderShare(r,"zh-CN"),renderShare(base,"zh-CN","annual"));
  assert.doesNotMatch(renderShare(r,"zh-CN","annual"),/Kimi|OpenRouter|Codex|google-play|CNY|USD/);
  assert.deepEqual(posterInput(r,"zh-CN"),posterInput(base,"zh-CN"));
  assert.equal(renderShare(r,"en-US","tokens"),renderShare(base,"en-US","tokens"));
  assert.throws(()=>renderShare(base,"en-US","passport"),/verified service/);
  assert.throws(()=>renderShare(base,"en-US","duo"),/two active/);
  assert.throws(()=>renderShare(base,"en-US","mix"),/verified service/);
  assert.throws(()=>renderShare(base,"en-US","meters"),/token records/);
  const repriced={...r,billing:r.billing.map(row=>row.metric?{...row,value:123.45}:row)};
  for(const theme of ["annual","mix","tracks","meters"]) {
    const page=renderShare(r,"zh-CN",theme);
    assert.equal(page,renderShare(repriced,"zh-CN",theme));
    assert.doesNotMatch(page,/USD|CNY|google-play|secret-receipt|8\.0318|MiMo/);
    if(theme==="meters") {
      assert.match(page,/OpenRouter/);
      assert.match(page,/≈ 260 万/);
      assert.doesNotMatch(page,/ChatGPT|Kimi|Codex|"months":|"total":/);
    } else {
      assert.match(page,/"total":"781"/);
      assert.doesNotMatch(page,/260 万/);
      if(theme==="annual") assert.match(page,/"kind":"annual"/);
      else if(theme==="mix") assert.match(page,/Kimi/);
      else {
        assert.match(page,/Codex/);
        assert.doesNotMatch(page,/OpenRouter|Kimi/);
        assert.equal(page,renderShare(base,"zh-CN",theme));
      }
    }
  }
  cli("wrapped","--billing",file,"--theme","passport");
  assert.match(read("share.html"),/5 枚 AI 印章|5 AI stamps/);
  assert.match(read("share.html"),/OpenRouter/);
  assert.doesNotMatch(read("share.html"),/USD|CNY|8\.0318|google-play|secret-receipt|MiMo/);
  cli("wrapped","--billing",file,"--theme","anonymous");
  assert.match(read("share.html"),/5 枚 AI 印章|5 AI stamps/);
  assert.doesNotMatch(read("share.html"),/USD|CNY|8\.0318|google-play|secret-receipt|OpenRouter|Kimi/);
  for (const locale of ["zh-CN","en-US"]) {
    const html=renderReport(r,locale,"test");
    assert.deepEqual([...html.matchAll(/data-palette="(\w+)"/g)].map(m=>m[1]),["light","dark"]);
    assert.match(html,/root\.dataset\.appearance="dark"/);
    assert.doesNotMatch(renderShare(r,locale),/localStorage|data-palette=/);
    assert.deepEqual([...html.matchAll(/<article data-card="(\w+)"/g)].map(m=>m[1]),["annual","tracks","meters"]);
    assert.doesNotMatch(html,/<select\b/);
    assert.match(html,/role="switch" data-brands/);
    assert.match(html,/<dialog aria-labelledby="proof-title"/);
    assert.match(html,/class="trend"/);
    assert.match(html,/class="scale activity-scale"/);
    assert.match(html,/id="month-readout"/);
    assert.match(html,/class="share-ring"/);
    assert.equal(html.match(/class="stack"/g).length,12);
    assert.match(html,/class="brand-roll"/);
    assert.match(html,/ChatGPT · Google Play/);
    assert.match(html,/USD 20\.09/);
    assert.match(html,/CNY 89\.00/);
    assert.match(html,/USD 8\.0318/);
    assert.match(html,/USD 15\.00/);
    assert.match(html,/≈ 2,600,000/);
    assert.match(html,locale==="zh-CN"?/充值/:/Top-up/);
    assert.doesNotMatch(html,/secret-receipt|USD 90[12]/);
  }
});

test("tool shares require full attribution and display small positive readings",()=>{
  const a={client:"codex",total:99999}, b={client:"claude",total:1};
  const tracks=clientTracks([b,a],100000,String);
  assert.deepEqual(tracks.map(s=>[s.id,s.percent]),[["codex",">99.9%"],["claude","<0.1%"]]);
  assert.deepEqual(clientTracks([a,b],99999,String),[]);
  assert.deepEqual(clientTracks([b,b],2,String),[]);
  assert.deepEqual(clientTracks([{...b,client:"untrusted"}],1,String),[]);
  assert.deepEqual(clientTracks([],0,String),[]);
});

test("provider artwork separates plans, dates discontinuous periods and includes only visible readings",()=>{
  const row={provider:"MiMo",kind:"api",unit:"tokens",start:"2026-01-01",end:"2026-01-31",value:111};
  const rows=billingRows([row,{...row,value:1,start:"2026-03-01",end:"2026-03-31",approximate:true},
    {...row,unit:"requests"},{...row,kind:"subscription",rollingDays:31}],opts.year,opts.asOf);
  assert.deepEqual(meterTracks(rows,String,true).map(x=>[x.kind,x.amount,x.period]),[
    ["API","≈ 112","2 个区间"],["订阅","111","近 31 天"]
  ]);
  const base=summarize({sessions:[],projects:[],usage:{},warnings:[]},[{start_date:row.start,tokens:9}],opts);
  const providers=["GLM","MiniMax","MiMo","OpenRouter","DeepSeek","Google AI Studio","Kimi","Bailian","OpenAI"];
  const billing=billingRows(providers.map((provider,i)=>({...row,provider,value:50-i})),opts.year,opts.asOf);
  const html=renderShare({...base,billing},"en-US","meters");
  assert.match(html,/"truncated":true/);
  assert.match(html,/Bailian/);
  assert.doesNotMatch(html,/ChatGPT|OpenAI/);
});

test("billing validates semantics and rejects overlapping breakdowns, not independent plans",()=>{
  const row={provider:"MiMo",kind:"api",unit:"tokens",start:"2026-01-01",end:"2026-01-31",value:111};
  const order={...row,provider:"Claude",kind:"subscription",unit:"USD",source:"google-play"};
  const read=(...rows)=>billingRows(rows,opts.year,opts.asOf);
  assert.equal(read(row,{...row,kind:"subscription"}).length,2);
  assert.equal(read(row,{...row,start:"2026-02-01",end:"2026-02-28"}).length,2);
  assert.throws(()=>read({...row,start:row.end},row),/overlapping/);
  assert.throws(()=>read(row,{...row,kind:"platform",approximate:true}),/overlapping/);
  assert.throws(()=>read(order,{...order,metric:"paid",source:undefined}),/overlapping/);
  for (const invalid of [null,{...row,source:"google-play"},{...row,metric:"paid"},{...row,value:0.5},
    {...row,approximate:"yes"},{...row,provider:"<img>"},{...row,end:"2026-12-16"},
    {...order,status:"pending"},{...order,metric:"cost"},{...order,metric:"balance"},
    {...order,approximate:true},{...order,value:0.001},{...order,value:-2},{...order,provider:"Kimi"}]) {
    assert.throws(()=>read(invalid),/Invalid billing/);
  }
});

test("service stamps count products once; spend and savings cannot create subscription peaks",()=>{
  const row={provider:"Google AI Studio",kind:"api",start:"2026-01-01",end:"2026-03-31",rollingDays:90};
  const pay={provider:"Google AI",kind:"subscription",unit:"USD",start:"2026-01-01",end:"2026-01-31",value:0.1};
  const rows=billingRows([pay,{...pay,provider:"Claude",value:0.2},
    {...row,unit:"USD",metric:"cost",value:10},{...row,unit:"USD",metric:"savings",value:50},
    {...row,unit:"tokens",value:23},{...row,provider:"Bailian",unit:"tokens",value:72},
    {...row,provider:"Bailian",kind:"subscription",unit:"tokens",value:21},
    {...pay,provider:"Kimi",unit:"CNY",value:7,end:"2026-04-15"},
    {...pay,provider:"DeepSeek",value:0},{...row,provider:"OpenRouter",unit:"USD",metric:"topup",value:12}
  ],opts.year,opts.asOf);
  const p=billingProfile(rows);
  assert.deepEqual([p.services,p.subscriptions,p.metered],[5,3,2]);
  assert.equal(p.plans.get("USD").months[0],30n);
  assert.equal(p.plans.get("USD").total,30n);
  assert.equal(p.plans.get("CNY").dated,false);
  assert.throws(()=>billingRows([{...row,unit:"tokens",value:12,rollingDays:5}],opts.year,opts.asOf));
});

test("the most frequent pair counts each co-active day once including days with three tools",()=>{
  const days=[{date:"2026-01-01",claude:8,opencode:1},{date:"2026-01-02",codex:1,claude:4,opencode:7},
    {date:"2026-02-10",claude:3}];
  const {left,right,...pair}=topPair(days);
  assert.deepEqual(pair,{a:1,b:2,count:2});
  assert.deepEqual(left.slice(0,2),[800,200]);
  assert.deepEqual(right.slice(0,2),[1000,0]);
  assert.equal(topPair([{codex:4,secret:9}]),null);
});

const timestamp = "2026-01-10T01:00:00Z";
const opts = { year: 2026, asOf: "2026-12-15", timezone: "UTC" };
function setup(t, defaults=false) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "recap-"));
  t.after(() => fs.rmSync(dir, { recursive:true,force:true }));
  const root = path.join(dir, "sessions");
  fs.mkdirSync(root);
  const cli = (...args) => JSON.parse(execFileSync(process.execPath, ["src/cli.mjs", ...args,
    "--year", "2026", "--timezone", "UTC", ...(defaults?[]:["--sessions-dir",root]), "--ledger", path.join(dir,"ledger.sqlite"),
    "--no-antigravity", "--no-deepseek", "--no-opencode", "--no-claude-code", "--no-account-usage", "--output", dir],
    {encoding:"utf8",env:{HOME:dir,USERPROFILE:dir,PATH:dir,SystemRoot:process.env.SystemRoot},stdio:["ignore","pipe","pipe"]}));
  return {dir,root,cli};
}
const jsonl = (rows) => rows.map(x=>JSON.stringify(x)).join("\n")+"\n";
const meta = {type:"session_meta",payload:{id:"sensitive-session",cwd:"/tmp/secret-project",timestamp}};
const count = n => ({type:"event_msg",timestamp,payload:{type:"token_count",info:{total_token_usage:{total_tokens:n}}}});

test("signed-out, absent and disabled Codex account queries leave local reports usable", t=>{
  const {dir}=setup(t);
  const sessions=path.join(dir,".codex","sessions");
  fs.mkdirSync(sessions,{recursive:true});
  fs.writeFileSync(path.join(sessions,"rollout-local.jsonl"),jsonl([meta,count(901)]));
  const cli=path.resolve("src/cli.mjs");
  const run=(name,bin,...flags)=>{
    const out=path.join(dir,name);
    const json=execFileSync(process.execPath,[cli,"wrapped","--year","2026","--timezone","UTC",
      "--locale","zh-CN","--output",out,...flags],{cwd:dir,encoding:"utf8",timeout:16000,
      env:{HOME:dir,USERPROFILE:dir,PATH:dir,SystemRoot:process.env.SystemRoot,AGENTRECORD_CODEX_BIN:bin,AGENTRECORD_CODEX_ACCOUNT_USAGE_TIMEOUT_MS:"3500"},
      stdio:["ignore","pipe","pipe"]});
    const result=JSON.parse(json);
    const report=JSON.parse(fs.readFileSync(path.join(out,"wrapped.json")));
    assert.equal(report.accountEnd,name==="connected"?"2026-01-10":null);
    assert.equal(report.billing,undefined);
    assert.equal(result.total,report.total);
    const html=fs.readFileSync(path.join(out,"wrapped.html"),"utf8");
    assert.doesNotMatch(html,/id="billing"/);
    assert.match(html,name==="connected"?/含 Codex 账户日汇总/:/仅本地工具记录/);
    assert.match(fs.readFileSync(path.join(out,"share.html"),"utf8"),/"kind":"annual"/);
    return report;
  };
  // A local JSON-RPC stand-in: no real credentials, home directory or network.
  const server=path.join(dir,"app-server"), marker=path.join(dir,"queried");
  fs.writeFileSync(server,`require("node:readline").createInterface({input:process.stdin}).on("line",line=>{
    const {id,method}=JSON.parse(line);
    if (method==="account/usage/read") require("node:fs").writeFileSync("queried","1");
    if (id) console.log(JSON.stringify(method==="account/usage/read"?
      {id,error:{code:401,message:"Sign-in required"}}:{id,result:{account:null}}));
  });`);
  const offline=run("offline",process.execPath,"--no-account-usage");
  assert.equal(offline.total,901);
  assert.equal(fs.existsSync(marker),false);
  assert.deepEqual(offline.warnings,[]);
  const denied=run("denied",process.execPath);
  assert.equal(fs.existsSync(marker),true);
  assert.deepEqual(denied.days,offline.days);
  assert.deepEqual(denied.warnings,["account"]);
  const missing=run("absent",path.join(dir,"not-installed"));
  assert.equal(missing.total,901);
  assert.deepEqual(missing.warnings,["account"]);
  fs.writeFileSync(server,"process.exit(0)");
  assert.equal(run("early-close",process.execPath).total,901);
  fs.writeFileSync(server,`require("node:readline").createInterface({input:process.stdin}).on("line",line=>{
    const {id,method}=JSON.parse(line);
    const result=method==="account/usage/read"?
      {summary:{lifetimeTokens:1100},dailyUsageBuckets:[{startDate:"2026-01-10",tokens:1100}]}:{account:{type:"chatgpt"}};
    if (id) console.log(JSON.stringify({id,result}));
  });`);
  const connected=run("connected",process.execPath);
  assert.equal(connected.total,1100);
  assert.equal(connected.localCodex,901);
  assert.deepEqual(connected.warnings,[]);
  fs.unlinkSync(path.join(sessions,"rollout-local.jsonl"));
  assert.throws(()=>run("empty",process.execPath,"--no-account-usage"),/No dated token records/);
  assert.equal(fs.existsSync(path.join(dir,"empty","wrapped.html")),false);
  const wb=path.join(dir,".workbuddy","projects");
  fs.mkdirSync(wb,{recursive:true});
  fs.writeFileSync(path.join(wb,"one.jsonl"),jsonl([buddy]));
  assert.equal(run("workbuddy-only",path.join(dir,"not-installed")).total,104);
});

test("ledger skips unchanged files, replaces deltas, retains deleted aggregates, supports pruning", t=>{
  const {dir,root,cli} = setup(t);
  const file=path.join(root,"rollout-a.jsonl");
  fs.writeFileSync(file,jsonl([meta,{type:"turn_context",payload:{model:"glm-5.3-flash"}},count(100)]));
  assert.equal(cli("sync").total,100);
  assert.equal(cli("sync").reused,1);
  fs.appendFileSync(file,jsonl([count(160)]));
  assert.equal(cli("sync").total,160);
  fs.copyFileSync(file,path.join(root,"rollout-b.jsonl"));
  assert.equal(cli("sync").total,160);
  fs.unlinkSync(file);
  fs.unlinkSync(path.join(root,"rollout-b.jsonl"));
  assert.equal(cli("sync").total,160);
  assert.equal(cli("wrapped","--from-ledger").total,160);
  assert.equal(cli("wrapped","--from-ledger","--codex-state",path.join(dir,"missing.sqlite")).total,160);
  const r=JSON.parse(fs.readFileSync(path.join(dir,"wrapped.json")));
  assert.equal(r.modelUsage[0].tokens,160);
  assert.doesNotMatch(fs.readFileSync(path.join(dir,"ledger.sqlite")).toString(),/secret-project|sensitive-session|rollout-a/);
  assert.equal(cli("sync","--prune").total,0);
  assert.throws(()=>cli("sync","--purge"),/confirm/);
  assert.equal(cli("sync","--purge","--confirm").purged,true);
});

const buddy={type:"function_call",sessionId:"private-session",id:"call-1",timestamp:Date.parse("2026-01-10T20:00Z"),
  cwd:"/tmp/secret-project",arguments:"private-argument",providerData:{messageId:"response-1",model:"test-model",
    usage:{totalTokens:104},rawUsage:{total_tokens:104}},message:{usage:{total_tokens:104,input_tokens:100,
    cache_read_input_tokens:97,output_tokens:4}}};

test("WorkBuddy counts calls and assistant replies once, skips conflicts and respects the report zone",async t=>{
  const {root}=setup(t);
  const sub=path.join(root,"session","subagents");
  fs.mkdirSync(sub,{recursive:true});
  const answer={...buddy,type:"message",role:"assistant",providerData:{messageId:"response-2"},id:"answer"};
  fs.writeFileSync(path.join(root,"main.jsonl"),jsonl([buddy, {...buddy,id:"duplicate"},answer,
    {...answer,role:"user",id:"user",providerData:null}, {...buddy,type:"function_call_result",providerData:null,id:"result"},
    {...buddy,id:"conflict",providerData:{usage:{totalTokens:700}}}, {...buddy,id:"undated",timestamp:null,providerData:null},
    {...buddy,id:"outside",timestamp:Date.parse("2027-01-01"),providerData:null}]));
  fs.writeFileSync(path.join(sub,"agent-1.jsonl"),jsonl([{...buddy,id:"sub",sessionId:"private-child",
    providerData:{usage:{totalTokens:7}},message:undefined}]));
  const input={...opts,timezone:"Asia/Tokyo"};
  const local=await collectLocal({codex:{sessionRoots:[]},claudeCode:{enabled:false},opencode:{enabled:false},workbuddy:root},input);
  assert.deepEqual(local.warnings,["workbuddy"]);
  assert.equal(local.usage["2026-01-11"].workbuddy,215);
  const r=summarize(local,[{start_date:"2026-01-11",tokens:20}],input);
  assert.equal(r.total,235);
  assert.equal(r.sources[0].sessions,2);
  assert.equal(r.relay,1);
  assert.equal(r.modelUsage[0].tokens,104);
  assert.match(renderShare(r,"zh-CN","duo"),/Codex × WorkBuddy/);
  const page=renderShare(r,"zh-CN","tracks");
  assert.match(page,/WorkBuddy/);
  assert.doesNotMatch(page,/private-|test-model|secret-project|response-1|2026-01-11/);
});

test("default annual scan discovers WorkBuddy under the local home",t=>{
  const {dir,cli}=setup(t,true);
  const wb=path.join(dir,".workbuddy","projects","sandbox");
  fs.mkdirSync(wb,{recursive:true});
  fs.writeFileSync(path.join(wb,"main.jsonl"),jsonl([buddy]));
  assert.equal(cli("wrapped").total,104);
  assert.equal(cli("sync","--no-workbuddy").total,0);
});

test("WorkBuddy directory, opt out, incremental rescan, replay and six-logo projection",t=>{
  const {dir,root,cli}=setup(t);
  const wb=path.join(dir,".workbuddy","projects");
  fs.mkdirSync(wb,{recursive:true});
  const source=path.join(wb,"test.jsonl");
  fs.writeFileSync(source,jsonl([buddy]));
  fs.writeFileSync(path.join(root,"rollout-a.jsonl"),jsonl([meta,count(5)]));
  assert.equal(cli("wrapped").total,5); // custom Codex root does not discover unrelated sources
  assert.equal(cli("wrapped","--workbuddy-dir",wb,"--no-workbuddy").total,5);
  const homeArgs= ["--workbuddy-dir",wb];
  assert.equal(cli("sync",...homeArgs).total,109);
  assert.equal(cli("sync",...homeArgs).reused,2);
  fs.appendFileSync(source,jsonl([{...buddy,id:"another-copy"},{...buddy,id:"new",providerData:null}]));
  assert.equal(cli("sync",...homeArgs).total,213);
  assert.throws(()=>cli("sync","--no-workbuddy"),/scope/);
  fs.unlinkSync(source);
  assert.equal(cli("wrapped","--from-ledger","--theme","tracks").total,213);
  assert.doesNotMatch(fs.readFileSync(path.join(dir,"ledger.sqlite")).toString(),/private-|secret-project|response-1/);
  const usage={"2026-01-10":{codex:1,claude:2,antigravity:3,opencode:4,deepseek:5,workbuddy:6}};
  const r=summarize({usage,projects:[],sessions:[],warnings:[]},[],opts);
  assert.equal(posterInput(r,"zh-CN").tracks.length,6);
  assert.match(renderReport(r,"zh-CN","test","tracks"),/WorkBuddy: 6/);
});

test("a ledger predating WorkBuddy can adopt the default without losing archived rows",async t=>{
  const {dir}=setup(t);
  const file=path.join(dir,"legacy.sqlite");
  const previousScope=["local"];
  const original=await openLedger(file,{...opts,scope:previousScope});
  original.add("codex","id","2026-01-10 07:00",42,null,null,false,"event");
  original.commit([]);
  original.close();
  const scope=[...previousScope,"default"];
  await assert.rejects(openLedger(file,{...opts,scope,previousScope:["other"]}),/scope/);
  const upgraded=await openLedger(file,{...opts,scope,previousScope});
  const values=[];
  upgraded.replay((client,id,stamp,tokens)=>values.push(tokens));
  upgraded.commit([]);
  upgraded.close();
  assert.deepEqual(values,[42]);
  await assert.rejects(openLedger(file,{...opts,scope:[...previousScope,null],previousScope}),/scope/);
});

test("DeepSeek Harness multi-frame Zstandard, duplicate assistant messages, model and independent billing", {skip:!zlib.zstdCompressSync}, async t=>{
  const {root}=setup(t);
  const session={type:"session",id:"s",createdAt:Date.parse(timestamp),cwd:"/home/secret-project"};
  const ctx={type:"request/context",data:{model:"deepseek-flash"}};
  const msg={type:"assistant/message",time:Date.parse(timestamp),data:{message:{id:"resp"},usage:{inputTokens:4,outputTokens:8,cacheReadTokens:91,cacheWriteTokens:1,totalTokens:104}}};
  fs.writeFileSync(path.join(root,"session.v4.jsonl.zstd"),Buffer.concat([session,ctx,msg,msg].map(x=>zlib.zstdCompressSync(Buffer.from(jsonl([x]))))));
  const local=await collectLocal({codex:{sessionRoots:[]},opencode:{enabled:false},claudeCode:{enabled:false},deepseek:root},opts);
  const r=summarize(local,[],opts);
  assert.equal(r.total,104);
  assert.equal(r.modelUsage[0].tokens,104);
  assert.equal(r.sources.find(s=>s.client==="deepseek").sessions,1);
  for(const theme of ["identity","tools","streak","peak","tokens"]){
    const html=renderShare(r,"zh-CN",theme);
    assert.doesNotMatch(html,/secret-project|deepseek-flash|2026-01-10/);
    assert.ok(html.includes("recap.ouvo.ai"));
  }
});
