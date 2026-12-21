const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { root, checkUpdate, applyUpdate, writeStatus } = require("../lib/project-update");
const { acquireInstanceLock, readInstanceLock, isProcessAlive, requestServerStop } = require("../lib/instance-lock");

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function waitForExit(pid) {
  for (let i = 0; i < 120; i++) {
    try { process.kill(pid, 0); }
    catch (error) {
      if (error.code === "ESRCH") return;
      throw error;
    }
    await delay(500);
  }
  throw new Error("Сервер не остановился. Обновление отменено.");
}

function restartServer() {
  const log = fs.openSync(path.join(root, "data", "update.log"), "a");
  const child = spawn(process.execPath, ["server.js"], {
    cwd: root, detached: true, windowsHide: true, stdio: ["ignore", log, log],
  });
  child.on("error", error => writeStatus("error", "Не удалось запустить сервер: " + error.message));
  child.unref();
  fs.closeSync(log);
}

async function main() {
  const [mode = "--check", parent] = process.argv.slice(2);
  if (mode === "--web") {
    const pid = Number(parent);
    if (!Number.isSafeInteger(pid) || pid <= 1 || pid === process.pid) throw new Error("Некорректный PID.");
    await waitForExit(pid);
    try {
      const release = acquireInstanceLock(root);
      try {
        writeStatus("running", "Обновление выполняется.");
        const message = await applyUpdate();
        writeStatus("done", message);
      } finally { release(); }
    } catch (error) {
      writeStatus("error", error.message);
    } finally { restartServer(); }
    return;
  }
  if (mode === "--check" || mode === "--interactive") {
    const result = await checkUpdate();
    console.log("Установлено: " + result.local + ". В Git: " + result.remote + ".");
    console.log(result.blocked || (result.available ? "Доступно обновление." : "Обновление не требуется."));
    if (mode === "--interactive" && result.available && !result.blocked) {
      if (!process.stdin.isTTY) return;
      const readline = require("node:readline/promises").createInterface({
        input: process.stdin, output: process.stdout,
      });
      let answer;
      try { answer = await readline.question("Обновить проект? [д/Н] "); }
      finally { readline.close(); }
      if (/^(д|да|y|yes)$/i.test(answer.trim())) await runApply(true);
    }
    return;
  }
  if (mode !== "--apply") throw new Error("Использование: node scripts/update.js [--check|--apply]");
  await runApply(false, process.argv.includes("--stop-server"));
}

async function runApply(interactive = false, stopRequested = false) {
  const owner = readInstanceLock(root);
  let stopped = false;
  if (owner && isProcessAlive(owner.pid)) {
    if (owner.role !== "server") throw new Error(
      "Хранилище занято процессом PID " + owner.pid +
      ". Остановите старый сервер или команду обслуживания и повторите обновление."
    );
    if (interactive && process.stdin.isTTY) {
      const readline = require("node:readline/promises").createInterface({
        input: process.stdin, output: process.stdout,
      });
      try {
        const answer = await readline.question("Остановить сервер на время обновления и запустить снова? [д/Н] ");
        stopRequested = /^(д|да|y|yes)$/i.test(answer.trim());
      } finally { readline.close(); }
    }
    if (!stopRequested) throw new Error("Сервер работает. Остановите его или используйте --apply --stop-server.");
    requestServerStop(root, owner);
    await waitForExit(owner.pid);
    stopped = true;
  }
  try {
    const release = acquireInstanceLock(root);
    try { console.log(await applyUpdate()); }
    finally { release(); }
  } finally {
    if (stopped) restartServer();
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
