const db = require("../db");
let initialized = false;

function ensureShared() {
  if (initialized) return;
  const core = db.getCore();
  if (!core.prepare("SELECT 1 FROM meta WHERE key = 'local_pronunciations_import'").get()) {
    const { validSource, validSpoken, sourceKey } = require("./pronunciations");
    const insert = core.prepare("INSERT OR IGNORE INTO shared_pronunciations VALUES (?, ?)");
    const find = core.prepare("SELECT spoken FROM shared_pronunciations WHERE source = ?");
    for (const user of db.loadUsers()) {
      const personal = db.getUserDb(user.dbName);
      for (const rule of personal.prepare("SELECT source, spoken FROM pronunciations WHERE book_id = ''").all()) {
        if (!validSource(rule.source) || !validSpoken(rule.spoken)) continue;
        const key = sourceKey(rule.source);
        insert.run(key, rule.spoken);
         
        if (find.get(key)?.spoken === rule.spoken)
          personal.prepare("DELETE FROM pronunciations WHERE book_id = '' AND source = ?").run(rule.source);
      }
    }
    core.prepare("INSERT OR REPLACE INTO meta VALUES ('local_pronunciations_import', '1')").run();
  }
  initialized = true;
}

function sharedRules() {
  ensureShared();
  return db.getCore().prepare("SELECT source, spoken FROM shared_pronunciations ORDER BY source")
    .all().map(rule => ({ ...rule, bookId: "", shared: true }));
}
function saveShared(source, spoken) {
  ensureShared();
  db.getCore().prepare("INSERT INTO shared_pronunciations VALUES (?, ?) ON CONFLICT(source) DO UPDATE SET spoken=excluded.spoken")
    .run(source, spoken);
}
function deleteShared(source) {
  ensureShared();
  db.getCore().prepare("DELETE FROM shared_pronunciations WHERE source = ?").run(source);
}
function useShared(user) {
  return db.getUserDb(user.dbName).prepare("SELECT use_shared FROM pronunciation_settings WHERE id = 1").get()?.use_shared !== 0;
}
function setUseShared(user, enabled) {
  db.getUserDb(user.dbName).prepare(
    "INSERT INTO pronunciation_settings VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET use_shared=excluded.use_shared"
  ).run(enabled ? 1 : 0);
}
module.exports = { sharedRules, saveShared, deleteShared, useShared, setUseShared };
