const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { requireAuth, requireAdmin } = require("../auth");
const { root, checkUpdate, readStatus, writeStatus } = require("../lib/project-update");

function registerUpdateRoutes(app, shutdown) {
  let starting = false;
  app.get("/api/admin/update/status", requireAuth, requireAdmin, (req, res) => {
    res.json({ status: readStatus() });
  });
  app.get("/api/admin/update", requireAuth, requireAdmin, async (req, res) => {
    try { res.json({ ...await checkUpdate(), status: readStatus() }); }
    catch (error) { res.status(400).json({ error: error.message }); }
  });
  app.post("/api/admin/update", requireAuth, requireAdmin, async (req, res) => {
    if (starting) return res.status(409).json({ error: "Обновление уже запускается." });
    starting = true;
    let log;
    try {
      const update = await checkUpdate();
      if (update.blocked) throw new Error(update.blocked);
      if (!update.available) throw new Error("Обновление не требуется.");
      log = fs.openSync(path.join(root, "data", "update.log"), "a");
      writeStatus("starting", "Сервер останавливается для обновления.");
      const child = spawn(process.execPath, [path.join(root, "scripts", "update.js"), "--web", String(process.pid)], {
        cwd: root, detached: true, windowsHide: true, stdio: ["ignore", log, log],
      });
      await new Promise((resolve, reject) => {
        child.once("spawn", resolve);
        child.once("error", reject);
      });
      child.unref();
      res.json({ ok: true });
      setTimeout(shutdown, 500);
    } catch (error) {
      starting = false;
      res.status(400).json({ error: error.message });
    } finally {
      if (log !== undefined) fs.closeSync(log);
    }
  });
}

module.exports = { registerUpdateRoutes };
