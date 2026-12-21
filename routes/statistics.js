const db = require("../db");
const { requireAuth, canSeeBook } = require("../auth");
const { goals, saveGoals, statistics } = require("../lib/reading-stats");

function registerStatisticsRoutes(app) {
  const userDb = req => db.getUserDb(db.findUserById(req.user.id).dbName);
  const { evaluate, recordEvent, recordRationalityChapter, claimNotifications } = require("../lib/achievements");
  const { getChaptersPath } = require("../lib/books");
  const achievementList = (store, zone) => evaluate(store, id => db.getBookById(id), id => getChaptersPath(id, false), zone);
  const zoneFrom = value => {
    const zone = typeof value === "string" ? value.slice(0, 80) : "UTC";
    try { new Intl.DateTimeFormat("en", { timeZone: zone }); return zone; } catch { return "UTC"; }
  };
  app.get("/api/achievements", requireAuth, async (req, res) => {
    try {
      res.setHeader("Cache-Control", "private, no-store");
      res.json(await achievementList(userDb(req), zoneFrom(req.query.timezone)));
    } catch { res.status(500).json({ error: "Не удалось загрузить достижения." }); }
  });
  app.post("/api/achievements/check", requireAuth, async (req, res) => {
    try {
      const events = req.body?.events || [], store = userDb(req), now = Date.now();
      if (!Array.isArray(events) || events.length > 100) return res.status(400).json({ error: "Некорректные события." });
      for (const e of events) {
        if (!e || !/^[a-f0-9-]{32,36}$/i.test(e.id || "") ||
            !["open", "audio_start", "chapter_end", "chapter_visit", "sleep_expired", "book_start", "book_finish"].includes(e.kind) ||
            typeof e.bookId !== "string" || !Number.isSafeInteger(e.at) || e.at < now - 30 * 86400000 || e.at > now + 120000) continue;
        const book = db.getBookById(e.bookId);
        if (book && canSeeBook(book, req.user)) {
          if (e.kind === "chapter_end") await recordRationalityChapter(store, book, e.chapterIndex, id => getChaptersPath(id, false));
          else recordEvent(store, { ...e, timezone: zoneFrom(e.timezone) }, book);
        }
      }
      const list = await achievementList(store, zoneFrom(req.body?.timezone));
      const ids = new Set(claimNotifications(store));
      res.setHeader("Cache-Control", "private, no-store");
      res.json({ notifications: list.filter(a => ids.has(a.id) && a.earned) });
    } catch { res.status(500).json({ error: "Не удалось проверить достижения." }); }
  });
  app.post("/api/stats/activity", requireAuth, (req, res) => {
    const items = req.body?.items;
    if (!Array.isArray(items) || items.length > 100) return res.status(400).json({ error: "Некорректная история." });
    const books = new Map(), valid = [], now = Date.now();
    for (const item of items) {
      if (!item || !/^[a-f0-9-]{32,36}$/i.test(item.id || "") ||
          typeof item.bookId !== "string" || !["read", "audio"].includes(item.mode) ||
          !Number.isSafeInteger(item.start) || !Number.isSafeInteger(item.end) ||
          item.start < now - 30 * 86400000 || item.end > now + 120000 ||
          item.end <= item.start || item.end - item.start > 60000 ||
          !Number.isSafeInteger(item.words) || item.words < 0 || item.words > 5000 ||
          !Number.isSafeInteger(item.chapters) || item.chapters < 0 || item.chapters > 10)
        return res.status(400).json({ error: "Некорректная запись активности." });
      if (!books.has(item.bookId)) books.set(item.bookId, db.getBookById(item.bookId));
      const book = books.get(item.bookId);
      if (!book || !canSeeBook(book, req.user)) continue;
      valid.push({ item, book });
    }
    const store = userDb(req);
    const insert = store.prepare("INSERT OR IGNORE INTO reading_activity VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
    store.exec("BEGIN");
    try {
      for (const { item: i, book: b } of valid) {
        const speed = Number.isFinite(i.speed) && i.speed >= 0.5 && i.speed <= 3 ? i.speed : 1;
        const voice = typeof i.voice === "string" ? i.voice.slice(0, 40) : "";
        insert.run(i.id, b.id, b.title, b.author || "", i.start, i.end, i.mode, i.words, i.chapters, speed, voice);
      }
      store.exec("COMMIT");
      res.json({ ok: true });
    } catch (error) {
      store.exec("ROLLBACK");
      res.status(500).json({ error: "Не удалось сохранить статистику." });
    }
  });
  app.get("/api/stats", requireAuth, (req, res) => {
    try {
      const year = String(req.query.year || "");
      if (year && !/^\d{4}$/.test(year)) return res.status(400).json({ error: "Некорректный год." });
      const result = statistics(userDb(req), String(req.query.timezone || "UTC").slice(0, 80), year, req.query.book || "");
      const offset = Math.max(0, Math.min(1000000, Number(req.query.offset) || 0));
      result.sessionCount = result.sessions.length;
      result.sessions = result.sessions.slice(offset, offset + 100);
      result.finishedBooks = [...db.getUserBookSummaries(db.findUserById(req.user.id)).values()]
        .filter(s => s.status === "finished").length;
      res.setHeader("Cache-Control", "private, no-store");
      res.json(result);
    } catch { res.status(500).json({ error: "Не удалось загрузить статистику." }); }
  });
  app.put("/api/stats/goals", requireAuth, (req, res) => {
    try { res.json(saveGoals(userDb(req), req.body)); }
    catch (error) { res.status(400).json({ error: error.message }); }
  });
}

module.exports = { registerStatisticsRoutes };
