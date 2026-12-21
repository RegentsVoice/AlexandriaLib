const http = require("node:http");
const { PYTHON_PORT } = require("../lib/config");


const localAgent = new http.Agent({ keepAlive: true });

function checkLocalTts(port = PYTHON_PORT) {
  return new Promise((resolve) => {
    const request = http.get({ hostname: "127.0.0.1", port, path: "/health", agent: localAgent }, (response) => {
      response.resume();
      resolve(response.statusCode === 200);
    });
    request.setTimeout(3000, () => request.destroy());
    request.on("error", () => resolve(false));
  });
}

function getLocalTtsDiagnostics(port = PYTHON_PORT) {
  return new Promise(resolve => {
    const req = http.get({ hostname: "127.0.0.1", port, path: "/health", agent: localAgent }, res => {
      let data = "";
      res.setEncoding("utf8");
      res.on("data", chunk => {
        data += chunk;
        if (data.length > 65536) req.destroy();
      });
      res.on("error", () => resolve({ state: "invalid" }));
      res.on("end", () => {
        try {
          const health = JSON.parse(data);
          if (res.statusCode !== 200 || health.status !== "ok") throw new Error();
          resolve({ state: "ready", accentizer: health.accentizer === true,
            speakers: Array.isArray(health.speakers) ? health.speakers : [] });
        } catch { resolve({ state: "invalid" }); }
      });
    });
    req.setTimeout(3000, () => req.destroy(new Error("timeout")));
    req.on("error", error => resolve({ state: error.message === "timeout" ? "timeout" : "unavailable" }));
  });
}

function forwardTts(req, res, port = PYTHON_PORT) {
  const path = (req.url || "/").split("?")[0];
  const allowed = (req.method === "POST" && path === "/tts") ||
    (req.method === "GET" && ["/health", "/speakers"].includes(path));
  if (!allowed) return res.status(404).json({ error: "Unknown TTS endpoint" });

  const body = req.method === "POST" ? JSON.stringify(req.body || {}) : null;
  const headers = {
    accept: "application/json, audio/wav",
    "x-alexandria-user": String(req.user.id),
  };
  if (body !== null) {
    headers["content-type"] = "application/json";
    headers["content-length"] = Buffer.byteLength(body);
  }
  const upstream = http.request({
    hostname: "127.0.0.1", port, path, method: req.method, headers, agent: localAgent,
  }, (response) => {
    res.status(response.statusCode || 502);
    for (const name of ["content-type", "x-cache", "content-disposition", "content-length"]) {
      if (response.headers[name]) res.setHeader(name, response.headers[name]);
    }
    res.setHeader("Cache-Control", "no-store");
    response.on("error", () => res.destroy());
    response.pipe(res);
  });
  upstream.setTimeout(req.method === "GET" ? 5000 : 180000, () => {
    upstream.destroy(new Error("Local TTS timeout"));
  });
  upstream.on("error", (error) => {
    console.error("Local TTS:", error.message);
    if (res.headersSent) return res.destroy();
    if (!res.destroyed) res.status(502).json({
      error: "Локальная озвучка недоступна",
      detail: error.message,
    });
  });
  res.on("close", () => {
    if (!res.writableEnded) upstream.destroy();
  });
  upstream.end(body);
}

function registerTtsRoutes(app) {
  const { requireAuth } = require("../auth");
  app.get("/api/tts/diagnostics", requireAuth, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json(await getLocalTtsDiagnostics());
  });
  app.use("/api/tts", requireAuth, (req, res) => {
    if (req.method === "POST" && req.url.split("?")[0] === "/tts") {
      const { bookId, rawPronunciation, text, speaker, speed } = req.body || {};
      const db = require("../db");
      const { canSeeBook } = require("../auth");
      const { listPronunciations, applyPronunciations } = require("../lib/pronunciations");
      if (bookId && (typeof bookId !== "string" || !canSeeBook(db.getBookById(bookId), req.user)))
        return res.status(404).json({ error: "Книга не найдена" });
      if (typeof text !== "string" || text.length > 5000)
        return res.status(400).json({ error: "Некорректный текст" });
      const spoken = rawPronunciation === true ? text :
        applyPronunciations(text, listPronunciations(req.fullUser, bookId || ""));
      if (spoken.length > 5000) return res.status(400).json({ error: "Слишком длинный текст" });
      req.body = { text: spoken, speaker, speed };
    }
    return forwardTts(req, res);
  });
}

module.exports = { registerTtsRoutes, forwardTts, checkLocalTts, getLocalTtsDiagnostics };
