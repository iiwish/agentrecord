import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

// Use the bundled engine for normal installs. Keep explicit CLI overrides and
// the sqlite3 fallback for older runtimes without node:sqlite.
export function readSqlite(file, sql, { executable = "sqlite3", immutable = false } = {}) {
  const source = immutable ? pathToFileURL(file).href + "?immutable=1" : file;
  const DatabaseSync = process.getBuiltinModule?.("node:sqlite")?.DatabaseSync;
  if (DatabaseSync && executable === "sqlite3") {
    const db = new DatabaseSync(source, { readOnly: true });
    try {
      db.exec("PRAGMA query_only = ON");
      return db.prepare(sql).all();
    } finally {
      db.close();
    }
  }
  const out = execFileSync(executable, ["-readonly", "-json", source, sql], {
    encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], windowsHide: true,
    maxBuffer: 128 * 1024 * 1024
  }).trim();
  return out ? JSON.parse(out) : [];
}
