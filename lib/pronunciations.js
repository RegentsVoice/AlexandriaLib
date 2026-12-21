const db = require("../db");
const shared = require("./shared-pronunciations");

function sourceKey(value) {
  return String(value || "").trim().normalize("NFC").toLocaleLowerCase("ru");
}

function validSource(value) {
  return typeof value === "string" && value.length <= 100 &&
    /^[\p{L}\p{M}][\p{L}\p{M}'’‑-]*$/u.test(value);
}

function validSpoken(value) {
  return typeof value === "string" && value.length <= 160 &&
    /^[\p{L}\p{M}\s+'’‑-]+$/u.test(value) && /\p{L}/u.test(value);
}

function listPronunciations(user, bookId, includeDisabled = false) {
  const common = (includeDisabled || shared.useShared(user)) ? shared.sharedRules() : [];
  const personal = db.getUserDb(user.dbName).prepare(
    "SELECT book_id AS bookId, source, spoken FROM pronunciations WHERE book_id IN ('', ?)"
  ).all(bookId || "");
  return [...common, ...personal];
}

function applyPronunciations(text, rules) {
  const map = new Map();
  for (const rule of [...rules].sort((a, b) => Number(!!a.bookId) - Number(!!b.bookId))) {
    if (validSource(rule.source) && validSpoken(rule.spoken))
      map.set(sourceKey(rule.source), rule.spoken);
  }
  if (!map.size) return text;
  const escape = s => s.replace(/[.*+?^\${}()|[\]\\]/g, "\\$&");
  const words = [...map.keys()].sort((a, b) => b.length - a.length).map(escape);
  const word = /[\p{L}\p{M}\p{N}_'’‑-]/u.source;
  const pattern = new RegExp("(?<!" + word + ")(?:" + words.join("|") + ")(?!" + word + ")", "giu");
  return String(text).replace(pattern, match => {
    let spoken = map.get(sourceKey(match));
    if (!spoken) return match;
    if (match === match.toLocaleUpperCase("ru")) return spoken.toLocaleUpperCase("ru");
    const upper = match[0] !== match[0].toLocaleLowerCase("ru");
    spoken = spoken.replace(/\p{L}/u, c => upper ? c.toLocaleUpperCase("ru") : c.toLocaleLowerCase("ru"));
    return spoken;
  });
}

function registerPronunciationRoutes(app) {
  const { requireAuth, canSeeBook } = require("../auth");
  const checkBook = (req, res, id) => {
    if (!id) return true;
    if (typeof id !== "string" || !canSeeBook(db.getBookById(id), req.user)) {
      res.status(404).json({ error: "Книга не найдена" });
      return false;
    }
    return true;
  };
  const saveCommon = (req, res) => {
    const { source, spoken } = req.body || {};
    if (!validSource(source) || !validSpoken(spoken))
      return res.status(400).json({ error: "Проверьте исходное слово и произношение" });
    const rules = shared.sharedRules();
    const key = sourceKey(source);
    if (rules.length >= 10000 && !rules.some(r => r.source === key))
      return res.status(400).json({ error: "Достигнут лимит общих исправлений" });
    shared.saveShared(key, spoken.trim());
    db.getUserDb(req.fullUser.dbName).prepare("DELETE FROM pronunciations WHERE book_id = '' AND source = ?").run(key);
    res.json({ ok: true });
  };
  const deleteCommon = (req, res) => {
    if (!validSource(req.body?.source)) return res.status(400).json({ error: "Некорректное слово" });
    shared.deleteShared(sourceKey(req.body.source));
    res.json({ ok: true });
  };
  app.get("/api/pronunciations/settings", requireAuth, (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ enabled: shared.useShared(req.fullUser), rules: shared.sharedRules() });
  });
  app.put("/api/pronunciations/settings", requireAuth, (req, res) => {
    if (typeof req.body?.enabled !== "boolean") return res.status(400).json({ error: "Некорректная настройка" });
    shared.setUseShared(req.fullUser, req.body.enabled);
    res.json({ ok: true });
  });
  app.put("/api/pronunciations/shared", requireAuth, saveCommon);
  app.delete("/api/pronunciations/shared", requireAuth, deleteCommon);
  app.get("/api/pronunciations", requireAuth, (req, res) => {
    const id = req.query.bookId || "";
    if (!checkBook(req, res, id)) return;
    res.setHeader("Cache-Control", "no-store");
    res.json(listPronunciations(req.fullUser, id, true));
  });
  app.put("/api/pronunciations", requireAuth, (req, res) => {
    const { bookId = "", source, spoken } = req.body || {};
    if (typeof bookId !== "string" || !validSource(source) || !validSpoken(spoken))
      return res.status(400).json({ error: "Проверьте исходное слово и произношение" });
    if (!bookId) return saveCommon(req, res);
    if (!checkBook(req, res, bookId)) return;
    const userDb = db.getUserDb(req.fullUser.dbName);
    const key = sourceKey(source);
    const exists = userDb.prepare("SELECT 1 FROM pronunciations WHERE book_id = ? AND source = ?").get(bookId, key);
    if (!exists && userDb.prepare("SELECT COUNT(*) AS count FROM pronunciations").get().count >= 1000)
      return res.status(400).json({ error: "Достигнут лимит в 1000 исправлений" });
    userDb.prepare(
      "INSERT INTO pronunciations (book_id, source, spoken) VALUES (?, ?, ?) " +
      "ON CONFLICT(book_id, source) DO UPDATE SET spoken = excluded.spoken"
    ).run(bookId, key, spoken.trim());
    res.json({ ok: true });
  });
  app.delete("/api/pronunciations", requireAuth, (req, res) => {
    const { bookId = "", source } = req.body || {};
    if (typeof bookId !== "string" || !validSource(source))
      return res.status(400).json({ error: "Некорректное слово" });
    if (!bookId) return deleteCommon(req, res);
    if (!checkBook(req, res, bookId)) return;
    db.getUserDb(req.fullUser.dbName).prepare(
      "DELETE FROM pronunciations WHERE book_id = ? AND source = ?"
    ).run(bookId, sourceKey(source));
    res.json({ ok: true });
  });
}

module.exports = { sourceKey, validSource, validSpoken, listPronunciations, applyPronunciations, registerPronunciationRoutes };
