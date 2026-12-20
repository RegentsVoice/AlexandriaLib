const { readChapter } = require("./chapter-store");
const cache = new Map();
const pending = new Map();

async function searchChapters(store, query) {
  const key = store.dir + "\n" + query;
  if (cache.has(key)) {
    const result = cache.get(key);
    cache.delete(key); cache.set(key, result);
    return result;
  }
  if (!pending.has(key)) {
    const job = (async () => {
      const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const pattern = new RegExp(escaped, "giu");
      const results = [];
      for (let ch = 0; ch < store.index.chapters.length && results.length < 200; ch++) {
        const chapter = await readChapter(store, ch);
        const text = chapter.text || "";
        pattern.lastIndex = 0;
        for (const match of text.matchAll(pattern)) {
          results.push({ ch, offset: match.index, title: store.index.chapters[ch].title,
            snippet: text.slice(Math.max(0, match.index - 45), match.index + match[0].length + 70).replace(/\s+/g, " ") });
          if (results.length >= 200) break;
        }
      }
      return results;
    })();
    pending.set(key, job);
  }
  try {
    const result = await pending.get(key);
    cache.set(key, result);
    if (cache.size > 64) cache.delete(cache.keys().next().value);
    return result;
  } finally { pending.delete(key); }
}
module.exports = { searchChapters };
