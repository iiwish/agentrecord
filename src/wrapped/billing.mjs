import fs from "node:fs";
import { brands } from "./brands.mjs";

const playProviders = ["OpenAI", "Claude", "Google AI"];
const providers = Object.keys(brands);
const counts = ["tokens", "requests"];
const currencies = ["CNY", "USD"];
const dateInYear = (d,y) => typeof d==="string" && /^\d{4}-\d{2}-\d{2}$/.test(d) &&
  d.startsWith(y+"-") && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0,10)===d;

export function loadBilling(file, year, asOf) {
  if (fs.statSync(file).size>1024*1024) throw Error("Billing file too large");
  return billingRows(JSON.parse(fs.readFileSync(file,"utf8")), year, asOf);
}

export function billingRows(rows, year, asOf) {
  if (!Array.isArray(rows) || rows.length>5000) throw Error("Expected a billing array");
  const valid = [];
  for (const [i, row] of rows.entries()) {
    const {provider,kind,start,end,unit,value,source,approximate,status,rollingDays} = row ?? {};
    const money = currencies.includes(unit);
    // Currency-only rows from the original billing format represent payments.
    const metric = row?.metric === undefined && money ? "paid" : row?.metric;
    const order = kind === "subscription" && metric === "paid";
    if (!providers.includes(provider) || !["api","subscription","platform"].includes(kind) ||
        !dateInYear(start,year) || !dateInYear(end,year) || end<start || end>asOf ||
        !Number.isFinite(value) || value<0 || value>Number.MAX_SAFE_INTEGER ||
        (money ? !["paid","cost","topup","savings"].includes(metric) :
          metric!==undefined || ![...counts,"credits","percent"].includes(unit)) ||
        (unit==="percent" && value>100) || (counts.includes(unit) && !Number.isInteger(value)) ||
        (approximate!==undefined && (!counts.includes(unit) || typeof approximate !== "boolean")) ||
        (rollingDays!==undefined && (order || !Number.isInteger(rollingDays) || rollingDays<1 ||
          ![rollingDays,rollingDays-1].includes((Date.parse(end)-Date.parse(start))/86400000))) ||
        (source!==undefined && !(source==="google-play" && order && playProviders.includes(provider))) ||
        (status!==undefined && (!order || !["paid","refunded","cancelled"].includes(status))) ||
        (order && (!Number.isSafeInteger(Math.round(value*100)) || Math.round(value*100)/100 !== value))) {
      throw Error("Invalid billing row "+(i+1));
    }
    // A fully refunded order is an excluded original, never a second debit.
    if (order && (status==="refunded" || status==="cancelled" || value===0)) continue;
    const item = {provider,kind,start,end,unit,value};
    if (metric) item.metric = metric;
    if (source) item.source = source;
    if (approximate) item.approximate = true;
    if (rollingDays) item.rollingDays = rollingDays;
    valid.push(item);
  }

  // A platform total covers both API and plan usage. Compare inclusive ranges
  // within each measure, even if one source presents rounded values.
  const until = new Map();
  for (const row of [...valid].sort((a,b)=>a.start.localeCompare(b.start))) {
    const scopes = row.kind==="platform" ? ["api","subscription"] : [row.kind];
    for (const scope of scopes) {
      const key = [row.provider,scope,row.unit,row.metric].join(":");
      if (until.get(key) >= row.start) throw Error("Duplicate or overlapping billing periods: "+key);
      until.set(key,row.end);
    }
  }
  return valid;
}

// Only positive service activity counts. A credit purchase, unused balance
// or discount alone says nothing about the use of a product.
export function billingProfile(rows) {
  const services = new Set(), subscriptions = new Set(), metered = new Set();
  const plans = new Map();
  for (const row of rows) {
    if (row.value<=0 || row.metric==="topup" || row.metric==="savings") continue;
    services.add(row.provider);
    if (row.unit==="tokens") metered.add(row.provider);
    if (row.kind!=="subscription" || row.metric!=="paid") continue;
    subscriptions.add(row.provider);
    const group = plans.get(row.unit) ?? {
      total:0n, items:new Map(), months:Array(12).fill(0n), dated:true
    };
    const cents = BigInt(Math.round(row.value*100));
    group.total += cents;
    const key = [row.provider,row.source].join(":");
    const item = group.items.get(key) ?? {provider:row.provider,source:row.source,cents:0n};
    item.cents += cents;
    group.items.set(key,item);
    // A multi-month total cannot support a monthly ranking.
    if (row.start.slice(0,7)!==row.end.slice(0,7)) group.dated=false;
    else group.months[Number(row.start.slice(5,7))-1]+=cents;
    plans.set(row.unit,group);
  }
  // A canonical order keeps the invoice order and relative spend private.
  return {services:services.size, serviceBrands:providers.filter(key=>services.has(key)),
    subscriptions:subscriptions.size, metered:metered.size, plans};
}
