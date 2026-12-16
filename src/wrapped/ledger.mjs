import fs from "node:fs";
import path from "node:path";
import { createHmac, randomBytes } from "node:crypto";

// The ledger is opt-in. It receives only normalized usage, never a raw message or prompt.
export async function openLedger(file, { year, timezone, readOnly, prune, purge, scope, previousScope }) {
  const { DatabaseSync } = await import("node:sqlite");
  if (fs.existsSync(file)) {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.nlink !== 1) throw Error("Expected a private ledger file");
  } else {
    if (readOnly || purge) throw Error("Ledger not found. Run sync first.");
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    fs.closeSync(fs.openSync(file, "wx", 0o600));
  }
  const db = new DatabaseSync(file, { readOnly });
  try {
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all();
    if (tables.length && !tables.some(t=>t.name==="recap_config")) throw Error("Not an AgentRecord ledger");
    if (!readOnly) {
      db.exec("PRAGMA busy_timeout=5000; PRAGMA secure_delete=ON; BEGIN IMMEDIATE");
      db.exec(`CREATE TABLE IF NOT EXISTS recap_config (name TEXT PRIMARY KEY, value TEXT);
        CREATE TABLE IF NOT EXISTS checkpoints (key TEXT PRIMARY KEY, stamp TEXT);
        CREATE TABLE IF NOT EXISTS usage (key TEXT PRIMARY KEY, client TEXT, session TEXT,
          stamp TEXT, tokens INTEGER, project TEXT, model TEXT, child INTEGER);
        CREATE TABLE IF NOT EXISTS account (date TEXT PRIMARY KEY, tokens INTEGER);`);
    }
    const load = key => db.prepare("SELECT value FROM recap_config WHERE name=?").get(key)?.value;
    const save = (key, value) => db.prepare("INSERT OR REPLACE INTO recap_config VALUES(?,?)").run(key,value);
    if (purge) {
      if (load("year") !== String(year)) throw Error("Ledger year mismatch");
      db.exec("DELETE FROM usage; DELETE FROM checkpoints; DELETE FROM account; DELETE FROM recap_config; COMMIT;");
      db.close();
      return null;
    }
    const salt = load("salt") || randomBytes(32).toString("hex");
    const hash = key => createHmac("sha256", salt).update(key).digest("hex").slice(0,32);
    const sign = scope => hash(JSON.stringify({year,timezone,scope}));
    const signature = sign(scope);
    // A pre-WorkBuddy ledger can adopt the default source once, without losing deleted history.
    const stored = load("signature");
    if (load("year") && (load("year") !== String(year) || load("timezone") !== timezone ||
        (!readOnly && signature !== stored && (!previousScope || sign(previousScope) !== stored)))) {
      throw Error("Ledger year, timezone or source scope differs. Use a separate --ledger.");
    }
    if (!readOnly) {
      save("year",String(year)); save("timezone",timezone); save("salt",salt); save("signature",signature);
      if (prune) db.exec("DELETE FROM usage; DELETE FROM checkpoints; DELETE FROM account;");
    }
    const lookup = db.prepare("SELECT stamp FROM checkpoints WHERE key=?");
    const mark = !readOnly && db.prepare("INSERT OR REPLACE INTO checkpoints VALUES (?,?)");
    const put = !readOnly && db.prepare(`INSERT INTO usage VALUES(?,?,?,?,?,?,?,?)
      ON CONFLICT(key) DO UPDATE SET tokens=excluded.tokens,model=excluded.model,stamp=excluded.stamp,
        project=excluded.project,child=excluded.child WHERE excluded.tokens>=usage.tokens`);
    const stats = { scanned: 0, reused: 0 };
    return {
      stats, readOnly,
      changed(file, extra = "") {
        const key = hash(file);
        const fingerprint = f => {
          if (!fs.existsSync(f)) return null;
          const s=fs.statSync(f,{bigint:true});
          return String(s.size)+":"+s.mtimeNs+":"+s.ino;
        };
        const stamp=hash(JSON.stringify([fingerprint(file),fingerprint(file+"-wal"),extra]));
        if (lookup.get(key)?.stamp === stamp) { stats.reused++; return false; }
        mark.run(key, stamp);
        stats.scanned++;
        return true;
      },
      add(client,id,stamp,tokens,project,model,child,event) {
        const key = hash(client+":"+event);
        const safeModel = typeof model === "string" && /^[a-z0-9_./:-]{1,80}$/i.test(model) ? model : null;
        put.run(key,client,hash(client+":"+id),stamp.slice(0,13)+":00",tokens,
          project ? "P-"+hash(project).slice(0,12) : null, safeModel, +!!child);
      },
      replay(consume) {
        for (const row of db.prepare("SELECT * FROM usage ORDER BY stamp, key").iterate()) {
          consume(row.client,row.session,row.stamp,row.tokens,row.project,row.model,!!row.child);
        }
      },
      mergeAccount(buckets) {
        if (!readOnly) {
          const upsert = db.prepare("INSERT OR REPLACE INTO account VALUES (?,?)");
          for (const row of buckets) if (row.start_date.startsWith(year+"-")) upsert.run(row.start_date,row.tokens);
        }
        return db.prepare("SELECT date AS start_date,tokens FROM account ORDER BY date").all();
      },
      metadata(value) {
        if (!readOnly) {
          if (stats.reused) {
            const previous=JSON.parse(load("metadata") || "{}");
            value.warnings=[...new Set([...value.warnings,...(previous.warnings||[])])];
          }
          save("metadata",JSON.stringify(value));
        }
        return JSON.parse(load("metadata") || "{}");
      },
      commit(warnings) {
        if (readOnly) return;
        if (warnings.some(x=>!["account","claudeLine","codexLine"].includes(x))) {
          if (prune) throw Error("Incomplete scan; pruning cancelled");
          db.exec("DELETE FROM checkpoints");
        }
        if (prune && warnings.length) throw Error("Incomplete scan; pruning cancelled");
        db.exec("COMMIT");
      },
      close: () => db.close()
    };
  } catch(error) { db.close(); throw error; }
}
