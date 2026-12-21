const fs = require("node:fs/promises");

const definitions = [
  ["a01", "Первая страница", "Начать чтение первой книги.", "read", "✦", 1],
  ["a02", "Книжный червь", "Прочитать 10 книг.", "books", "▤", 10],
  ["a03", "Библиотекарь", "Прочитать 50 книг.", "books", "▥", 50],
  ["a04", "Железная воля", "Читать 7 дней подряд.", "streak", "◆", 7],
  ["a05", "Голос из книги", "Прослушать 10 часов озвучки.", "audioHours", "♫", 10],
  ["a06", "Вместо тысячи слов", "Прочитать миллион слов.", "words", "✎", 1000000],
  ["a07", "Асфиксия", "Прочитать хотя бы одну книгу Чака Паланика.", "palahniuk", "◈", 1, true],
  ["a08", "За гранью реальности", "Прочитать 5 фантастических книг.", "scifi", "✧", 5],
  ["a09", "Тёмные страницы", "Прочитать 3 книги ужасов.", "horror", "☾", 3, true],
  ["a10", "По ту сторону канона", "Прочитать 5 фанфиков.", "fanfic", "◇", 5],
  ["a11", "Эпический масштаб", "Прочитать книгу объёмом не менее миллиона слов.", "epic", "⬡", 1],
  ["s01", "I Hear Dead People", "Запустить озвучку между 03:33 и 03:34 по местному времени.", "nightAudio", "◉", 1, true],
  ["s02", "Полуночник", "Читать в полночь.", "midnight", "☽", 1, true],
  ["s03", "Ещё одна глава", "Читать 3 часа подряд за один сеанс.", "sessionHours", "◷", 3, true],
  ["s04", "Дежавю", "Повторно открыть прочитанную книгу.", "reread", "↺", 1, true],
  ["s05", "Ты правда сделала всё, что могла?", "Дочитать эпилог «Червя» Джона Маккрея.", "wormEpilogue", "☄", 1, true],
  ["s06", "Грязная? Кровь…", "Дочитать главу 23 «Вера в веру» из «Гарри Поттера и методов рационального мышления».", "rationalityBlood", "◈", 1, true],
  ["s07", "Не твоя вина", "Последние слова Гермионы Грейнджер. Дочитать главу 89 МРМ.", "rationalityHermione", "✧", 1, true],
  ["s08", "Петля времени", "Вернуться к одной главе пять раз за день.", "timeLoop", "↺", 1, true],
  ["a12", "Большой брат", "Прочитать «1984» Джорджа Оруэлла.", "orwell", "◉", 1, true],
  ["a13", "Одна нога тут, другая там", "Прочитать «Хоббита» Дж. Р. Р. Толкина.", "hobbit", "◇", 1, true],
  ["s09", "Сон в летнюю ночь", "Дождаться срабатывания таймера сна летом с 21:00 до 05:00.", "summerSleep", "☾", 1, true],
  ["a14", "Буквоед", "Прочитать книгу за один сеанс.", "oneSession", "✎", 1, true],
  ["a15", "Она круглая", "Прочитать любую книгу из «Плоского мира» Терри Пратчетта.", "discworld", "◎", 1, true],
  ["s10", "Гнездятся скорпионы под короной", "Прочитать «Макбета» Уильяма Шекспира.", "macbeth", "♛", 1, true],
  ["s11", "Ночь темна и полна ужасов", "Прочитать «Игру престолов», первую книгу «Песни льда и пламени».", "thrones", "☾", 1, true],
  ["a16", "Ты кто?", "Распознать одну книгу.", "recognized", "⌕", 1],
  ["a17", "Шелест страниц", "Прочитать 100 глав.", "chaptersRead", "▤", 100],
  ["a18", "Поля исписаны", "Оставить 25 заметок с комментариями.", "commentedNotes", "✎", 25],
  ["s12", "Думал, он будет с тобой весь день?", "Дочитать главу 6 «Гарри Поттера и философского камня».", "potterTrain", "▤", 1, true],
  ["s13", "Всегда", "Прочитать «Гарри Поттер и Дары Смерти».", "potterHallows", "✧", 1, true],
  ["s14", "Температура воспламенения", "Прочитать «451° по Фаренгейту» Рэя Брэдбери.", "fahrenheit", "♨", 1, true],
  ["s15", "Меньшее зло", "Прочитать «Последнее желание» Анджея Сапковского.", "witcherWish", "◇", 1, true],
  ["s16", "Элементарно", "Прочитать «Этюд в багровых тонах» Артура Конан Дойла.", "scarletStudy", "⌕", 1, true],
  ["s17", "Не отвечай!", "Прочитать «Задачу трёх тел» Лю Цысиня.", "threeBody", "◉", 1, true],
  ["s18", "Вечная жизнь Вселенной", "Прочитать всю трилогию «Воспоминания о прошлом Земли» Лю Цысиня.", "threeBodyTrilogy", "✧", 1, true],
  ["s20", "Критическая несовместимость ценностей", "Прочитать «Тройной контакт» Элиезера Юдковского.", "threeWorlds", "✦", 1, true],
  ["s21", "Светлячок", "Начать читать «Стража» Джона Маккрея.", "wardStart", "◇", 1, true],
  ["s22", "Розовый слон", "Прочитать «Кордицепс, или Больно все умные» Benedict_SC.", "pinkElephant", "◉", 1, true]
];
const norm = v => String(v || "").toLowerCase().replace(/ё/g, "е");
const bookName = v => norm(v).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const discworldTitles = [
  "The Colour of Magic", "The Light Fantastic", "Equal Rites", "Mort", "Sourcery", "Wyrd Sisters",
  "Pyramids", "Guards Guards", "Eric", "Moving Pictures", "Reaper Man", "Witches Abroad",
  "Small Gods", "Lords and Ladies", "Men at Arms", "Soul Music", "Interesting Times", "Maskerade",
  "Feet of Clay", "Hogfather", "Jingo", "The Last Continent", "Carpe Jugulum", "The Fifth Elephant",
  "The Truth", "Thief of Time", "The Last Hero", "The Amazing Maurice and His Educated Rodents",
  "Night Watch", "The Wee Free Men", "Monstrous Regiment", "A Hat Full of Sky", "Going Postal",
  "Thud", "Wintersmith", "Making Money", "Unseen Academicals", "I Shall Wear Midnight",
  "Snuff", "Raising Steam", "The Shepherd's Crown",
  "Цвет волшебства", "Безумная звезда", "Творцы заклинаний", "Мор ученик Смерти", "Посох и шляпа",
  "Вещие сестрички", "Пирамиды", "Стража стража", "Эрик", "Движущиеся картинки", "Роковая музыка",
  "Ведьмы за границей", "Мелкие боги", "Дамы и господа", "К оружию", "Интересные времена",
  "Маскарад", "Ноги из глины", "Санта Хрякус", "Патриот", "Последний континент",
  "Carpe Jugulum", "Пятый элефант", "Правда", "Похититель времени", "Последний герой",
  "Удивительный Морис и его ученые грызуны", "Ночная стража", "Маленький свободный народец",
  "Пехотная баллада", "Шляпа полная небес", "Опочтарение", "Бац", "Шапка полная неба",
  "Шмыг", "Делай деньги", "Незримые академики", "Я надену платье цвета полуночи",
  "Держи марку", "Поддай пару", "Пастушья корона", "Зимних дел мастер"
].map(bookName);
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
  else if (event.kind === "sleep_expired" && (local.hour >= 21 || local.hour < 5) &&
      Number(local.day.slice(5, 7)) >= 6 && Number(local.day.slice(5, 7)) <= 8) kind = "summerSleep";
  else if (event.kind === "chapter_visit" && Number.isSafeInteger(event.chapterIndex) &&
      event.chapterIndex >= 0 && event.chapterIndex < book.chaptersCount) kind = "visit:" + event.chapterIndex;
  else if (event.kind === "book_start") kind = "readingStart";
  else if (event.kind === "book_finish") kind = "readingFinish";
  if (kind) store.prepare("INSERT OR IGNORE INTO achievement_events VALUES (?, ?, ?, ?, ?)")
    .run(event.id, kind, book.id, event.at, event.timezone);
}
function recordBookEnd(store, book) {
  store.prepare("INSERT OR IGNORE INTO achievement_events VALUES (?, ?, ?, ?, ?)")
    .run("book-end:" + book.id, "bookEnd", book.id, Date.now(), "UTC");
}
function recordRecognition(store, book) {
  store.prepare("INSERT OR IGNORE INTO achievement_events VALUES (?, ?, ?, ?, ?)")
    .run("recognize:" + book.id, "recognized", book.id, Date.now(), "UTC");
}
function rationalityChapterTitle(title, number) {
  const value = String(title || "");
  const numbered = new RegExp("^\\s*(?:(?:глава|chapter)\\s*)?" + number + "(?:\\s|[.:)–—-]|$)", "iu");
  return numbered.test(value) || (number === 23 && /вера в веру|belief in belief/iu.test(value)) ||
    (number === 89 && /(?:цейтнот|time pressure).*?(?:часть\s*2|part\s*2|pt\.?\s*2)(?:\D|$)/iu.test(value));
}
async function recordRationalityChapter(store, book, chapterIndex, chapterPath) {
  const title = norm(book.title);
  const rationality = /(?:метод[а-я]* рационального мышления|methods of rationality|hpmor|мрм)/.test(title);
  const potter = /^(?:гарри поттер и философский камень|harry potter and (?:the )?(?:philosopher's|sorcerer's) stone)(?:\s*[:(—-].*)?$/.test(title);
  if ((!rationality && !potter) ||
      !Number.isSafeInteger(chapterIndex) || chapterIndex < 0) return;
  try {
    const chapters = JSON.parse(await fs.readFile(chapterPath(book.id), "utf8"));
    if (!Array.isArray(chapters)) return;
    if (potter && potterTrainChapter(chapters[chapterIndex]?.title)) {
      store.prepare("INSERT OR IGNORE INTO achievement_events VALUES (?, ?, ?, ?, ?)")
        .run("potterTrain:" + book.id, "potterTrain", book.id, Date.now(), "UTC");
    }
    if (!rationality) return;
    for (const [number, kind] of [[23, "rationalityBlood"], [89, "rationalityHermione"]]) {
      if (!rationalityChapterTitle(chapters[chapterIndex]?.title, number) ||
          chapters.some((ch, index) => index > chapterIndex && rationalityChapterTitle(ch.title, number))) continue;
      store.prepare("INSERT OR IGNORE INTO achievement_events VALUES (?, ?, ?, ?, ?)")
        .run(kind + ":" + book.id, kind, book.id, Date.now(), "UTC");
    }
  } catch (_) {}
}
function potterTrainChapter(title) {
  const value = norm(title);
  return /^\s*(?:(?:глава|chapter)\s*)?6(?:\s|[.:)–—-]|$)/u.test(value) ||
    /путешествие с платформы|поезд с платформы|journey from platform|the journey from platform/u.test(value);
}
function unionDuration(rows) {
  let total = 0, end = 0;
  for (const r of rows) {
    total += Math.max(0, r.ended_at - Math.max(r.started_at, end));
    end = Math.max(end, r.ended_at);
  }
  return total;
}
function singleReadingSession(start, finish, rows) {
  if (finish.at - start.at < 5000) return false;
  const active = rows.filter(r => r.mode === "read" && r.ended_at > start.at && r.started_at < finish.at);
  if (!active.length || active.some(r => r.book_id !== start.book_id)) return false;
  let covered = start.at;
  for (const row of active) {
    if (row.started_at - covered > 90000) return false;
    covered = Math.max(covered, row.ended_at);
  }
  return finish.at - covered <= 15000;
}
async function evaluate(store, lookup, chapterPath, timezone) {
  const rows = store.prepare("SELECT started_at, ended_at, mode, words, chapters, book_id FROM reading_activity ORDER BY started_at").all();
  const completed = store.prepare("SELECT * FROM reading_completions").all();
  const events = store.prepare("SELECT kind, book_id, at, timezone FROM achievement_events ORDER BY at").all();
  const endedBooks = new Set(events.filter(e => e.kind === "bookEnd").map(e => e.book_id));
  const cacheGet = store.prepare("SELECT words FROM achievement_lengths WHERE book_id=?");
  const cachePut = store.prepare("INSERT OR REPLACE INTO achievement_lengths VALUES (?, ?)");
  let palahniuk = 0, scifi = 0, horror = 0, fanfic = 0, epic = 0, wormEpilogue = 0;
  let orwell = 0, hobbit = 0, discworld = 0, macbeth = 0, thrones = 0;
  let potterHallows = 0, fahrenheit = 0, witcherWish = 0, scarletStudy = 0;
  const threeBodyVolumes = new Set();
  let threeWorlds = 0, wardStart = 0, pinkElephant = 0;
  for (const e of events) {
    if (e.kind !== "readingStart") continue;
    const book = lookup(e.book_id);
    if (book && /^(?:страж|ward)(?: |$)/.test(bookName(book.title)) &&
        /маккр|mccrae|wildbow|вайлдбоу/.test(norm(book.author))) wardStart = 1;
  }
  for (const c of completed) {
    const book = lookup(c.book_id);
    const author = norm(book?.author || c.author);
    const title = norm(book?.title || c.title).trim();
    const name = bookName(title);
    if (/^(?:тройной контакт|three worlds collide)(?: |$)/.test(name) &&
        /юдковск|yudkowsky/.test(author)) threeWorlds = 1;
    if (/^(?:страж|ward)(?: |$)/.test(name) && /маккр|mccrae|wildbow|вайлдбоу/.test(author)) wardStart = 1;
    if (/^(?:кордицепс(?: или больно все умные)?|cordyceps)(?: |$)/.test(name)) pinkElephant = 1;
    if (/цысин|cixin liu|liu cixin|liu ci xin/.test(author)) {
      if (/^(?:задача трех тел|the three body problem|three body problem)(?: |$)/.test(name)) threeBodyVolumes.add(1);
      if (/^(?:темный лес|the dark forest|dark forest)(?: |$)/.test(name)) threeBodyVolumes.add(2);
      if (/^(?:вечная жизнь смерти|death s end|deaths end)(?: |$)/.test(name)) threeBodyVolumes.add(3);
    }
    if (/^(?:гарри поттер и дары смерти|harry potter and the deathly hallows)(?: |$)/.test(name) && /роулинг|ролинг|rowling/.test(author)) potterHallows = 1;
    if (/^(?:451 (?:по )?фаренгейту|fahrenheit 451)(?: |$)/.test(name) && /брэдбери|бредбери|bradbury/.test(author)) fahrenheit = 1;
    if (/^(?:последнее желание|the last wish)(?: |$)/.test(name) && /сапковский|sapkowski/.test(author)) witcherWish = 1;
    if (/^(?:этюд в багровых тонах|a study in scarlet)(?: |$)/.test(name) && /дойл|doyle/.test(author)) scarletStudy = 1;
    if (/^(макбет|macbeth)(?: |$)/.test(name) && /шекспир|shakespeare/.test(author)) macbeth = 1;
    if (/(?:^| )(?:игра престолов|a game of thrones)(?: |$)/.test(name) &&
        /мартин|martin/.test(author)) thrones = 1;
    if (/^1984$/.test(bookName(title)) && /оруэлл|орвелл|orwell/.test(author)) orwell = 1;
    if (/^(?:хоббит|(?:the )?hobbit)(?:\s*[,:(—-].*)?$/.test(title) && /толкин|толкиен|tolkien/.test(author)) hobbit = 1;
    const series = norm(book?.series);
    if (/пратчетт?|pratchett/.test(author) && (/плоский мир|disc.?world/.test(series) ||
        discworldTitles.includes(bookName(title)) || discworldTitles.includes(bookName(title.split(/[:(]/)[0])))) discworld = 1;
    if (!wormEpilogue && endedBooks.has(c.book_id) && /^(червь|worm)(?:\s*[:(—-].*)?$/.test(title)) {
      try {
        const chapters = JSON.parse(await fs.readFile(chapterPath(c.book_id), "utf8"));
        const byAuthor = /маккр[еэй]|mccrae|wildbow|вайлдбоу/.test(author);
        const opening = Array.isArray(chapters) ? norm(chapters.slice(0, 12).map(ch => ch.text || "").join(" ")) : "";
        const byText = (/броктон|brockton/.test(opening) && /гледли|глэдли|gladly/.test(opening));
        if ((byAuthor || byText) && Array.isArray(chapters) && chapters.some(ch =>
          /(?:^|\s)(?:эпилог|epilogue)(?:\s|[:.\d]|$)/iu.test(String(ch.title || "")) ||
          /^\s*(?:эпилог|epilogue)(?:\s|[:.\d]|$)/iu.test(String(ch.text || "")))) wormEpilogue = 1;
      } catch (_) {}
    }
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
  let midnight = false, longest = 0, sessionStart = 0, sessionEnd = 0, sessionBook = "", words = 0, chaptersRead = 0;
  for (const r of rows) {
    if (r.mode !== "read") continue;
    words += r.words;
    chaptersRead += r.chapters || 0;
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
  const visits = new Map(), starts = new Map();
  let timeLoop = 0, oneSession = 0;
  for (const e of events) {
    if (e.kind.startsWith("visit:")) {
      const key = e.book_id + ":" + e.kind + ":" + localParts(e.at, e.timezone).day;
      const count = (visits.get(key) || 0) + 1;
      visits.set(key, count);
      if (count >= 6) timeLoop = 1;
    } else if (e.kind === "readingStart") starts.set(e.book_id, e);
    else if (e.kind === "readingFinish" && starts.has(e.book_id)) {
      if (singleReadingSession(starts.get(e.book_id), e, rows)) oneSession = 1;
      starts.delete(e.book_id);
    }
  }
  const values = { read: rows.length || kinds.has("open") || kinds.has("reread") ? 1 : 0,
    books: completed.length, streak: best, audioHours: unionDuration(rows.filter(r => r.mode === "audio")) / 3600000,
    words, palahniuk, scifi, horror, fanfic, epic, wormEpilogue, rationalityBlood: +kinds.has("rationalityBlood"),
    rationalityHermione: +kinds.has("rationalityHermione"), nightAudio: +kinds.has("nightAudio"),
    timeLoop, oneSession, orwell, hobbit, discworld, macbeth, thrones, recognized: +kinds.has("recognized"),
    potterTrain: +kinds.has("potterTrain"), potterHallows, fahrenheit, witcherWish, scarletStudy,
    threeBody: +threeBodyVolumes.has(1), threeBodyTrilogy: +(threeBodyVolumes.size === 3),
    threeWorlds, wardStart, pinkElephant,
    summerSleep: +kinds.has("summerSleep"),
    chaptersRead, commentedNotes: store.prepare(
      "SELECT (SELECT count(*) FROM annotations WHERE length(trim(comment, char(9,10,13,32))) > 0) + " +
      "(SELECT count(*) FROM bookmarks WHERE length(trim(comment, char(9,10,13,32))) > 0) AS total"
    ).get().total,
    midnight: +midnight, sessionHours: longest / 3600000, reread: +kinds.has("reread") };
  const grant = store.prepare("INSERT OR IGNORE INTO achievements (id, earned_at) VALUES (?, ?)");
  const now = Date.now();
  for (const [id, , , metric, , target] of definitions) if (values[metric] >= target) grant.run(id, now);
  const earned = new Map(store.prepare("SELECT id, earned_at FROM achievements").all().map(r => [r.id, r.earned_at]));
  return definitions.map(([id, title, description, metric, icon, target, hidden]) => {
    const at = earned.get(id);
    if (hidden && !at) return { id, title, icon, hidden: true, earned: false };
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
module.exports = { evaluate, recordEvent, recordBookEnd, recordRecognition, recordRationalityChapter, rationalityChapterTitle, claimNotifications };
