const path = require("path");
const fs = require("fs");
const multer = require("multer");
const { v4: uuidv4 } = require("uuid");
const db = require("../db");
const { icons: bookmarkIcons, colors: bookmarkColors } = require("../public/js/bookmark-style");
const validBookmarkStyle = (icon, color) => Object.hasOwn(bookmarkIcons, icon) && Object.hasOwn(bookmarkColors, color);
const {
  requireAuth,
  canSeeBook,
  canEditBook,
} = require("../auth");
const { BOOKS_DIR } = require("../lib/config");
const { log, exists, ensureDir, decodeOriginalName } = require("../lib/utils");
const { removeGeneratedTitles } = require("../lib/parsers");
const { findDuplicate } = require("../lib/book-duplicates");
const { validReadingPosition } = require("../lib/reading-position");
const { recordCompletion } = require("../lib/reading-stats");
const { recordBookEnd, recordRecognition } = require("../lib/achievements");
const { fileMetadata, validateCatalog, recognize, catalogCover } = require("../lib/book-catalog");
const { ensureChapterStore, readChapter } = require("../lib/chapter-store");
const { searchChapters } = require("../lib/chapter-search");
const {
  publicBookForUser,
  removeBookFiles,
  getBookPath,
  getChaptersPath,
  getCoverPath,
  bookDir,
  estimatePageCount,
  parseBook,
  parseEpubAsync,
  extractFb2Cover,
} = require("../lib/books");

const sourceTitlesCache = new Map();
const preparingSources = new Map();

async function prepareChapterStore(book) {
  let source = getChaptersPath(book.id, false);
  if (!exists(source)) {
    if (!preparingSources.has(book.id)) {
      const task = (async () => {
        const file = getBookPath(book);
        const parsed = book.format === "epub" ? await parseEpubAsync(file, book.filename)
          : parseBook(file, book.filename, book.format);
        const target = getChaptersPath(book.id, true);
        ensureDir(path.dirname(target));
        fs.writeFileSync(target + ".tmp", JSON.stringify(parsed.chapters), "utf8");
        fs.renameSync(target + ".tmp", target);
        db.updateBook(book.id, { chaptersCount: parsed.chapters.length,
          pageCount: estimatePageCount(parsed.chapters) });
      })();
      preparingSources.set(book.id, task);
      task.finally(() => preparingSources.delete(book.id)).catch(() => {});
    }
    await preparingSources.get(book.id);
    source = getChaptersPath(book.id, false);
  }
  return ensureChapterStore(source, path.join(bookDir(book.id), "reader-cache-v1"),
    chapters => displayChapterTitles(book, chapters));
}
async function displayChapterTitles(book, chapters) {
  if (!["fb2", "epub"].includes(book.format) ||
      !chapters.some((ch, i) => ch.title === "Глава " + (i + 1))) return chapters;
  try {
    const file = getBookPath(book);
    const stat = fs.statSync(file);
    const key = file + ":" + stat.size + ":" + stat.mtimeMs;
    let source = sourceTitlesCache.get(key);
    if (!source) {
      const parsed = book.format === "epub" ? await parseEpubAsync(file, book.filename)
        : parseBook(file, book.filename, book.format);
      source = parsed.chapters.map(ch => ({ title: ch.title, text: ch.text.slice(0, 1000) }));
      if (sourceTitlesCache.size >= 16) sourceTitlesCache.delete(sourceTitlesCache.keys().next().value);
      sourceTitlesCache.set(key, source);
    }
    return removeGeneratedTitles(chapters, source);
  } catch (err) {
    log("chapter titles: " + err.message);
    return chapters;
  }
}

function createUpload() {
  const storage = multer.diskStorage({
    destination: (req, file, cb) => {
      const id = uuidv4();
      req._bookId = id;
      const dir = path.join(BOOKS_DIR, id);
      ensureDir(BOOKS_DIR);
      ensureDir(dir);
      cb(null, dir);
    },
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase() || ".txt";
      cb(null, "book" + ext);
    },
  });

  return multer({
    storage,
    limits: { fileSize: 30 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      if (ext === ".txt" || ext === ".fb2" || ext === ".epub") {
        cb(null, true);
      } else {
        cb(new Error("Только .txt, .fb2 и .epub"));
      }
    },
  });
}

function registerBookRoutes(app) {
  const upload = createUpload();

  app.get("/api/books", requireAuth, (req, res) => {
    const lib = db.loadBooks();
    const user = db.findUserById(req.user.id);
    const states = db.getUserBookSummaries(user);
    const list = lib
      .filter((b) => canSeeBook(b, req.user))
      .map((b) => publicBookForUser(b, user, states));
    res.json(list);
  });

  app.post("/api/books", requireAuth, upload.single("book"), async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: "Файл не получен" });
      }

      const originalName = decodeOriginalName(req.file.originalname);
      const ext = path.extname(originalName).toLowerCase().slice(1) ||
        path.extname(req.file.originalname).toLowerCase().slice(1);
      const id = req._bookId || path.basename(path.dirname(req.file.path));
      const dir = bookDir(id);
      ensureDir(dir);
      const isPrivate = true;

      if (req.query.allowDuplicate !== "1") {
        const duplicate = await findDuplicate(req.file.path,
          db.loadBooks().filter(b => b.ownerId === req.user.id), getBookPath);
        if (duplicate) {
          fs.rmSync(dir, { recursive: true, force: true });
          return res.status(409).json({ error: "Этот файл уже есть в вашей библиотеке",
            duplicate: { id: duplicate.id, title: duplicate.title } });
        }
      }

      let parsed;
      let coverFile = null;

      if (ext === "epub") {
        parsed = await parseEpubAsync(req.file.path, originalName);
        if (parsed.coverBuffer) {
          const cext = parsed.coverExt || ".jpg";
          const coverName = "cover" + cext;
          fs.writeFileSync(path.join(dir, coverName), parsed.coverBuffer);
          coverFile = id + "/" + coverName;
        }
      } else {
        parsed = parseBook(req.file.path, originalName, ext);
        if (ext === "fb2" && parsed.fictionBook) {
          try {
            coverFile = extractFb2Cover(parsed.fictionBook, id);
          } catch (e) {
            log("fb2 cover: " + e.message);
          }
        }
        if (parsed.fictionBook) delete parsed.fictionBook;
      }

      const pageCount = estimatePageCount(parsed.chapters);
      const relFile = id + "/" + path.basename(req.file.path);
      const book = {
        id,
        title: parsed.title,
        author: parsed.author,
        format: ext,
        filename: relFile,
        addedAt: Date.now(),
        chaptersCount: parsed.chapters.length,
        pageCount,
        coverFile: coverFile || null,
        isPrivate: !!isPrivate,
        ownerId: req.user.id,
        ownerName: req.user.username,
      };
      try {
        const meta = await fileMetadata(req.file.path, ext);
        book.catalog = { type: meta.type, genres: meta.genres, source: "file", sourceId: "" };
      } catch (_) {}

      const chaptersPath = getChaptersPath(id, true);
      ensureDir(path.dirname(chaptersPath));
      fs.writeFileSync(chaptersPath, JSON.stringify(parsed.chapters), "utf8");

      db.insertBook(book);
      if (book.catalog) db.updateBook(book.id, { catalog: book.catalog });

      res.json({
        id: book.id,
        title: book.title,
        author: book.author,
        format: book.format,
        chaptersCount: book.chaptersCount,
        pageCount: book.pageCount,
        hasCover: !!coverFile,
        isPrivate: book.isPrivate,
      });
    } catch (err) {
      log("upload error: " + err.message);
      if (req._bookId && req.file) {
        try { fs.rmSync(bookDir(req._bookId), { recursive: true, force: true }); } catch (_) {}
      }
      res.status(400).json({ error: err.message || "Ошибка загрузки" });
    }
  });

  app.get("/api/books/:id/manifest", requireAuth, async (req, res) => {
    try {
      const book = db.getBookById(req.params.id);
      if (!book || !canSeeBook(book, req.user)) return res.status(404).json({ error: "Книга не найдена" });
      const store = await prepareChapterStore(book);
      res.setHeader("Cache-Control", "private, no-store");
      res.json({ ...publicBookForUser(db.getBookById(book.id), req.user),
        chapters: store.index.chapters, totalLength: store.index.total });
    } catch (error) { res.status(500).json({ error: error.message }); }
  });
  app.get("/api/books/:id/chapters/:index", requireAuth, async (req, res) => {
    try {
      const book = db.getBookById(req.params.id);
      if (!book || !canSeeBook(book, req.user)) return res.status(404).end();
      const index = Number(req.params.index);
      const store = await prepareChapterStore(book);
      const chapter = await readChapter(store, index);
      if (!chapter) return res.status(404).end();
      res.setHeader("Cache-Control", "private, no-store");
      res.json(chapter);
    } catch (error) { res.status(500).json({ error: error.message }); }
  });
  app.get("/api/books/:id/search", requireAuth, async (req, res) => {
    try {
      const book = db.getBookById(req.params.id);
      if (!book || !canSeeBook(book, req.user)) return res.status(404).end();
      const query = String(req.query.q || "").trim();
      if (query.length < 2 || query.length > 200) return res.status(400).json({ error: "Запрос: 2–200 символов" });
      const store = await prepareChapterStore(book);
      const results = await searchChapters(store, query);
      res.setHeader("Cache-Control", "private, no-store");
      res.json(results);
    } catch (error) { res.status(500).json({ error: error.message }); }
  });

  app.get("/api/books/:id", requireAuth, async (req, res) => {
    try {
      const book = db.getBookById(req.params.id);
      if (!book || !canSeeBook(book, req.user)) {
        return res.status(404).json({ error: "Книга не найдена" });
      }

      let chapters = null;
      const chaptersPath = getChaptersPath(book.id, false);
      if (exists(chaptersPath)) {
        chapters = JSON.parse(fs.readFileSync(chaptersPath, "utf8"));
      } else {
        const filePath = getBookPath(book);
        if (book.format === "epub") {
          const parsed = await parseEpubAsync(filePath, book.filename);
          chapters = parsed.chapters;
        } else {
          const parsed = parseBook(filePath, book.filename, book.format);
          chapters = parsed.chapters;
        }
        const writePath = getChaptersPath(book.id, true);
        ensureDir(path.dirname(writePath));
        fs.writeFileSync(writePath, JSON.stringify(chapters), "utf8");
        db.updateBook(book.id, { chaptersCount: chapters.length });
        book.chaptersCount = chapters.length;
      }

      if (chapters && !book.pageCount) {
        const pc = estimatePageCount(chapters);
        db.updateBook(book.id, { pageCount: pc });
        book.pageCount = pc;
      }

      chapters = await displayChapterTitles(book, chapters || []);

      const pub = publicBookForUser(book, req.user);
      res.json({
        ...pub,
        pageCount: book.pageCount || estimatePageCount(chapters),
        chapters,
      });
    } catch (err) {
      log("open book: " + err.message);
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/books/:id/cover", requireAuth, (req, res) => {
    const book = db.getBookById(req.params.id);
    if (!book || !canSeeBook(book, req.user)) return res.status(404).end();
    const p = getCoverPath(book);
    if (!p || !exists(p)) return res.status(404).end();
    res.sendFile(p);
  });

  app.post("/api/books/:id/bookmarks", requireAuth, (req, res) => {
    const book = db.getBookById(req.params.id);
    if (!book || !canSeeBook(book, req.user)) return res.status(404).json({ error: "Книга не найдена" });
    const { chapterIndex, charOffset, label, icon = "bookmark", color = "yellow", comment = "" } = req.body || {};
    if (!Number.isInteger(chapterIndex) || chapterIndex < 0 || chapterIndex >= book.chaptersCount ||
        !Number.isInteger(charOffset) || charOffset < 0 || !validBookmarkStyle(icon, color) ||
        typeof comment !== "string" || comment.length > 4000) {
      return res.status(400).json({ error: "Неверная позиция" });
    }
    const user = db.findUserById(req.user.id);
    const bookmark = { id: uuidv4(), chapterIndex, charOffset, label: String(label || "").slice(0, 2000),
      icon, color, comment, createdAt: Date.now() };
    db.addBookmark(user, book.id, bookmark);
    res.json(bookmark);
  });

  app.patch("/api/books/:id/bookmarks/:bookmarkId", requireAuth, (req, res) => {
    const book = db.getBookById(req.params.id);
    if (!book || !canSeeBook(book, req.user)) return res.status(404).end();
    const { label = "", icon, color, comment = "" } = req.body || {};
    if (typeof label !== "string" || label.length > 2000 || !validBookmarkStyle(icon, color) ||
        typeof comment !== "string" || comment.length > 4000)
      return res.status(400).json({ error: "Неверная закладка" });
    if (!db.updateBookmark(db.findUserById(req.user.id), book.id, req.params.bookmarkId, label, icon, color, comment))
      return res.status(404).end();
    res.json({ ok: true });
  });
  app.delete("/api/books/:id/bookmarks/:bookmarkId", requireAuth, (req, res) => {
    const book = db.getBookById(req.params.id);
    if (!book || !canSeeBook(book, req.user)) return res.status(404).json({ error: "Книга не найдена" });
    db.deleteBookmark(db.findUserById(req.user.id), book.id, req.params.bookmarkId);
    res.json({ ok: true });
  });

  const annotationColors = Object.keys(bookmarkColors);
  app.get("/api/books/:id/annotations", requireAuth, (req, res) => {
    const book = db.getBookById(req.params.id);
    if (!book || !canSeeBook(book, req.user)) return res.status(404).end();
    res.setHeader("Cache-Control", "private, no-store");
    res.json(db.listAnnotations(db.findUserById(req.user.id), book.id));
  });
  app.post("/api/books/:id/annotations", requireAuth, async (req, res) => {
    const book = db.getBookById(req.params.id);
    if (!book || !canSeeBook(book, req.user)) return res.status(404).end();
    const { chapterIndex, start, end, color, icon = "bookmark", comment = "" } = req.body || {};
    if (!Number.isSafeInteger(chapterIndex) || chapterIndex < 0 ||
        !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end <= start ||
        end - start > 2000)
      return res.status(400).json({ error: "Выделите от 1 до 2000 символов в одной главе" });
    if (!validBookmarkStyle(icon, color))
      return res.status(400).json({ error: "Неверный значок или цвет закладки" });
    if (typeof comment !== "string" || comment.length > 4000)
      return res.status(400).json({ error: "Комментарий не должен превышать 4000 символов" });
    try {
      const chapter = await readChapter(await prepareChapterStore(book), chapterIndex);
      if (!chapter || end > chapter.text.length) return res.status(400).json({ error: "Неверная позиция" });
      const quote = chapter.text.slice(start, end).trimEnd();
      if (!quote.length || !quote.trim().length) return res.status(400).json({ error: "Выделите текст" });
      const annotation = { id: uuidv4(), chapterIndex, start, end: start + quote.length, color, icon,
        quote, comment, createdAt: Date.now() };
      db.addAnnotation(db.findUserById(req.user.id), book.id, annotation);
      res.json(annotation);
    } catch (error) { res.status(500).json({ error: error.message }); }
  });
  app.patch("/api/books/:id/annotations/:annotationId", requireAuth, (req, res) => {
    const book = db.getBookById(req.params.id);
    if (!book || !canSeeBook(book, req.user)) return res.status(404).end();
    const { color, comment, icon = null } = req.body || {};
    if (!annotationColors.includes(color) || (icon !== null && !Object.hasOwn(bookmarkIcons, icon)) ||
        typeof comment !== "string" || comment.length > 4000)
      return res.status(400).json({ error: "Неверная заметка" });
    if (!db.updateAnnotation(db.findUserById(req.user.id), book.id, req.params.annotationId, color, comment, icon))
      return res.status(404).end();
    res.json({ ok: true });
  });
  app.delete("/api/books/:id/annotations/:annotationId", requireAuth, (req, res) => {
    const book = db.getBookById(req.params.id);
    if (!book || !canSeeBook(book, req.user)) return res.status(404).end();
    db.deleteAnnotation(db.findUserById(req.user.id), book.id, req.params.annotationId);
    res.json({ ok: true });
  });

  const coverUpload = multer({
    storage: multer.diskStorage({
      destination: (req, file, cb) => {
        const dir = bookDir(req.params.id);
        ensureDir(BOOKS_DIR);
        ensureDir(dir);
        cb(null, dir);
      },
      filename: (req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase() || ".jpg";
        const allowed = [".jpg", ".jpeg", ".png", ".webp", ".gif"];
        const use = allowed.includes(ext) ? ext : ".jpg";
        cb(null, "cover" + use);
      },
    }),
    limits: { fileSize: 8 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      const ok =
        [".jpg", ".jpeg", ".png", ".webp", ".gif"].includes(ext) ||
        (file.mimetype && file.mimetype.startsWith("image/"));
      if (ok) cb(null, true);
      else cb(new Error("Только изображения: JPG, PNG, WebP, GIF"));
    },
  });

  app.post(
    "/api/books/:id/cover",
    requireAuth,
    (req, res, next) => {
      const book = db.getBookById(req.params.id);
      if (!book || !canSeeBook(book, req.user)) return res.status(404).json({ error: "Книга не найдена" });
      if (!canEditBook(book, req.user)) return res.status(403).json({ error: "Нет прав" });
      coverUpload.single("cover")(req, res, (err) => {
        if (err) {
          return res.status(400).json({ error: err.message || "Ошибка загрузки" });
        }
        next();
      });
    },
    (req, res) => {
      try {
        const book = db.getBookById(req.params.id);
        if (!book || !canSeeBook(book, req.user)) {
          return res.status(404).json({ error: "Книга не найдена" });
        }
        if (!canEditBook(book, req.user)) {
          return res.status(403).json({ error: "Нет прав на смену обложки" });
        }
        if (!req.file) {
          return res.status(400).json({ error: "Файл не передан" });
        }
        const dir = bookDir(book.id);
        try {
          for (const name of fs.readdirSync(dir)) {
            if (/^cover\.(jpe?g|png|webp|gif)$/i.test(name) && name !== req.file.filename) {
              try { fs.unlinkSync(path.join(dir, name)); } catch (_) {}
            }
          }
        } catch (_) {}
        if (book.coverFile) {
          try {
            const oldPath = path.join(BOOKS_DIR, book.coverFile);
            if (exists(oldPath) && path.dirname(oldPath) !== dir) fs.unlinkSync(oldPath);
          } catch (_) {}
        }
        const relCover = book.id + "/" + req.file.filename;
        const updated = db.updateBook(book.id, { coverFile: relCover });
        if (!updated || !updated.coverFile) {
          return res.status(500).json({ error: "Не удалось сохранить обложку" });
        }
        res.json({ ok: true, hasCover: true, coverFile: updated.coverFile });
      } catch (e) {
        res.status(500).json({ error: e.message || "Ошибка сервера" });
      }
    }
  );

  app.delete("/api/books/:id/cover", requireAuth, (req, res) => {
    try {
      const book = db.getBookById(req.params.id);
      if (!book || !canSeeBook(book, req.user)) return res.status(404).json({ error: "Книга не найдена" });
      if (!canEditBook(book, req.user)) return res.status(403).json({ error: "Нет прав" });
      const coverPath = getCoverPath(book);
      if (coverPath) {
        try { fs.unlinkSync(coverPath); } catch (_) {}
      }
      if (book.coverFile) {
        try {
          const old = path.join(BOOKS_DIR, book.coverFile);
          if (exists(old)) fs.unlinkSync(old);
        } catch (_) {}
      }
      db.updateBook(book.id, { coverFile: null });
      res.json({ ok: true, hasCover: false });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });



  app.get("/api/catalog/cover", requireAuth, async (req, res) => {
    try {
      const { type, data } = await catalogCover(req.query.source, req.query.ref);
      res.setHeader("Cache-Control", "private, max-age=86400");
      res.type(type).send(data);
    } catch { res.status(404).end(); }
  });

  app.post("/api/books/:id/recognize", requireAuth, async (req, res) => {
    try {
      const book = db.getBookById(req.params.id);
      if (!book || !canEditBook(book, req.user)) return res.status(404).json({ error: "Книга не найдена" });
      res.setHeader("Cache-Control", "private, no-store");
      const title = typeof req.body?.title === "string" ? req.body.title.trim().slice(0, 300) : book.title;
      const author = typeof req.body?.author === "string" ? req.body.author.trim().slice(0, 200) : book.author;
      if (!title) return res.status(400).json({ error: "Укажите название книги" });
      const result = await recognize({ ...book, title, author }, getBookPath(book));
      if (result.candidates.length || (result.local?.title && result.local?.author)) {
        const user = db.findUserById(req.user.id);
        recordRecognition(db.getUserDb(user.dbName), book);
      }
      res.json(result);
    } catch { res.status(500).json({ error: "Не удалось распознать книгу." }); }
  });

  app.patch("/api/books/:id", requireAuth, async (req, res) => {
    try {
      const book = db.getBookById(req.params.id);
      if (!book || !canSeeBook(book, req.user)) return res.status(404).json({ error: "Книга не найдена" });
      const editable = canEditBook(book, req.user);
      const { title, author, series, year, description, status, isPrivate, catalog } = req.body || {};
      const fields = {};
      if (editable) {
        if (title != null) {
          const t = String(title).trim();
          if (!t) return res.status(400).json({ error: "Пустое название" });
          fields.title = t;
        }
        if (author != null) fields.author = String(author).trim() || "Неизвестный автор";
        if (series != null) fields.series = String(series).trim();
        if (year != null) {
          const y = String(year).trim();
          fields.year = y ? Number(y) || null : null;
        }
        if (description != null) fields.description = String(description).trim();
        if (catalog != null) {
          try { fields.catalog = validateCatalog(catalog); }
          catch (error) { return res.status(400).json({ error: error.message }); }
        }
      } else if (
        title != null ||
        author != null ||
        series != null ||
        year != null ||
        description != null ||
        isPrivate != null || catalog != null
      ) {
        return res.status(403).json({ error: "Нет прав на редактирование карточки" });
      }
      const updated = Object.keys(fields).length ? db.updateBook(book.id, fields) : book;
      const fullUser = db.findUserById(req.user.id);
      if (status != null && ["queue", "reading", "finished"].includes(status)) {
        const st = db.getUserBookState(fullUser, book.id);
        if (status === "finished" && st.status !== "finished") recordCompletion(db.getUserDb(fullUser.dbName), book);
        st.status = status;
        db.setUserBookState(fullUser, book.id, st);
      }
      const st = db.getUserBookState(fullUser, book.id);
      res.json({
        ok: true,
        title: updated.title,
        author: updated.author,
        series: updated.series || "",
        year: updated.year || null,
        description: updated.description || "",
        catalog: updated.catalog || {},
        status: st.status || "queue",
        positionVersion: st.positionVersion || 0,
        isPrivate: !!updated.isPrivate,
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/books/:id/position", requireAuth, (req, res) => {
    const book = db.getBookById(req.params.id);
    if (!book || !canSeeBook(book, req.user)) return res.status(404).json({ error: "Книга не найдена" });
    const st = db.getUserBookState(db.findUserById(req.user.id), book.id);
    res.setHeader("Cache-Control", "private, no-store");
    res.json({ chapterIndex: st.chapterIndex, charOffset: st.charOffset, progress: st.progress, positionVersion: st.positionVersion || 0 });
  });

  app.put("/api/books/:id/progress", requireAuth, async (req, res) => {
    try {
      const book = db.getBookById(req.params.id);
      if (!book || !canSeeBook(book, req.user)) return res.status(404).json({ error: "Книга не найдена" });
      const fullUser = db.findUserById(req.user.id);
      const st = db.getUserBookState(fullUser, book.id);
      const { chapterIndex, charOffset, progress, lastTts, positionVersion } = req.body || {};
      if (!Number.isSafeInteger(positionVersion) || positionVersion !== (st.positionVersion || 0)) {
        return res.status(409).json({ error: "Позиция изменена на другом устройстве", position: {
          chapterIndex: st.chapterIndex, charOffset: st.charOffset, progress: st.progress, positionVersion: st.positionVersion || 0
        } });
      }
      if (!validReadingPosition(req.body, book.chaptersCount))
        return res.status(400).json({ error: "Неверная позиция чтения" });
      if (typeof chapterIndex === "number") st.chapterIndex = chapterIndex;
      if (typeof charOffset === "number") st.charOffset = charOffset;
      if (typeof progress === "number") st.progress = Math.min(100, Math.max(0, progress));
      if (Object.prototype.hasOwnProperty.call(req.body || {}, "lastTts")) st.lastTts = lastTts;
      const wasFinished = st.status === "finished";
      if (st.progress >= 100) st.status = "finished";
      else if (st.progress > 0 && st.status !== "finished") st.status = "reading";
      else if (!st.status) st.status = "queue";
      db.setUserBookState(fullUser, book.id, st);
      if (!wasFinished && st.status === "finished") recordCompletion(db.getUserDb(fullUser.dbName), book);
      if (progress === 100) {
        const store = db.getUserDb(fullUser.dbName);
        recordCompletion(store, book);
        recordBookEnd(store, book);
      }
      const saved = db.getUserBookState(fullUser, book.id);
      res.json({ ok: true, status: st.status, progress: st.progress, positionVersion: saved.positionVersion });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });


  app.delete("/api/books/:id", requireAuth, async (req, res) => {
    try {
      const book = db.getBookById(req.params.id);
      if (!book) return res.status(404).json({ error: "Книга не найдена" });
      if (!canEditBook(book, req.user)) return res.status(403).json({ error: "Нет прав на удаление" });
      removeBookFiles(book);
      db.deleteBook(book.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
}

module.exports = { registerBookRoutes };
