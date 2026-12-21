const DEFAULT_GOALS = { dailyMinutes: 30, weeklyDays: 5, yearlyBooks: 12, yearlyWords: 1000000 };

function goals(db) {
  try { return { ...DEFAULT_GOALS, ...JSON.parse(db.prepare("SELECT settings FROM reading_goals WHERE id=1").get().settings) }; }
  catch { return { ...DEFAULT_GOALS }; }
}

function saveGoals(db, input) {
  const limits = { dailyMinutes: [1, 1440], weeklyDays: [1, 7], yearlyBooks: [1, 10000], yearlyWords: [1, 1000000000] };
  const result = {};
  for (const [key, [min, max]] of Object.entries(limits)) {
    if (!Number.isSafeInteger(input?.[key]) || input[key] < min || input[key] > max)
      throw new Error("Проверьте значения целей.");
    result[key] = input[key];
  }
  db.prepare("INSERT INTO reading_goals VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET settings=excluded.settings")
    .run(JSON.stringify(result));
  return result;
}

function recordCompletion(db, book) {
  db.prepare("INSERT OR IGNORE INTO reading_completions VALUES (?, ?, ?, ?)")
    .run(book.id, book.title, book.author || "", Date.now());
}

function calendar(timezone) {
  let formatter;
  try {
    formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone || "UTC", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", hourCycle: "h23", weekday: "short",
    });
  } catch { return calendar("UTC"); }
  const cache = new Map();
  return ms => {
    const minute = Math.floor(ms / 60000);
    if (cache.has(minute)) return cache.get(minute);
    const parts = Object.fromEntries(formatter.formatToParts(ms).map(p => [p.type, p.value]));
    const value = { day: parts.year + "-" + parts.month + "-" + parts.day, hour: Number(parts.hour), weekday: parts.weekday };
    if (cache.size >= 100000) cache.clear();
    cache.set(minute, value);
    return value;
  };
}

function duration(rows) {
  const points = [];
  for (const r of rows) {
    points.push([r.started_at, 1, r.mode], [r.ended_at, -1, r.mode]);
  }
  points.sort((a, b) => a[0] - b[0]);
  let reading = 0, audio = 0, last = 0, readMs = 0, audioMs = 0;
  for (const [time, delta, mode] of points) {
    if (audio) audioMs += time - last;
    else if (reading) readMs += time - last;
    if (mode === "audio") audio += delta;
    else reading += delta;
    last = time;
  }
  return { readMs, audioMs, totalMs: readMs + audioMs };
}

function statistics(db, timezone, year, bookId) {
  const date = calendar(timezone);
  const rows = db.prepare("SELECT * FROM reading_activity ORDER BY started_at").all()
    .filter(r => !bookId || r.book_id === bookId);
  const completions = db.prepare("SELECT * FROM reading_completions").all()
    .filter(r => !bookId || r.book_id === bookId);
  const days = new Map(), books = new Map(), voices = new Map();
  const heat = Array.from({ length: 7 }, () => Array(24).fill(0));
  const week = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const dayEntry = key => {
    if (!days.has(key)) days.set(key, { day: key, rows: [], words: 0, chapters: 0 });
    return days.get(key);
  };
  for (const row of rows) {
    if (!books.has(row.book_id)) books.set(row.book_id, {
      id: row.book_id, title: row.title, author: row.author, rows: [], words: 0, chapters: 0,
      first: row.started_at, last: row.ended_at,
    });
    const book = books.get(row.book_id);
    book.rows.push(row);
    book.words += row.words;
    book.chapters += row.chapters;
    book.last = Math.max(book.last, row.ended_at);
    dayEntry(date(row.ended_at - 1).day).words += row.words;
    dayEntry(date(row.ended_at - 1).day).chapters += row.chapters;
    let start = row.started_at;
    while (start < row.ended_at) {
      const local = date(start);
      let end = Math.min(row.ended_at, Math.floor(start / 60000) * 60000 + 60000);
      if (date(end - 1).day !== local.day) {
        let lo = start + 1, hi = end;
        while (lo < hi) {
          const mid = Math.floor((lo + hi) / 2);
          if (date(mid).day === local.day) lo = mid + 1;
          else hi = mid;
        }
        end = lo;
      }
      dayEntry(local.day).rows.push({ ...row, started_at: start, ended_at: end });
      start = end;
    }
  }
  const allDays = [...days.values()].sort((a, b) => a.day.localeCompare(b.day));
  for (const day of allDays) Object.assign(day, duration(day.rows));
  const dayNumber = key => Math.floor(Date.parse(key + "T00:00:00Z") / 86400000);
  let bestStreak = 0, run = 0, previous = null;
  for (const day of allDays) {
    const n = dayNumber(day.day);
    run = previous === n - 1 ? run + 1 : 1;
    bestStreak = Math.max(bestStreak, run);
    previous = n;
  }
  const today = date(Date.now()).day;
  const streak = previous === dayNumber(today) || previous === dayNumber(today) - 1 ? run : 0;
  const selectedDays = allDays.filter(d => !year || d.day.startsWith(year + "-"));
  const selectedRows = rows.filter(r => !year || date(r.ended_at - 1).day.startsWith(year + "-"));
  const selectedParts = selectedDays.flatMap(d => d.rows);
  const totals = { ...duration(selectedParts), words: 0, chapters: 0, completed: 0, activeDays: selectedDays.length };
  for (const row of selectedRows) {
    totals.words += row.words;
    totals.chapters += row.chapters;
    if (row.mode === "audio") {
      const key = row.voice || "По умолчанию";
      const item = voices.get(key) || { voice: key, ms: 0, weightedSpeed: 0 };
      item.ms += row.ended_at - row.started_at;
      item.weightedSpeed += (row.ended_at - row.started_at) * row.speed;
      voices.set(key, item);
    }
  }
  const hours = new Map();
  for (const part of selectedParts) {
    const minute = Math.floor(part.started_at / 60000);
    if (!hours.has(minute)) hours.set(minute, []);
    hours.get(minute).push(part);
  }
  for (const [minute, parts] of hours) {
    const local = date(minute * 60000), weekday = week.indexOf(local.weekday);
    if (weekday >= 0) heat[weekday][local.hour] += duration(parts).totalMs;
  }
  totals.completed = completions.filter(c => !year || date(c.completed_at).day.startsWith(year + "-")).length;
  const yearCompleted = {};
  for (const c of completions) {
    const y = date(c.completed_at).day.slice(0, 4);
    yearCompleted[y] = (yearCompleted[y] || 0) + 1;
  }
  const selectedBooks = new Map();
  for (const part of selectedParts) {
    if (!selectedBooks.has(part.book_id)) selectedBooks.set(part.book_id, []);
    selectedBooks.get(part.book_id).push(part);
  }
  const bookStats = [...books.values()].map(b => {
    const filtered = b.rows.filter(r => !year || date(r.ended_at - 1).day.startsWith(year + "-"));
    const parts = selectedBooks.get(b.id) || [];
    const { rows: ignored, ...info } = b;
    return { ...info, ...duration(parts), words: filtered.reduce((n, r) => n + r.words, 0),
      chapters: filtered.reduce((n, r) => n + r.chapters, 0) };
  }).filter(b => b.totalMs > 0).sort((a, b) => b.totalMs - a.totalMs);
  const sessions = [];
  for (const row of selectedRows) {
    const last = sessions[sessions.length - 1];
    if (last && last.bookId === row.book_id && last.mode === row.mode && row.started_at <= last.end + 90000) {
      last.end = Math.max(last.end, row.ended_at);
      last.rows.push(row);
      last.words += row.words;
      last.chapters += row.chapters;
    } else sessions.push({ bookId: row.book_id, title: row.title, mode: row.mode,
      start: row.started_at, end: row.ended_at, words: row.words, chapters: row.chapters, rows: [row] });
  }
  const sessionList = sessions.reverse().map(({ rows: parts, ...s }) => ({ ...s, ...duration(parts) }));
  return {
    today, totals, streak, bestStreak, yearCompleted, goals: goals(db),
    days: selectedDays.map(({ rows: ignored, ...d }) => d),
    books: bookStats, sessions: sessionList, heat,
    voices: [...voices.values()].map(v => ({ voice: v.voice, ms: v.ms, speed: v.weightedSpeed / v.ms })),
    years: [...new Set(allDays.map(d => d.day.slice(0, 4)).concat(completions.map(c => date(c.completed_at).day.slice(0, 4))))].sort().reverse(),
  };
}

module.exports = { goals, saveGoals, recordCompletion, statistics };
