const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

// The server and offline maintenance commands share this lock.
function acquireInstanceLock(root) {
  const dir = path.join(root, "data");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, ".instance.lock");
  const token = JSON.stringify({ pid: process.pid, token: crypto.randomUUID() });
  try {
    fs.writeFileSync(file, token, { flag: "wx", mode: 0o600 });
  } catch (error) {
    if (error.code === "EEXIST") throw new Error(
      "Хранилище занято. Остановите сервер или другую команду обслуживания. " +
      "Если процесс аварийно завершился, проверьте data/.instance.lock перед удалением."
    );
    throw error;
  }
  const release = () => {
    try { if (fs.readFileSync(file, "utf8") === token) fs.unlinkSync(file); } catch (_) {}
  };
  process.once("exit", release);
  return () => { process.removeListener("exit", release); release(); };
}
module.exports = { acquireInstanceLock };
