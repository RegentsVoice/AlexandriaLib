const fs = require("node:fs/promises");

const definitions = [
  ["a01", "Первая страница", "Начать чтение первой книги.", "read", "✦", 1],
  ["a02", "Книжный червь", "Прочитать 10 книг.", "books", "▤", 10],
  ["a03", "Библиотекарь", "Прочитать 50 книг.", "books", "▥", 50],
  ["a04", "Железная воля", "Читать 7 дней подряд.", "streak", "◆", 7],
  ["a05", "Голос из книги", "Прослушать 10 часов озвучки.", "audioHours", "♫", 10],
  ["a06", "Миллион слов", "Прочитать миллион слов.", "words", "✎", 1000000],
  ["a07", "Асфиксия", "Прочитать хотя бы одну книгу Чака Паланика.", "palahniuk", "◈", 1],
  ["a08", "За гранью реальности", "Прочитать 5 фантастических книг.", "scifi", "✧", 5],
  ["a09", "Тёмные страницы", "Прочитать 3 книги ужасов.", "horror", "☾", 3],
  ["a10", "По ту сторону канона", "Прочитать 5 фанфиков.", "fanfic", "◇", 5],
  ["a11", "Эпический масштаб", "Прочитать книгу объёмом не менее миллиона слов.", "epic", "⬡", 1],
  ["s01", "I Hear Dead People", "Запустить озвучку между 03:33 и 03:34 по местному времени.", "nightAudio", "◉", 1, true],
  ["s02", "Полуночник", "Читать в полночь.", "midnight", "☽", 1, true],
  ["s03", "Ещё одна глава", "Читать 3 часа подряд за один сеанс.", "sessionHours", "◷", 3, true],
  ["s04", "Дежавю", "Повторно открыть прочитанную книгу.", "reread", "↺", 1, true]
];
const norm = v => String(v || "").toLowerCase().replace(/ё/g, "е");
const formatters = new Map();
function localParts(time, zone) {
  try {
    const key = zone || "UTC";
    if (!formatters.has(key)) {
      if (formatters.size > 100) formatters.clear();
      formatters.set(key, new Intl.DateTimeFormat("en-CA", { timeZone: key, year: "numeric", month: "2-digit",
        day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }));
    }
    const parts = formatters.get(key).formatToParts(time);
    const p = Object.fromEntries(parts.map(x => [x.type, x.value]));
    return { day: p.year + "-" + p.month + "-" + p.day, hour: +p.hour, minute: +p.minute };
  } catch { return localParts(time, "UTC"); }
}
function recordEvent(store, event, book) {
  const local = localParts(event.at, event.timezone);
  let kind = "";
  if (event.kind === "open") {
    kind = "open";
    const completion = store.prepare("SELECT completed_at FROM reading_completions WHERE book_id=?").get(book.id);
    if (completion && completion.completed_at < event.at) kind = "reread";
  } else if (event.kind === "audio_start" && local.hour === 3 && local.minute === 33) kind = "nightAudio";
  if (kind) store.prepare("INSERT OR IGNORE INTO achievement_events VALUES (?, ?, ?, ?, ?)")
    .run(event.id, kind, book.id, event.at, event.timezone);
}
function unionDuration(rows) {
  let total = 0, end = 0;
  for (const r of rows) {
    total += Math.max(0, r.ended_at - Math.max(r.started_at, end));
    end = Math.max(end, r.ended_at);
  }
  return total;
}
async function evaluate(store, lookup, chapterPath, timezone) {
  const rows = store.prepare("SELECT started_at, ended_at, mode, words, book_id FROM reading_activity ORDER BY started_at").all();
  const completed = store.prepare("SELECT * FROM reading_completions").all();
  const events = store.prepare("SELECT kind FROM achievement_events").all();
  const cacheGet = store.prepare("SELECT words FROM achievement_lengths WHERE book_id=?");
  const cachePut = store.prepare("INSERT OR REPLACE INTO achievement_lengths VALUES (?, ?)");
  let palahniuk = 0, scifi = 0, horror = 0, fanfic = 0, epic = 0;
  for (const c of completed) {
    const book = lookup(c.book_id);
    const author = norm(book?.author || c.author);
    const catalog = book?.catalog || {};
    const tags = norm((catalog.genres || []).join(" "));
    if (/паланик|palahniuk/.test(author)) palahniuk++;
    if (/фантастик|science fiction|sci.?fi/.test(tags)) scifi++;
    if (/ужас|horror/.test(tags)) horror++;
    if (catalog.type === "fanfic" || /фанфик|fan.?fic/.test(tags)) fanfic++;
    let count = cacheGet.get(c.book_id)?.words;
    if (count == null && book) {
      try {
        const chapters = JSON.parse(await fs.readFile(chapterPath(c.book_id), "utf8"));
        if (Array.isArray(chapters)) {
          count = 0;
          const word = /[\p{L}\p{N}]+(?:[’'-][\p{L}\p{N}]+)*/gu;
          for (const chapter of chapters) {
            const text = String(chapter.text || "");
            word.lastIndex = 0;
            while (word.exec(text)) count++;
          }
          cachePut.run(c.book_id, count);
        }
      } catch (_) {}
    }
    if (count >= 1000000) epic++;
  }
  const days = new Set();
  let midnight = false, longest = 0, sessionStart = 0, sessionEnd = 0, sessionBook = "", words = 0;
  for (const r of rows) {
    if (r.mode !== "read") continue;
    words += r.words;
    const a = localParts(r.started_at, timezone), b = localParts(r.ended_at - 1, timezone);
    days.add(a.day); days.add(b.day);
    if ((a.hour === 0 && a.minute === 0) || (b.hour === 0 && b.minute === 0)) midnight = true;
    if (sessionBook !== r.book_id || r.started_at > sessionEnd + 90000) {
      sessionStart = r.started_at; sessionEnd = r.ended_at; sessionBook = r.book_id;
    } else sessionEnd = Math.max(sessionEnd, r.ended_at);
    longest = Math.max(longest, sessionEnd - sessionStart);
  }
  let streak = 0, best = 0, previous = null;
  for (const day of [...days].sort()) {
    const n = Math.floor(Date.parse(day + "T00:00:00Z") / 86400000);
    streak = previous === n - 1 ? streak + 1 : 1;
    best = Math.max(best, streak); previous = n;
  }
  const kinds = new Set(events.map(e => e.kind));
  const values = { read: rows.length || kinds.has("open") || kinds.has("reread") ? 1 : 0,
    books: completed.length, streak: best, audioHours: unionDuration(rows.filter(r => r.mode === "audio")) / 3600000,
    words, palahniuk, scifi, horror, fanfic, epic, nightAudio: +kinds.has("nightAudio"),
    midnight: +midnight, sessionHours: longest / 3600000, reread: +kinds.has("reread") };
  const grant = store.prepare("INSERT OR IGNORE INTO achievements (id, earned_at) VALUES (?, ?)");
  const now = Date.now();
  for (const [id, , , metric, , target] of definitions) if (values[metric] >= target) grant.run(id, now);
  const earned = new Map(store.prepare("SELECT id, earned_at FROM achievements").all().map(r => [r.id, r.earned_at]));
  return definitions.map(([id, title, description, metric, icon, target, hidden]) => {
    const at = earned.get(id);
    if (hidden && !at) return { id, hidden: true, earned: false };
    return { id, title, description, icon, hidden: !!hidden, earned: !!at, earnedAt: at || null,
      progress: Math.min(target, Math.floor(values[metric] || 0)), target };
  });
}
function claimNotifications(store) {
  store.exec("BEGIN IMMEDIATE");
  try {
    const pending = store.prepare("SELECT id FROM achievements WHERE notified_at IS NULL").all().map(r => r.id);
    const mark = store.prepare("UPDATE achievements SET notified_at=? WHERE id=? AND notified_at IS NULL");
    for (const id of pending) mark.run(Date.now(), id);
    store.exec("COMMIT");
    return pending;
  } catch (e) { store.exec("ROLLBACK"); throw e; }
}
module.exports = { evaluate, recordEvent, claimNotifications };
