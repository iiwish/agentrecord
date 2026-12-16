import test from "node:test";
import assert from "node:assert/strict";
import QRCode from "qrcode";
import { summarize } from "../src/wrapped/annual.mjs";
import { renderShare, renderReport, matrix } from "../src/wrapped/render.mjs";
import worker from "../site/worker.mjs";
import { analyticsPrivacy, validEvent, startAnalytics } from "../site/analytics.mjs";
import { query, summarizeEvents } from "./stats.mjs";

const origin = "https://recap.ouvo.ai";
const event = ["page_view","poster","dark"];
function post(payload = event, headers = {}, url = origin+"/_events") {
  const body = typeof payload === "string" ? payload : JSON.stringify(payload);
  return new Request(url, {method:"POST", body, headers:{
    Origin:origin, "Content-Type":"application/json", "Content-Length":String(Buffer.byteLength(body)), ...headers
  }});
}

test("only closed enums enter the write-only analytics binding", async()=>{
  const written = [];
  const run = async req=>(await worker.fetch(req,{EVENTS:{writeDataPoint:p=>written.push(p)}})).status;
  assert.equal(await run(post(event, {Cookie:"ignored", "User-Agent":"ignored"})),204);
  assert.equal(await run(new Request(origin+"/_events")),405);
  assert.equal(await run(post(event,{},origin+"/_events?extra=1")),404);
  assert.equal(await run(post(event,{Origin:"https://example.org"})),403);
  assert.equal(await run(post(event,{"Sec-Fetch-Site":"cross-site"})),403);
  assert.equal(await run(post(event,{"Content-Type":"text/plain"})),415);
  assert.equal(await run(post(event,{"Content-Encoding":"gzip"})),415);
  assert.equal(await run(post(event,{"Content-Length":"0"})),413);
  assert.equal(await run(post("x".repeat(97))),413);
  for (const bad of ["{", {}, [...event,"id"], ["qr_visit","poster","dark"],
    ["copy_ai","prompt","dark"], ["poster_download","mix","dark"], ["page_view",["poster"],"light"],
    ["demo_open","none","url"], ["github_click","none",null]]) {
    assert.equal(await run(post(bad)),400);
  }
  assert.equal(await run(post(event,{DNT:"1"})),204);
  assert.equal(await run(post(event,{"Sec-GPC":"1"})),204);
  assert.deepEqual(written,[{indexes:["page_view"],blobs:event}]);
  assert.equal((await worker.fetch(post(),{})).status,503);
});

test("content length may be absent but the byte limit still applies across chunks",async()=>{
  const headers=post().headers;
  headers.delete("Content-Length");
  let writes=0;
  async function run(...chunks) {
    const body=new ReadableStream({start(c){
      for (const text of chunks) c.enqueue(new TextEncoder().encode(text));
      c.close();
    }});
    const request=new Request(origin+"/_events",{method:"POST",headers,body,duplex:"half"});
    return (await worker.fetch(request,{EVENTS:{writeDataPoint:()=>writes++}})).status;
  }
  assert.equal(await run('["page_view",','"poster","dark"]'),204);
  assert.equal(await run(" ".repeat(75),JSON.stringify(event)),413);
  assert.equal(writes,1);
});

test("only safe public landing URLs may run the zone's Web Analytics beacon",()=>{
  const guard = new Function("document","window","navigator","localStorage","location",
    `return (${analyticsPrivacy})();`);
  const check = ({url=origin+"/",referrer="",disabled=false,prefs={}}={})=>{
    const policies=[];
    const doc={referrer,head:{append:p=>policies.push(p)},getElementById:()=>policies[0],createElement:()=>({})};
    const policy=guard(doc,{},prefs,{getItem:()=>disabled?"1":null},new URL(url));
    const blocked=!!policies.length;
    policy.blockBeacon();
    assert.equal(policies.length,1);
    assert.equal(policies[0].httpEquiv,"Content-Security-Policy");
    assert.equal(policies[0].content,"script-src 'self'; connect-src https://recap.ouvo.ai/_events");
    return blocked;
  };
  assert.equal(check(),false);
  assert.equal(check({url:origin+"/?from=poster",referrer:"https://example.org/"}),false);
  for(const conditions of [{url:origin+"/demo/"},{url:origin+"/?from=poster&extra=x"},
    {url:origin+"/#private"},{url:"http://localhost/"},{referrer:"https://example.org/private"},
    {disabled:true},{prefs:{doNotTrack:"1"}},{prefs:{globalPrivacyControl:true}}]){
    assert.equal(check(conditions),true);
  }
});

test("homepage counts one visible navigation, ignores reload attribution and honors opt-out", async()=>{
  function visit({host=origin,nav="navigate",prefs={},disabled=false}={}) {
    const calls=[], listeners={}, box={};
    const doc={visibilityState:"hidden",documentElement:{dataset:{appearance:"dark"}},
      createElement:()=>({}),head:{append:policy=>{doc.policy=policy;}},
      getElementById:id=>id==="usage-stats"?box:doc.policy,addEventListener:(name,f)=>{listeners[name]=f;},removeEventListener:name=>{delete listeners[name];}};
    const start = new Function("document","window","navigator","localStorage","location","performance","fetch",
      `${validEvent}; return (${startAnalytics})((${analyticsPrivacy})());`);
    const count=start(doc,{},prefs,{getItem:()=>disabled?"1":null},{origin:host,search:"?from=poster&private=value"},
      {getEntriesByType:()=>[{type:nav}]},(url,options)=>{calls.push([url,options]);return Promise.reject(Error("offline"));});
    assert.equal(calls.length,0);
    assert.match(doc.policy.content,/script-src 'self'; connect-src https:\/\/recap\.ouvo\.ai\/_events$/);
    doc.visibilityState="visible";
    listeners.visibilitychange();
    assert.equal(listeners.visibilitychange,undefined);
    count("copy_ai","macos");
    count("copy_ai","unknown");
    box.checked=false;
    box.onchange();
    count("poster_download","annual");
    return calls.map(([url,opts])=>{
      assert.equal(url,"/_events");
      assert.equal(opts.credentials,"omit");
      assert.equal(opts.referrerPolicy,"strict-origin");
      return JSON.parse(opts.body);
    });
  }
  assert.deepEqual(visit(),[event,["copy_ai","macos","dark"]]);
  for (const nav of ["reload","back_forward"]) assert.equal(visit({nav})[0][1],"other");
  for (const options of [{host:"null"},{disabled:true},{prefs:{globalPrivacyControl:true}},{prefs:{doNotTrack:"1"}}]) {
    assert.deepEqual(visit(options),[]);
  }
});

test("statistics count weighted events, not unique people or duplicate QR views",()=>{
  for (const bad of [-1,0,91,1.1,"7","7' DAY OR 1"]) assert.throws(()=>query(bad));
  assert.match(query(7),/SUM\(_sample_interval\)/);
  assert.deepEqual(summarizeEvents([]).daily,{});
  const rows = [
    ["page_view","poster",3],["page_view","other",5],["copy_ai","linux",2],
    ["copy_terminal","linux",1],["copy_failed","terminal",2],["poster_download","annual",2],
    ["demo_open","none",1],["github_click","none",1]
  ].map(([event_name,detail,n])=>({utc_day:"2026-12-01",event_name,detail,hits:String(n),theme:"light"}));
  const result=summarizeEvents(rows);
  assert.deepEqual(result.total,{page_view:8,qr_visit:3,copy_ai:2,copy_terminal:1,copy_failed:2,
    poster_download:2,demo_open:1,github_click:1});
  assert.deepEqual(result.daily["2026-12-01"],result.total);
  assert.deepEqual(result.copies,{linux:3});
  assert.deepEqual(result.appearances,{light:8,dark:0});
  assert.throws(()=>summarizeEvents([{...rows[0],detail:"invalid"}]));
});

test("posters use one generic QR and offline documents never load the collection code",()=>{
  const qr=QRCode.create(origin+"/?from=poster",{errorCorrectionLevel:"M"}).modules;
  assert.equal(matrix.length,qr.size);
  assert.equal(matrix.join(""),qr.data.join(""));
  const report=summarize({sessions:[],usage:{"2026-01-02":{codex:40}},projects:[],warnings:[]},[],
    {year:2026,asOf:"2026-12-15",timezone:"UTC"});
  for (const html of [renderShare(report,"zh-CN"),renderReport(report,"zh-CN","Example")]) {
    assert.doesNotMatch(html,/_events|startAnalytics|sendBeacon|fetch\(/);
    assert.ok(html.includes(JSON.stringify(matrix)));
  }
});
