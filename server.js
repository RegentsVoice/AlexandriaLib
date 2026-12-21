#!/usr/bin/env node

const path = require("path");
const { acquireInstanceLock, watchServerStop } = require("./lib/instance-lock");
const releaseInstance = acquireInstanceLock(__dirname, "server");
const express = require("express");
const { createRequestSecurity } = require("./lib/request-security");
const {
  authMiddleware,
  registerAuthRoutes,
  registerAdminRoutes,
  localhostOnlyMiddleware,
  getAccessConfig,
} = require("./auth");
const db = require("./db");
const { BOOKS_DIR, PUBLIC_DIR, NODE_PORT, PYTHON_PORT } = require("./lib/config");
const { log, ensureDir } = require("./lib/utils");
const { consoleUI } = require("./lib/console-ui");
const { openBrowser } = require("./lib/open-browser");
const {
  needsSetup,
  ensureVenv,
  installPythonDeps,
  predownloadModels,
  writeSetupMarker,
  startPythonServer,
  getPythonProcess,
} = require("./lib/setup");
const { registerUpdateRoutes } = require("./routes/update");
const { registerStatisticsRoutes } = require("./routes/statistics");
const { registerBookRoutes } = require("./routes/books");
const { registerTtsRoutes, checkLocalTts } = require("./routes/tts");
const { registerPronunciationRoutes } = require("./lib/pronunciations");

let httpServer;
let shuttingDown = false;
let stopWatching;
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  stopWatching?.();
  const pythonProcess = getPythonProcess();
  if (pythonProcess) try { pythonProcess.kill("SIGTERM"); } catch (_) {}
  const finish = () => {
    try { db.closeAll(); } catch (_) {}
    releaseInstance();
    process.exit(0);
  };
  if (!httpServer) return finish();
  const deadline = setTimeout(finish, 5000);
  httpServer.close(() => { clearTimeout(deadline); finish(); });
}

function startExpress() {
  const app = express();
  app.use(createRequestSecurity(getAccessConfig));
  app.use(express.json({ limit: "5mb" }));
  app.use(localhostOnlyMiddleware);
  app.use(authMiddleware);
  registerAuthRoutes(app);
  registerAdminRoutes(app);
  registerUpdateRoutes(app, shutdown);
  registerStatisticsRoutes(app);

  app.get("/api/health", async (req, res) => {
    const tts = await checkLocalTts();
    res.json({
      ok: true,
      tts,
      time: Date.now(),
      localhostOnly: !!getAccessConfig().localhostOnly,
    });
  });

  registerBookRoutes(app);
  registerPronunciationRoutes(app);
  registerTtsRoutes(app);

  app.use(express.static(PUBLIC_DIR));

  app.get("*", (req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, "index.html"));
  });

  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const uploadError = err.name === "MulterError" || /^(Только \.txt|Только изображения)/.test(err.message || "");
    const status = err.code === "LIMIT_FILE_SIZE" ? 413 : (err.status || (uploadError ? 400 : 500));
    res.status(status).json({ error: status === 413 ? "Файл слишком большой" : status < 500 ? "Некорректный запрос" : "Ошибка сервера" });
  });

  const cfg = getAccessConfig();
  const host = process.env.HOST || "0.0.0.0";
  const server = httpServer = app.listen(NODE_PORT, host, () => {
    const url = "http://127.0.0.1:" + server.address().port;
    consoleUI.ok("Библиотека запущена");
    consoleUI.info("Адрес  " + url);
    if (process.argv.includes("--open-browser")) openBrowser(url);
    consoleUI.info("Доступ  " + (cfg.localhostOnly ? "только локально" : "по сети"));
  });
}

async function main() {
  const setupOnly = process.argv.includes("--setup-only");
  consoleUI.header(setupOnly ? "Подготовка окружения" : "Библиотека и локальная озвучка");
  ensureDir(BOOKS_DIR);

  try {
    const mig = db.migrateFromJson();
    db.processFileCleanup();
    if (mig.migrated) {
      consoleUI.ok("Импорт JSON  ·  пользователей " + mig.migratedUsers + "  ·  книг " + mig.migratedBooks);
    }
  } catch (e) {
    consoleUI.warn("Импорт JSON: " + (e && e.message ? e.message : e));
  }

  if (needsSetup()) {
    log("Первичная подготовка окружения…");
    ensureVenv();
    installPythonDeps();
    predownloadModels();
    writeSetupMarker();
    consoleUI.ok("Подготовка завершена");
  } else {
    consoleUI.info("Окружение готово");

    if (setupOnly) predownloadModels();
  }

  if (setupOnly) {
    process.exit(0);
  }

  startExpress();
  try {
    await startPythonServer();
  } catch (err) {
    consoleUI.error("Озвучка недоступна: " + (err && err.message ? err.message : err));
    consoleUI.info("Для восстановления моделей выполните npm run setup");
  }

}

stopWatching = watchServerStop(__dirname, releaseInstance.owner, shutdown);
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
