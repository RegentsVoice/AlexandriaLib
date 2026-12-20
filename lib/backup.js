// Offline snapshots. Callers must hold the instance lock while creating one.
const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const { createReadStream } = require("node:fs");
const { DatabaseSync } = require("./sqlite");

async function exists(file) {
  try { await fs.lstat(file); return true; }
  catch (error) { if (error.code === "ENOENT") return false; throw error; }
}
function inside(parent, child) {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith(".." + path.sep) && rel !== ".." && !path.isAbsolute(rel));
}
async function hashFile(file) {
  const hash = crypto.createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}
async function walk(root, relative, result, omitDerived = false) {
  const absolute = path.join(root, ...relative.split("/"));
  if (!await exists(absolute)) return;
  const stat = await fs.lstat(absolute);
  if (stat.isSymbolicLink()) throw new Error("Символические ссылки не поддерживаются: " + relative);
  if (stat.isDirectory()) {
    for (const name of (await fs.readdir(absolute)).sort()) {
      if (relative === "data" && name === ".instance.lock") continue;
      if (omitDerived && /^books\/[^/]+$/.test(relative) && name === "reader-cache-v1") continue;
      await walk(root, relative + "/" + name, result, omitDerived);
    }
  } else if (stat.isFile()) result.push(relative);
  else throw new Error("Неподдерживаемый файл: " + relative);
}
function validPath(name) {
  return typeof name === "string" && /^(data|books)\/.+/.test(name) &&
    !name.includes("\\") && !name.includes(":") &&
    name.split("/").every(part => part && part !== "." && part !== ".." && part !== ".instance.lock");
}
async function copyFile(source, target, name) {
  const dest = path.join(target, ...name.split("/"));
  await fs.mkdir(path.dirname(dest), { recursive: true, mode: 0o700 });
  await fs.copyFile(path.join(source, ...name.split("/")), dest);
  await fs.chmod(dest, 0o600);
}
async function stageDestination(destination, action) {
  const dest = path.resolve(destination);
  if (await exists(dest)) throw new Error("Папка назначения уже существует: " + dest);
  await fs.mkdir(path.dirname(dest), { recursive: true });
  const stage = await fs.mkdtemp(path.join(path.dirname(dest), ".alexandria-"));
  try {
    await action(stage);
    if (await exists(dest)) throw new Error("Папка назначения уже существует: " + dest);
    await fs.rename(stage, dest);
    return dest;
  } finally { await fs.rm(stage, { recursive: true, force: true }); }
}
async function createSnapshot(root, destination) {
  root = path.resolve(root);
  const dest = path.resolve(destination);
  if (["data", "books"].some(dir => inside(path.join(root, dir), dest)))
    throw new Error("Копия должна находиться вне data и books");
  return stageDestination(dest, async stage => {
    const files = [];
    for (const dir of ["data", "books"]) {
      await walk(root, dir, files, true);
      await fs.mkdir(path.join(stage, dir), { recursive: true, mode: 0o700 });
    }
    const entries = [];
    for (const name of files) {
      if (!validPath(name)) throw new Error("Недопустимый путь: " + name);
      await copyFile(root, stage, name);
      const file = path.join(stage, ...name.split("/"));
      entries.push({ name, size: (await fs.stat(file)).size, sha256: await hashFile(file) });
    }
    await fs.writeFile(path.join(stage, "manifest.json"),
      JSON.stringify({ version: 1, createdAt: new Date().toISOString(), files: entries }, null, 2),
      { mode: 0o600 });
  });
}
async function restoreSnapshot(snapshot, destination) {
  snapshot = path.resolve(snapshot);
  if (inside(snapshot, path.resolve(destination))) throw new Error("Восстановление внутри копии запрещено");
  const manifestPath = path.join(snapshot, "manifest.json");
  if (!(await fs.lstat(manifestPath)).isFile()) throw new Error("Некорректный манифест");
  const manifest = JSON.parse(await fs.readFile(manifestPath, "utf8"));
  if (manifest.version !== 1 || !Array.isArray(manifest.files)) throw new Error("Неизвестный формат копии");
  const actual = [];
  for (const dir of ["data", "books"]) await walk(snapshot, dir, actual);
  const names = new Set(manifest.files.map(entry => entry.name));
  if (names.size !== manifest.files.length || actual.length !== names.size ||
      actual.some(name => !names.has(name)) || [...names].some(name => !validPath(name)))
    throw new Error("Состав копии не совпадает с манифестом");
  return stageDestination(destination, async stage => {
    for (const dir of ["data", "books"]) await fs.mkdir(path.join(stage, dir), { mode: 0o700 });
    for (const entry of manifest.files) {
      await copyFile(snapshot, stage, entry.name);
      const file = path.join(stage, ...entry.name.split("/"));
      if ((await fs.stat(file)).size !== entry.size || await hashFile(file) !== entry.sha256)
        throw new Error("Повреждён файл: " + entry.name);
    }
    // Restored sessions must never revive old login cookies.
    const coreName = path.join(stage, "data", "core.name");
    if (await exists(coreName)) {
      const id = (await fs.readFile(coreName, "utf8")).trim();
      if (!/^\d{8}$/.test(id)) throw new Error("Некорректное имя базы");
      const coreFile = path.join(stage, "data", "c" + id + ".sqlite");
      if (!await exists(coreFile)) throw new Error("Основная база отсутствует");
      const db = new DatabaseSync(coreFile);
      try {
        if (db.prepare("PRAGMA integrity_check").get().integrity_check !== "ok")
          throw new Error("Основная база повреждена");
        db.exec("DELETE FROM sessions");
      } finally { db.close(); }
    }
  });
}
module.exports = { createSnapshot, restoreSnapshot };
