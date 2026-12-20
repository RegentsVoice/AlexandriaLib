const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const building = new Map();
const indexes = new Map();

async function ensureChapterStore(source, cacheRoot, transform = async chapters => chapters) {
  const stat = await fs.stat(source);
  const signature = crypto.createHash("sha256").update(source + ":" + stat.size + ":" + stat.mtimeMs)
    .digest("hex").slice(0, 24);
  const dir = path.join(cacheRoot, signature);
  if (indexes.has(dir)) {
    const index = indexes.get(dir);
    indexes.delete(dir); indexes.set(dir, index);
    return { dir, index };
  }
  if (!building.has(dir)) {
    const job = (async () => {
      try {
        const index = JSON.parse(await fs.readFile(path.join(dir, "index.json"), "utf8"));
        if (index.version === 1 && Array.isArray(index.chapters)) return index;
      } catch (_) {}
      // An incomplete cache can be safely rebuilt from the original chapter file.
      await fs.rm(dir, { recursive: true, force: true });
      const chapters = await transform(JSON.parse(await fs.readFile(source, "utf8")));
      if (!Array.isArray(chapters) || !chapters.length) throw new Error("Пустой список глав");
      await fs.mkdir(cacheRoot, { recursive: true });
      const stage = await fs.mkdtemp(path.join(cacheRoot, ".building-"));
      try {
        let total = 0;
        const entries = [];
        for (let start = 0; start < chapters.length; start += 16) {
          await Promise.all(chapters.slice(start, start + 16).map((chapter, i) =>
            fs.writeFile(path.join(stage, String(start + i) + ".json"), JSON.stringify(chapter))));
        }
        for (const chapter of chapters) {
          const text = String(chapter.text || "");
          const length = text.length;
          const title = chapter.title || "";
          const normalize = value => String(value).replace(/\s+/g, " ").trim();
          const titleOnly = !!title && !!text.trim() &&
            text.split(/\n+/).filter(p => p.trim()).every(p => normalize(p) === normalize(title));
          entries.push({ id: chapter.id, title, length, start: total, titleOnly });
          total += length;
        }
        const index = { version: 1, total, chapters: entries };
        await fs.writeFile(path.join(stage, "index.json"), JSON.stringify(index));
        try { await fs.rename(stage, dir); }
        catch (error) {
          // Another process may have completed the same index.
          try { return JSON.parse(await fs.readFile(path.join(dir, "index.json"), "utf8")); }
          catch (_) { throw error; }
        }
        return index;
      } finally { await fs.rm(stage, { recursive: true, force: true }); }
    })();
    building.set(dir, job);
  }
  try {
    const index = await building.get(dir);
    indexes.set(dir, index);
    if (indexes.size > 64) indexes.delete(indexes.keys().next().value);
    return { dir, index };
  } finally { building.delete(dir); }
}

async function readChapter(store, index) {
  if (!Number.isSafeInteger(index) || index < 0 || index >= store.index.chapters.length) return null;
  return JSON.parse(await fs.readFile(path.join(store.dir, index + ".json"), "utf8"));
}
module.exports = { ensureChapterStore, readChapter };
