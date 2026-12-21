const path = require("path");
const fs = require("fs");
const { DatabaseSync } = require("./lib/sqlite");

const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, "data");
const USERS_DB_DIR = path.join(DATA_DIR, "udb");
const CORE_NAME_FILE = path.join(DATA_DIR, "core.name");

let coreDb = null;
let coreDbPath = null;
const userDbCache = new Map();

function ensureDirs() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(USERS_DB_DIR)) fs.mkdirSync(USERS_DB_DIR, { recursive: true });
}

function random8() {
  return String(Math.floor(10000000 + Math.random() * 90000000));
}

function atomicWrite(filePath, data) {
  const tmp = filePath + ".tmp";
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, filePath);
}

function openDb(filePath) {
  const db = new DatabaseSync(filePath);
  db.exec("PRAGMA journal_mode = DELETE;");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("PRAGMA busy_timeout = 5000;");
  db.exec("PRAGMA synchronous = NORMAL;");
  return db;
}

function initCoreSchema(db) {
  db.exec("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);");
  db.exec("CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, salt TEXT NOT NULL, is_admin INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, db_name TEXT NOT NULL UNIQUE);");
  db.exec("CREATE TABLE IF NOT EXISTS sessions (sid TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires INTEGER NOT NULL, FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE);");
  db.exec("CREATE TABLE IF NOT EXISTS config (key TEXT PRIMARY KEY, value TEXT NOT NULL);");
  db.exec("CREATE TABLE IF NOT EXISTS books (id TEXT PRIMARY KEY, title TEXT NOT NULL, author TEXT DEFAULT '', format TEXT NOT NULL, filename TEXT, cover_file TEXT, added_at INTEGER NOT NULL, chapters_count INTEGER DEFAULT 0, page_count INTEGER DEFAULT 0, series TEXT DEFAULT '', year INTEGER, description TEXT DEFAULT '', is_private INTEGER NOT NULL DEFAULT 0, owner_id INTEGER, owner_name TEXT);");
  db.exec("CREATE INDEX IF NOT EXISTS idx_books_owner ON books(owner_id);");
  if (!db.prepare("PRAGMA table_info(books)").all().some(col => col.name === "catalog"))
    db.exec("ALTER TABLE books ADD COLUMN catalog TEXT NOT NULL DEFAULT '{}'");
  db.exec("CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);");
  db.exec("CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires);");
  db.exec("CREATE TABLE IF NOT EXISTS file_cleanup (id TEXT PRIMARY KEY, payload TEXT NOT NULL);");
  db.exec("CREATE TABLE IF NOT EXISTS shared_pronunciations (source TEXT PRIMARY KEY, spoken TEXT NOT NULL);");
}

function initUserSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS book_state (
      book_id TEXT PRIMARY KEY,
      progress REAL NOT NULL DEFAULT 0,
      chapter_index INTEGER NOT NULL DEFAULT 0,
      char_offset INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'queue',
      last_tts TEXT,
      updated_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS bookmarks (
      id TEXT PRIMARY KEY,
      book_id TEXT NOT NULL,
      chapter_index INTEGER NOT NULL,
      char_offset INTEGER NOT NULL,
      label TEXT DEFAULT '',
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_bm_book ON bookmarks(book_id);
    CREATE TABLE IF NOT EXISTS annotations (
      id TEXT PRIMARY KEY, book_id TEXT NOT NULL, chapter_index INTEGER NOT NULL,
      start_offset INTEGER NOT NULL, end_offset INTEGER NOT NULL, color TEXT NOT NULL,
      quote TEXT NOT NULL, comment TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_annotations_book ON annotations(book_id);
    CREATE TABLE IF NOT EXISTS pronunciations (
      book_id TEXT NOT NULL DEFAULT '', source TEXT NOT NULL, spoken TEXT NOT NULL,
      PRIMARY KEY (book_id, source)
    );
    CREATE TABLE IF NOT EXISTS pronunciation_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1), use_shared INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS reading_activity (
      id TEXT PRIMARY KEY, book_id TEXT NOT NULL, title TEXT NOT NULL, author TEXT NOT NULL DEFAULT '',
      started_at INTEGER NOT NULL, ended_at INTEGER NOT NULL, mode TEXT NOT NULL,
      words INTEGER NOT NULL DEFAULT 0, chapters INTEGER NOT NULL DEFAULT 0,
      speed REAL NOT NULL DEFAULT 1, voice TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_activity_time ON reading_activity(started_at);
    CREATE INDEX IF NOT EXISTS idx_activity_book ON reading_activity(book_id, started_at);
    CREATE TABLE IF NOT EXISTS reading_completions (
      book_id TEXT PRIMARY KEY, title TEXT NOT NULL, author TEXT NOT NULL DEFAULT '', completed_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS achievements (
      id TEXT PRIMARY KEY, earned_at INTEGER NOT NULL, notified_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS achievement_events (
      id TEXT PRIMARY KEY, kind TEXT NOT NULL, book_id TEXT NOT NULL, at INTEGER NOT NULL, timezone TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS achievement_lengths (
      book_id TEXT PRIMARY KEY, words INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS reading_goals (
      id INTEGER PRIMARY KEY CHECK (id = 1), settings TEXT NOT NULL
    );
  `);
  const ensureColumn = (table, name, definition) => {
    if (!db.prepare("PRAGMA table_info(" + table + ")").all().some(column => column.name === name))
      db.exec("ALTER TABLE " + table + " ADD COLUMN " + name + " " + definition);
  };
  ensureColumn("bookmarks", "icon", "TEXT NOT NULL DEFAULT 'bookmark'");
  ensureColumn("bookmarks", "color", "TEXT NOT NULL DEFAULT 'yellow'");
  ensureColumn("bookmarks", "comment", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("annotations", "icon", "TEXT NOT NULL DEFAULT 'bookmark'");
}

function getCoreDbPath() {
  ensureDirs();
  if (coreDbPath) return coreDbPath;
  if (fs.existsSync(CORE_NAME_FILE)) {
    const name = fs.readFileSync(CORE_NAME_FILE, "utf8").trim();
    if (/^\d{8}$/.test(name)) {
      coreDbPath = path.join(DATA_DIR, `c${name}.sqlite`);
      return coreDbPath;
    }
  }
  const name = random8();
  atomicWrite(CORE_NAME_FILE, name);
  coreDbPath = path.join(DATA_DIR, `c${name}.sqlite`);
  return coreDbPath;
}

function getCore() {
  if (coreDb) return coreDb;
  const p = getCoreDbPath();
  const isNew = !fs.existsSync(p);
  coreDb = openDb(p);
  initCoreSchema(coreDb);
  coreDb.exec(`INSERT OR IGNORE INTO meta (key, value)
    SELECT 'user_id_high_water', CAST(MAX(n) AS TEXT) FROM (
      SELECT COALESCE(MAX(id), 0) AS n FROM users
      UNION ALL SELECT COALESCE(MAX(owner_id), 0) AS n FROM books
    )`);
  if (isNew) {
    coreDb.prepare("INSERT OR IGNORE INTO config (key, value) VALUES (?, ?)").run("localhostOnly", process.env.ALEXANDRIA_DEFAULT_LOCALHOST_ONLY === "0" ? "0" : "1");
    coreDb.prepare("INSERT OR IGNORE INTO config (key, value) VALUES (?, ?)").run("registrationDisabled", "0");
  }
  return coreDb;
}

function userDbPath(dbName) {
  return path.join(USERS_DB_DIR, `u${dbName}.sqlite`);
}

function getUserDb(dbName) {
  if (!dbName || !/^\d{8}$/.test(dbName)) throw new Error("invalid user db name");
  if (userDbCache.has(dbName)) return userDbCache.get(dbName);
  const p = userDbPath(dbName);
  const isNew = !fs.existsSync(p);
  const db = openDb(p);
  initUserSchema(db);
  userDbCache.set(dbName, db);
  return db;
}

function closeUserDb(dbName) {
  const db = userDbCache.get(dbName);
  if (db) {
    try { db.close(); } catch (_) {}
    userDbCache.delete(dbName);
  }
}

function closeAll() {
  for (const [name, db] of userDbCache) {
    try { db.close(); } catch (_) {}
  }
  userDbCache.clear();
  if (coreDb) {
    try { coreDb.close(); } catch (_) {}
    coreDb = null;
  }
}

function loadAccessConfig() {
  const db = getCore();
  const rows = db.prepare("SELECT key, value FROM config").all();
  const cfg = { localhostOnly: true, registrationDisabled: false };
  for (const r of rows) {
    if (r.key === "localhostOnly") cfg.localhostOnly = r.value !== "0";
    if (r.key === "registrationDisabled") cfg.registrationDisabled = r.value === "1";
  }
  return cfg;
}

function saveAccessConfig(cfg) {
  const db = getCore();
  const stmt = db.prepare("INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)");
  stmt.run("localhostOnly", cfg.localhostOnly !== false ? "1" : "0");
  stmt.run("registrationDisabled", cfg.registrationDisabled ? "1" : "0");
  return loadAccessConfig();
}

function loadUsers() {
  const db = getCore();
  return db.prepare("SELECT id, username, password_hash AS passwordHash, salt, is_admin AS isAdmin, created_at AS createdAt, db_name AS dbName FROM users ORDER BY id").all().map((u) => ({
    id: u.id,
    username: u.username,
    passwordHash: u.passwordHash,
    salt: u.salt,
    isAdmin: !!u.isAdmin,
    createdAt: u.createdAt,
    dbName: u.dbName,
  }));
}

function findUserByUsername(username) {
  const name = String(username || "").trim().toLowerCase();
  const db = getCore();
  const u = db.prepare("SELECT id, username, password_hash AS passwordHash, salt, is_admin AS isAdmin, created_at AS createdAt, db_name AS dbName FROM users WHERE lower(username) = ?").get(name);
  if (!u) return null;
  return {
    id: u.id,
    username: u.username,
    passwordHash: u.passwordHash,
    salt: u.salt,
    isAdmin: !!u.isAdmin,
    createdAt: u.createdAt,
    dbName: u.dbName,
  };
}

function findUserById(id) {
  const db = getCore();
  const u = db.prepare("SELECT id, username, password_hash AS passwordHash, salt, is_admin AS isAdmin, created_at AS createdAt, db_name AS dbName FROM users WHERE id = ?").get(id);
  if (!u) return null;
  return {
    id: u.id,
    username: u.username,
    passwordHash: u.passwordHash,
    salt: u.salt,
    isAdmin: !!u.isAdmin,
    createdAt: u.createdAt,
    dbName: u.dbName,
  };
}

function createUser({ username, passwordHash, salt, isAdmin }) {
  const db = getCore();
  let dbName;
  do { dbName = random8(); } while (db.prepare("SELECT 1 FROM users WHERE db_name = ?").get(dbName) || fs.existsSync(userDbPath(dbName)));
  let id;
  db.exec("BEGIN IMMEDIATE");
  try {
    const saved = Number(db.prepare("SELECT value FROM meta WHERE key = 'user_id_high_water'").get().value);
    const max = db.prepare("SELECT COALESCE(MAX(id), 0) AS m FROM users").get().m;
    const ownerMax = db.prepare("SELECT COALESCE(MAX(owner_id), 0) AS m FROM books").get().m;
    id = Math.max(saved, max, ownerMax) + 1;
    db.prepare("UPDATE meta SET value = ? WHERE key = 'user_id_high_water'").run(String(id));
    db.prepare(
      "INSERT INTO users (id, username, password_hash, salt, is_admin, created_at, db_name) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).run(id, username, passwordHash, salt, isAdmin ? 1 : 0, Date.now(), dbName);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  getUserDb(dbName);
  return findUserById(id);
}

function updateUserPassword(id, passwordHash, salt) {
  const db = getCore();
  db.prepare("UPDATE users SET password_hash = ?, salt = ? WHERE id = ?").run(passwordHash, salt, id);
}

function setUserAdmin(id, isAdmin) {
  const db = getCore();
  db.prepare("UPDATE users SET is_admin = ? WHERE id = ?").run(isAdmin ? 1 : 0, id);
  return findUserById(id);
}

function deleteUser(id) {
  const user = findUserById(id);
  if (!user) return false;
  const db = getCore();
  const books = loadBooks().filter(book => book.ownerId === id);
  db.exec("BEGIN IMMEDIATE");
  try {
    const queue = db.prepare("INSERT OR REPLACE INTO file_cleanup (id, payload) VALUES (?, ?)");
    for (const book of books) queue.run("book:" + book.id, JSON.stringify({ type: "book", book }));
    queue.run("user:" + user.dbName, JSON.stringify({ type: "user", dbName: user.dbName, userId: id }));
    db.prepare("DELETE FROM books WHERE owner_id = ?").run(id);
    db.prepare("DELETE FROM sessions WHERE user_id = ?").run(id);
    db.prepare("DELETE FROM users WHERE id = ?").run(id);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  closeUserDb(user.dbName);
  processFileCleanup();
  return true;
}


function processFileCleanup() {
  const db = getCore();
  const booksRoot = path.join(ROOT, "books");
  const rows = db.prepare("SELECT id, payload FROM file_cleanup").all();
  for (const row of rows) {
    try {
      const item = JSON.parse(row.payload);
      if (item.type === "user" && /^\d{8}$/.test(item.dbName)) {
        const base = userDbPath(item.dbName);
        for (const suffix of ["", "-wal", "-shm", "-journal"]) fs.rmSync(base + suffix, { force: true });
        const cache = path.join(ROOT, "python", "cache");
        if (Number.isSafeInteger(item.userId) && item.userId > 0 && fs.existsSync(cache)) {
          for (const name of fs.readdirSync(cache)) {
            if (name.startsWith("u" + item.userId + "-") && /^u\d+-[a-f0-9]{64}\.wav$/.test(name))
              fs.rmSync(path.join(cache, name), { force: true });
          }
        }
      } else if (item.type === "book" && /^[a-zA-Z0-9_-]+$/.test(item.book?.id || "")) {
        fs.rmSync(path.join(booksRoot, item.book.id), { recursive: true, force: true });
        for (const name of [item.book.filename, item.book.coverFile, item.book.id + ".chapters.json"]) {
          if (name && path.basename(name) === name && !/[\\/]/.test(name))
            fs.rmSync(path.join(booksRoot, name), { force: true });
        }
      } else continue;
      db.prepare("DELETE FROM file_cleanup WHERE id = ?").run(row.id);
    } catch (error) {
      console.error("Очистка файлов будет повторена:", row.id, error.message);
    }
  }
}

function loadSessions() {
  const db = getCore();
  const now = Date.now();
  db.prepare("DELETE FROM sessions WHERE expires <= ?").run(now);
  const rows = db.prepare("SELECT sid, user_id AS userId, expires FROM sessions WHERE expires > ?").all(now);
  const map = new Map();
  for (const r of rows) {
    map.set(r.sid, { userId: r.userId, expires: r.expires });
  }
  return map;
}

function saveSession(sid, userId, expires) {
  const db = getCore();
  db.prepare("INSERT OR REPLACE INTO sessions (sid, user_id, expires) VALUES (?, ?, ?)").run(sid, userId, expires);
}

function deleteSession(sid) {
  const db = getCore();
  db.prepare("DELETE FROM sessions WHERE sid = ?").run(sid);
}

function deleteSessionsForUser(userId) {
  const db = getCore();
  db.prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
}

function parseCatalog(value) {
  try { return JSON.parse(value || "{}"); } catch { return {}; }
}

function loadBooks() {
  const db = getCore();
  return db.prepare(`
    SELECT id, title, author, format, filename, cover_file AS coverFile,
           added_at AS addedAt, chapters_count AS chaptersCount, page_count AS pageCount,
           series, year, description, catalog, is_private AS isPrivate, owner_id AS ownerId, owner_name AS ownerName
    FROM books ORDER BY added_at DESC
  `).all().map((b) => ({
    id: b.id,
    title: b.title,
    author: b.author || "",
    format: b.format,
    filename: b.filename || null,
    coverFile: b.coverFile || null,
    addedAt: b.addedAt,
    chaptersCount: b.chaptersCount || 0,
    pageCount: b.pageCount || 0,
    series: b.series || "",
    year: b.year != null ? b.year : null,
    description: b.description || "",
    catalog: parseCatalog(b.catalog),
    isPrivate: !!b.isPrivate,
    ownerId: b.ownerId != null ? b.ownerId : null,
    ownerName: b.ownerName || null,
  }));
}

function getBookById(id) {
  const db = getCore();
  const b = db.prepare(`
    SELECT id, title, author, format, filename, cover_file AS coverFile,
           added_at AS addedAt, chapters_count AS chaptersCount, page_count AS pageCount,
           series, year, description, catalog, is_private AS isPrivate, owner_id AS ownerId, owner_name AS ownerName
    FROM books WHERE id = ?
  `).get(id);
  if (!b) return null;
  return {
    id: b.id,
    title: b.title,
    author: b.author || "",
    format: b.format,
    filename: b.filename || null,
    coverFile: b.coverFile || null,
    addedAt: b.addedAt,
    chaptersCount: b.chaptersCount || 0,
    pageCount: b.pageCount || 0,
    series: b.series || "",
    year: b.year != null ? b.year : null,
    description: b.description || "",
    catalog: parseCatalog(b.catalog),
    isPrivate: !!b.isPrivate,
    ownerId: b.ownerId != null ? b.ownerId : null,
    ownerName: b.ownerName || null,
  };
}

function insertBook(book) {
  const db = getCore();
  db.prepare(`
    INSERT INTO books (
      id, title, author, format, filename, cover_file, added_at,
      chapters_count, page_count, series, year, description, is_private, owner_id, owner_name
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    book.id,
    book.title,
    book.author || "",
    book.format,
    book.filename || null,
    book.coverFile || null,
    book.addedAt || Date.now(),
    book.chaptersCount || 0,
    book.pageCount || 0,
    book.series || "",
    book.year != null ? book.year : null,
    book.description || "",
    book.isPrivate ? 1 : 0,
    book.ownerId != null ? book.ownerId : null,
    book.ownerName || null
  );
  return getBookById(book.id);
}

function updateBook(id, fields) {
  const allowed = {
    title: "title",
    author: "author",
    series: "series",
    year: "year",
    description: "description",
    catalog: "catalog",
    isPrivate: "is_private",
    chaptersCount: "chapters_count",
    pageCount: "page_count",
    coverFile: "cover_file",
    filename: "filename",
  };
  const sets = [];
  const vals = [];
  for (const [k, col] of Object.entries(allowed)) {
    if (fields[k] !== undefined) {
      sets.push(`${col} = ?`);
      if (k === "catalog") vals.push(JSON.stringify(fields[k]));
      else if (k === "isPrivate") vals.push(fields[k] ? 1 : 0);
      else vals.push(fields[k]);
    }
  }
  if (!sets.length) return getBookById(id);
  vals.push(id);
  const db = getCore();
  db.prepare(`UPDATE books SET ${sets.join(", ")} WHERE id = ?`).run(...vals);
  return getBookById(id);
}

function deleteBook(id) {
  const db = getCore();
  const book = getBookById(id);
  const owner = book?.ownerId != null ? findUserById(book.ownerId) : null;
  if (owner) {
    const userDb = getUserDb(owner.dbName);
    userDb.exec("BEGIN IMMEDIATE");
    try {
      userDb.prepare("DELETE FROM bookmarks WHERE book_id = ?").run(id);
      userDb.prepare("DELETE FROM annotations WHERE book_id = ?").run(id);
      userDb.prepare("DELETE FROM pronunciations WHERE book_id = ?").run(id);
      userDb.prepare("DELETE FROM book_state WHERE book_id = ?").run(id);
      userDb.exec("COMMIT");
    } catch (error) { userDb.exec("ROLLBACK"); throw error; }
  }
  db.prepare("DELETE FROM books WHERE id = ?").run(id);
}

function getUserBookSummaries(user) {
  const states = new Map();
  if (!user?.dbName) return states;
  const db = getUserDb(user.dbName);
  for (const row of db.prepare("SELECT book_id AS id, progress, chapter_index AS chapterIndex, char_offset AS charOffset, status, last_tts AS lastTts FROM book_state").all()) {
    let lastTts = null;
    try { if (row.lastTts) lastTts = JSON.parse(row.lastTts); } catch (_) {}
    states.set(row.id, { ...row, lastTts, bookmarks: [] });
  }
  return states;
}

function getUserBookState(user, bookId) {
  if (!user || !user.dbName) {
    return {
      progress: 0,
      chapterIndex: 0,
      charOffset: 0,
      status: "queue",
      bookmarks: [],
      lastTts: null,
    };
  }
  const db = getUserDb(user.dbName);
  const st = db.prepare(
    "SELECT progress, chapter_index AS chapterIndex, char_offset AS charOffset, status, last_tts AS lastTts, updated_at AS positionVersion FROM book_state WHERE book_id = ?"
  ).get(bookId);
  const bookmarks = db.prepare(
    "SELECT id, book_id AS bookId, chapter_index AS chapterIndex, char_offset AS charOffset, label, icon, color, comment, created_at AS createdAt FROM bookmarks WHERE book_id = ? ORDER BY created_at DESC"
  ).all(bookId);
  if (!st) {
    return {
      progress: 0,
      chapterIndex: 0,
      charOffset: 0,
      status: "queue",
      bookmarks: bookmarks || [],
      lastTts: null,
    };
  }
  return {
    positionVersion: st.positionVersion || 0,
    progress: st.progress || 0,
    chapterIndex: st.chapterIndex || 0,
    charOffset: st.charOffset || 0,
    status: st.status || "queue",
    bookmarks: bookmarks || [],
    lastTts: st.lastTts ? (() => { try { return JSON.parse(st.lastTts); } catch { return null; } })() : null,
  };
}

function setUserBookState(user, bookId, state) {
  if (!user || !user.dbName) return;
  const db = getUserDb(user.dbName);
  const lastTts = state.lastTts != null ? JSON.stringify(state.lastTts) : null;
  db.prepare(`
    INSERT INTO book_state (book_id, progress, chapter_index, char_offset, status, last_tts, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(book_id) DO UPDATE SET
      progress = excluded.progress,
      chapter_index = excluded.chapter_index,
      char_offset = excluded.char_offset,
      status = excluded.status,
      last_tts = excluded.last_tts,
      updated_at = MAX(COALESCE(book_state.updated_at, 0) + 1, excluded.updated_at)
  `).run(
    bookId,
    state.progress != null ? state.progress : 0,
    state.chapterIndex != null ? state.chapterIndex : 0,
    state.charOffset != null ? state.charOffset : 0,
    state.status || "queue",
    lastTts,
    Date.now()
  );
}

function addBookmark(user, bookId, bm) {
  if (!user || !user.dbName) return null;
  const db = getUserDb(user.dbName);
  db.prepare(
    "INSERT INTO bookmarks (id, book_id, chapter_index, char_offset, label, icon, color, comment, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).run(bm.id, bookId, bm.chapterIndex, bm.charOffset, bm.label || "", bm.icon || "bookmark",
    bm.color || "yellow", bm.comment || "", bm.createdAt || Date.now());
  return bm;
}

function deleteBookmark(user, bookId, bmId) {
  if (!user || !user.dbName) return false;
  const db = getUserDb(user.dbName);
  db.prepare("DELETE FROM bookmarks WHERE id = ? AND book_id = ?").run(bmId, bookId);
  return true;
}
function updateBookmark(user, bookId, id, label, icon, color, comment) {
  if (!user?.dbName) return 0;
  return getUserDb(user.dbName).prepare(
    "UPDATE bookmarks SET label = ?, icon = ?, color = ?, comment = ? WHERE book_id = ? AND id = ?"
  ).run(label, icon, color, comment, bookId, id).changes;
}

function listAnnotations(user, bookId) {
  if (!user?.dbName) return [];
  const db = getUserDb(user.dbName);
  const notes = db.prepare(`SELECT id, chapter_index AS chapterIndex,
    start_offset AS start, end_offset AS end, color, icon, quote, comment, created_at AS createdAt
    FROM annotations WHERE book_id = ? ORDER BY chapter_index, start_offset`).all(bookId);
  let update;
  for (const note of notes) {
    const quote = note.quote.trimEnd();
    if (!quote.trim() || quote === note.quote) continue;
    update ||= db.prepare("UPDATE annotations SET quote = ?, end_offset = ? WHERE book_id = ? AND id = ?");
    note.quote = quote;
    note.end = note.start + quote.length;
    update.run(quote, note.end, bookId, note.id);
  }

  return notes.filter(note => note.quote.trim().length > 0);
}
function addAnnotation(user, bookId, a) {
  getUserDb(user.dbName).prepare(`INSERT INTO annotations
    (id, book_id, chapter_index, start_offset, end_offset, color, icon, quote, comment, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(a.id, bookId, a.chapterIndex, a.start, a.end,
      a.color, a.icon || "bookmark", a.quote, a.comment, a.createdAt);
}
function updateAnnotation(user, bookId, id, color, comment, icon = null) {
  return getUserDb(user.dbName).prepare("UPDATE annotations SET color = ?, comment = ?, icon = COALESCE(?, icon) WHERE book_id = ? AND id = ?")
    .run(color, comment, icon, bookId, id).changes;
}
function deleteAnnotation(user, bookId, id) {
  return getUserDb(user.dbName).prepare("DELETE FROM annotations WHERE book_id = ? AND id = ?").run(bookId, id).changes;
}

function migrateFromJson() {
  ensureDirs();
  const usersFile = path.join(DATA_DIR, "users.json");
  const configFile = path.join(DATA_DIR, "config.json");
  const sessionsFile = path.join(DATA_DIR, "sessions.json");
  const libraryFile = path.join(ROOT, "books", "library.json");

  const db = getCore();
  const userCount = db.prepare("SELECT COUNT(*) AS c FROM users").get();
  if (userCount && userCount.c > 0) return { migrated: false, reason: "already has users" };

  let migratedUsers = 0;
  let migratedBooks = 0;
  let migratedStates = 0;

  if (fs.existsSync(configFile)) {
    try {
      const raw = JSON.parse(fs.readFileSync(configFile, "utf8"));
      saveAccessConfig({
        localhostOnly: raw.localhostOnly !== false,
        registrationDisabled: !!raw.registrationDisabled,
      });
    } catch (_) {}
  }

  const oldUsers = [];
  if (fs.existsSync(usersFile)) {
    try {
      const arr = JSON.parse(fs.readFileSync(usersFile, "utf8"));
      if (Array.isArray(arr)) oldUsers.push(...arr);
    } catch (_) {}
  }

  const idToUser = new Map();
  for (const u of oldUsers) {
    const dbName = random8();
    const id = u.id;
    db.prepare(
      "INSERT OR IGNORE INTO users (id, username, password_hash, salt, is_admin, created_at, db_name) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).run(id, u.username, u.passwordHash, u.salt, u.isAdmin ? 1 : 0, u.createdAt || Date.now(), dbName);
    const created = findUserById(id);
    if (created) {
      idToUser.set(id, created);
      getUserDb(created.dbName);
      migratedUsers++;
    }
  }

  if (fs.existsSync(sessionsFile)) {
    try {
      const raw = JSON.parse(fs.readFileSync(sessionsFile, "utf8"));
      const now = Date.now();
      for (const [sid, s] of Object.entries(raw || {})) {
        if (s && s.userId != null && s.expires > now) {
          saveSession(sid, s.userId, s.expires);
        }
      }
    } catch (_) {}
  }

  if (fs.existsSync(libraryFile)) {
    try {
      const lib = JSON.parse(fs.readFileSync(libraryFile, "utf8"));
      if (Array.isArray(lib)) {
        for (const b of lib) {
          insertBook({
            id: b.id,
            title: b.title || "Без названия",
            author: b.author || "",
            format: b.format || "txt",
            filename: b.filename || null,
            coverFile: b.coverFile || null,
            addedAt: b.addedAt || Date.now(),
            chaptersCount: b.chaptersCount || 0,
            pageCount: b.pageCount || 0,
            series: b.series || "",
            year: b.year != null ? b.year : null,
            description: b.description || "",
            isPrivate: !!b.isPrivate,
            ownerId: b.ownerId != null ? b.ownerId : null,
            ownerName: b.ownerName || null,
          });
          migratedBooks++;

          if (b.userState && typeof b.userState === "object") {
            for (const [uid, st] of Object.entries(b.userState)) {
              const user = idToUser.get(Number(uid)) || findUserById(Number(uid));
              if (!user) continue;
              setUserBookState(user, b.id, {
                progress: st.progress || 0,
                chapterIndex: st.chapterIndex || 0,
                charOffset: st.charOffset || 0,
                status: st.status || "queue",
                lastTts: st.lastTts || null,
              });
              if (Array.isArray(st.bookmarks)) {
                for (const bm of st.bookmarks) {
                  if (bm && bm.id) {
                    addBookmark(user, b.id, {
                      id: bm.id,
                      chapterIndex: bm.chapterIndex || 0,
                      charOffset: bm.charOffset || 0,
                      label: bm.label || "",
                      createdAt: bm.createdAt || Date.now(),
                    });
                  }
                }
              }
              migratedStates++;
            }
          }
        }
      }
    } catch (_) {}
  }

  try {
    if (fs.existsSync(usersFile)) fs.renameSync(usersFile, usersFile + ".migrated");
    if (fs.existsSync(configFile)) fs.renameSync(configFile, configFile + ".migrated");
    if (fs.existsSync(sessionsFile)) fs.renameSync(sessionsFile, sessionsFile + ".migrated");
    if (fs.existsSync(libraryFile)) fs.renameSync(libraryFile, libraryFile + ".migrated");
  } catch (_) {}

  return { migrated: true, migratedUsers, migratedBooks, migratedStates };
}

function listDbFiles() {
  ensureDirs();
  const files = [];
  const core = getCoreDbPath();
  if (fs.existsSync(core)) files.push(core);
  if (fs.existsSync(CORE_NAME_FILE)) files.push(CORE_NAME_FILE);
  if (fs.existsSync(USERS_DB_DIR)) {
    for (const name of fs.readdirSync(USERS_DB_DIR)) {
      if (name.endsWith(".sqlite") || name.endsWith(".sqlite-wal") || name.endsWith(".sqlite-shm")) {
        files.push(path.join(USERS_DB_DIR, name));
      }
    }
  }
  return files;
}


function getBooksByOwner(ownerId, ownerName) {
  const all = loadBooks();
  const id = ownerId != null ? Number(ownerId) : null;
  const name = ownerName ? String(ownerName).toLowerCase() : "";
  return all.filter((b) => {
    if (b.ownerId != null && b.ownerId !== "" && !Number.isNaN(Number(b.ownerId))) {
      return Number(b.ownerId) === id;
    }
    if (name && b.ownerName && String(b.ownerName).toLowerCase() === name) return true;
    if ((b.ownerId == null || b.ownerId === "") && id === 1) return true;
    return false;
  });
}

module.exports = {
  getCore,
  getUserDb,
  closeAll,
  loadAccessConfig,
  saveAccessConfig,
  loadUsers,
  findUserByUsername,
  findUserById,
  createUser,
  updateUserPassword,
  setUserAdmin,
  deleteUser,
  processFileCleanup,
  loadSessions,
  saveSession,
  deleteSession,
  deleteSessionsForUser,
  loadBooks,
  getBooksByOwner,
  getBookById,
  insertBook,
  updateBook,
  deleteBook,
  getUserBookState,
  getUserBookSummaries,
  setUserBookState,
  addBookmark, updateBookmark,
  deleteBookmark,
  listAnnotations, addAnnotation, updateAnnotation, deleteAnnotation,
  migrateFromJson,
  listDbFiles,
  random8,
};
