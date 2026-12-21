const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");


function lockPaths(root) {
  const dir = path.join(root, "data");
  return { dir, file: path.join(dir, ".instance.lock"), stop: path.join(dir, ".instance-stop.json") };
}

function readInstanceLock(root) {
  try { return JSON.parse(fs.readFileSync(lockPaths(root).file, "utf8")); }
  catch (error) {
    if (error.code === "ENOENT") return null;
    throw new Error("Не удалось прочитать data/.instance.lock. Проверьте состояние сервера.");
  }
}

function isProcessAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 1) return true;
  try { process.kill(pid, 0); return true; }
  catch (error) {
    if (error.code === "ESRCH") return false;
    return true;
  }
}

function clearStaleInstanceLock(root) {
  const { dir, file, stop } = lockPaths(root);
  const guard = path.join(dir, ".instance-recovery.lock");
  let fd;
  try { fd = fs.openSync(guard, "wx", 0o600); }
  catch (error) {
    if (error.code === "EEXIST") return false;
    throw error;
  }
  try {
    const owner = readInstanceLock(root);
    if (!owner || isProcessAlive(owner.pid)) return false;
    fs.unlinkSync(file);
    try {
      if (JSON.parse(fs.readFileSync(stop, "utf8")).token === owner.token) fs.unlinkSync(stop);
    } catch (_) {}
    return true;
  } finally {
    fs.closeSync(fd);
    try { fs.unlinkSync(guard); } catch (_) {}
  }
}

function requestServerStop(root, owner) {
  const current = readInstanceLock(root);
  if (!current || current.role !== "server" || !owner?.token || current.token !== owner.token)
    throw new Error("Процесс, занявший хранилище, изменился. Повторите обновление.");
  fs.writeFileSync(lockPaths(root).stop, JSON.stringify({ token: owner.token }), { mode: 0o600 });
}

function watchServerStop(root, owner, onStop) {
  const { stop } = lockPaths(root);
  const timer = setInterval(() => {
    try {
      const request = JSON.parse(fs.readFileSync(stop, "utf8"));
      if (request.token === owner.token) {
        clearInterval(timer);
        onStop();
      }
    } catch (_) {}
  }, 500);
  timer.unref();
  return () => clearInterval(timer);
}

function acquireInstanceLock(root, role = "maintenance") {
  const { dir, file, stop } = lockPaths(root);
  fs.mkdirSync(dir, { recursive: true });
  const owner = { pid: process.pid, token: crypto.randomUUID(), role };
  const token = JSON.stringify(owner);
  try { fs.writeFileSync(file, token, { flag: "wx", mode: 0o600 }); }
  catch (error) {
    if (error.code !== "EEXIST") throw error;
    if (!clearStaleInstanceLock(root)) throw new Error(
      "Хранилище занято работающим процессом или проверкой блокировки. Остановите сервер или другую команду обслуживания."
    );
    try { fs.writeFileSync(file, token, { flag: "wx", mode: 0o600 }); }
    catch (retry) {
      if (retry.code === "EEXIST") throw new Error("Хранилище занято другим процессом.");
      throw retry;
    }
  }
  const release = () => {
    try {
      if (JSON.parse(fs.readFileSync(stop, "utf8")).token === owner.token) fs.unlinkSync(stop);
    } catch (_) {}
    try { if (fs.readFileSync(file, "utf8") === token) fs.unlinkSync(file); } catch (_) {}
  };
  process.once("exit", release);
  const close = () => { process.removeListener("exit", release); release(); };
  close.owner = owner;
  return close;
}
module.exports = { acquireInstanceLock, readInstanceLock, isProcessAlive, requestServerStop, watchServerStop };
