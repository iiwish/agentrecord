import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import worker, { archive, collect, windowFor } from "../archive/worker.mjs";
import { period, report } from "./archive.mjs";

const day="2026-12-16";
const now=Date.parse(day+"T13:00:00Z");
const schema=readFileSync(new URL("../archive/schema.sql",import.meta.url),"utf8");
const result=data=>({data,rows:data.length});

function analytics(n=1) {
  return {async query({query,params}) {
    assert.ok(!/accountTag|zoneTag|SELECT \*|userAgent|refererPath|_sample_interval/i.test(query));
    assert.ok(params.start.endsWith("T00:00:00Z") && params.end.endsWith("Z"));
    if (query.includes("analyticsEngine")) {
      assert.match(query,/COUNT\(\*\) AS hits/);
      return result([
        {day,event_name:"page_view",detail:"poster",theme:"dark",hits:n,untrusted:"not stored"},
        {day,event_name:"copy_ai",detail:"wsl",theme:"light",hits:"3"},
        {day,event_name:"poster_download",detail:"annual",theme:"light",hits:1}
      ]);
    }
    assert.equal(params.host,"recap.ouvo.ai");
    if (query.includes("rumPageload")) return result([{day,views:5,visits:2,nonbot_views:4,nonbot_visits:1}]);
    assert.match(query,/quantileWeighted/);
    if (query.includes("interactionToNextPaintUs")) return result([]);
    return result([{day,p75:query.includes("cumulativeLayoutShift")?0:1234567,samples:4}]);
  }};
}

function database(t) {
  const db=new DatabaseSync(":memory:");
  t.after(()=>db.close());
  db.exec(schema);
  db.exec(schema);
  const execute=(sql,params)=>{
    const {changes}=db.prepare(sql).run(...params);
    return {success:true,meta:{changes}};
  };
  const rows=()=>db.prepare("SELECT * FROM recap_daily ORDER BY day").all();
  return {execute,rows,prepare:sql=>({
    first:key=>db.prepare(sql).get()[key],
    bind:(...params)=>({run:()=>execute(sql,params)})
  })};
}

test("daily refresh replaces snapshots, finalizes UTC days, and excludes arbitrary fields",async t=>{
  const DB=database(t);
  const run=async (when,n)=>worker.scheduled({scheduledTime:when},{DB,ANALYTICS:analytics(n)});
  await run(now,1);
  assert.equal(DB.rows()[0].is_final,0);
  const tomorrow=now+86400000;
  await run(tomorrow,4);
  await run(tomorrow,4);
  const {total,daily}=report(DB.rows());
  assert.equal(daily.length,2);
  assert.equal(daily[0].is_final,1);
  assert.equal(daily[1].is_final,0);
  assert.equal(total.page_view,4);
  assert.equal(total.qr_visit,4);
  assert.equal(total.web_views,5);
  assert.equal(total.web_nonbot_visits,1);
  assert.equal(total.poster_download,1);
  assert.equal(daily[0].breakdown.copies.wsl,3);
  assert.deepEqual(daily[0].performance.lcp_ms,{samples:4,p75:1234.567});
  assert.equal(daily[0].performance.cls.p75,0);
  assert.equal(daily[0].performance.inp_ms,undefined);
  assert.ok(!JSON.stringify(daily).includes("not stored"));
  await assert.rejects(run(now,1),/stale/);
  assert.deepEqual(report(DB.rows()).daily,daily);
});

test("incomplete, malformed or missing results never erase a good day",async t=>{
  const db=database(t);
  const range=windowFor(now,null,true);
  await archive(analytics(),range,db.execute);
  const saved=db.rows();
  const bad=[
    ()=>{throw Error("offline");},
    ()=>({rows:2,data:[]}),
    ()=>result([]),
    ()=>result([{day,event_name:"page_view",theme:"dark",detail:"other",hits:null}]),
    ()=>result([{day:"2025-12-12"}]),
    ()=>result([{day,views:0,visits:0,nonbot_views:0,nonbot_visits:0}])
  ];
  for (const query of bad) {
    await assert.rejects(archive({query},windowFor(now+1000,null,true),db.execute));
    assert.deepEqual(db.rows(),saved);
  }
  const source=analytics();
  await assert.rejects(collect({async query(q){
    const r=await source.query(q);
    return result([...r.data,...r.data]);
  }},range),/duplicate/);
  assert.deepEqual(db.rows(),saved);
});

test("missed runs, leap days and explicit year, month and quarter ranges",()=>{
  const march=Date.parse("2028-03-01T03:17:00Z");
  assert.equal(windowFor(march,"2028-02-29").from,"2028-02-23");
  assert.equal(windowFor(march,"2028-02-01").from,"2028-02-02");
  assert.equal(windowFor(march,null,true).from,"2027-12-08");
  assert.equal(windowFor(now,null,true).from,day);
  assert.deepEqual(period("2028-02"),["2028-02-01","2028-03-01"]);
  assert.deepEqual(period("2026-Q4"),["2026-10-01","2027-01-01"]);
  assert.deepEqual(period("2026"),["2026-01-01","2027-01-01"]);
  for(const s of ["2026-13","2026-Q0","2026'","2026-01-01"])assert.throws(()=>period(s));
});

test("archive worker only has a daily schedule; public worker has no archive access",()=>{
  const config=file=>JSON.parse(readFileSync(new URL(file,import.meta.url),"utf8"));
  const job=config("../archive/wrangler.jsonc"),site=config("../site/wrangler.jsonc");
  assert.deepEqual(job.triggers.crons,["17 3 * * *"]);
  assert.equal(job.workers_dev,false);
  assert.equal(job.preview_urls,false);
  assert.equal(job.routes,undefined);
  assert.equal(worker.fetch,undefined);
  assert.equal(site.analytics,undefined);
  assert.equal(site.d1_databases,undefined);
});
