const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { readVersion } = require("./version");

const exec = promisify(execFile);
const root = path.resolve(__dirname, "..");
const statusFile = path.join(root, "data", "update-status.json");

async function git(...args) {
  const { stdout } = await exec("git", ["-C", root, ...args], {
    timeout: 120000, maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
  return stdout.trim();
}

function newer(remote, local) {
  if (!/^\d+\.\d+\.\d+$/.test(remote) || !/^\d+\.\d+\.\d+$/.test(local))
    throw new Error("Не удалось распознать версию.");
  const a = remote.split(".").map(BigInt), b = local.split(".").map(BigInt);
  const i = a.findIndex((v, index) => v !== b[index]);
  return i >= 0 && a[i] > b[i];
}

async function checkUpdate() {
  if (await git("symbolic-ref", "--quiet", "--short", "HEAD") !== "main")
    throw new Error("Обновление доступно только для ветки main.");
  await git("fetch", "--no-tags", "origin", "main");
  const commit = await git("rev-parse", "FETCH_HEAD");
  if (!/^[0-9a-f]{40,64}$/.test(commit)) throw new Error("Некорректный Git commit.");
  const hasVersion = await git("ls-tree", "--name-only", commit, "--", "version");
  const remote = hasVersion === "version"
    ? await git("show", commit + ":version")
    : JSON.parse(await git("show", commit + ":package.json")).version;
  const local = readVersion();
  const available = newer(remote, local);
  let blocked = "";
  if (available) {
    if (await git("status", "--porcelain", "--untracked-files=normal"))
      blocked = "Есть локальные изменения. Сохраните их в Git перед обновлением.";
    else {
      try { await git("merge-base", "--is-ancestor", "HEAD", commit); }
      catch { blocked = "Ветки разошлись. Обновите проект вручную."; }
    }
  }
  return { local, remote, available, blocked, commit };
}

function writeStatus(state, message) {
  fs.mkdirSync(path.dirname(statusFile), { recursive: true });
  const tmp = statusFile + "." + process.pid + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify({ state, message, time: Date.now() }));
  fs.renameSync(tmp, statusFile);
}

function readStatus() {
  try { return JSON.parse(fs.readFileSync(statusFile, "utf8")); }
  catch { return null; }
}

async function applyUpdate() {
  const update = await checkUpdate();
  if (update.blocked) throw new Error(update.blocked);
  if (!update.available) return "Обновление не требуется.";
  await git("merge", "--ff-only", "--no-overwrite-ignore", update.commit);
  const npm = process.platform === "win32" ? "cmd.exe" : "npm";
  const args = process.platform === "win32"
    ? ["/d", "/s", "/c", "npm ci --no-fund --no-audit"]
    : ["ci", "--no-fund", "--no-audit"];
  try {
    await exec(npm, args, { cwd: root, timeout: 1800000, maxBuffer: 16 * 1024 * 1024 });
    for (const step of ["venv", "packages", "models"]) {
      await exec(process.execPath, ["scripts/setup-step.js", step], {
        cwd: root, timeout: 7200000, maxBuffer: 16 * 1024 * 1024,
      });
    }
  } catch (error) {
    throw new Error("Код обновлён, но установка зависимостей не завершилась. Выполните npm ci и npm run setup. " + error.message);
  }
  return "Обновлено до версии " + update.remote + ".";
}

module.exports = { root, checkUpdate, applyUpdate, writeStatus, readStatus };
