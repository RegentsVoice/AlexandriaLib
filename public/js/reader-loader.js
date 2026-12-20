// Keep a small window of chapter text in the browser. The manifest stays available.
const ReaderLoader = (() => {
  const states = new WeakMap();
  function state(book) {
    if (!states.has(book)) states.set(book, { recent: new Map(), pending: new Map(), focus: 0 });
    return states.get(book);
  }
  function loaded(book, index) {
    return typeof book?.chapters?.[index]?.text === "string";
  }
  function trim(book, keep, latest) {
    const s = state(book);
    let characters = [...s.recent.keys()].reduce((n, i) => n + (book.chapters[i].text?.length || 0), 0);
    for (const index of s.recent.keys()) {
      if (s.recent.size <= 8 && characters <= 16000000) break;
      if (index === keep || index === latest) continue;
      characters -= book.chapters[index].text?.length || 0;
      delete book.chapters[index].text;
      s.recent.delete(index);
    }
  }
  async function ensure(book, index, keep = index) {
    if (!book?.chapters?.[index]) return false;
    const s = state(book);
    s.focus = keep;
    if (loaded(book, index)) {
      s.recent.delete(index); s.recent.set(index, true);
      return true;
    }
    if (!s.pending.has(index)) {
      const request = api("/api/books/" + encodeURIComponent(book.id) + "/chapters/" + index)
        .then(chapter => {
          if (typeof chapter?.text !== "string") throw new Error("Не удалось загрузить главу");
          book.chapters[index].text = chapter.text;
          s.recent.set(index, true);
          trim(book, s.focus, index);
          return true;
        }).finally(() => s.pending.delete(index));
      s.pending.set(index, request);
    }
    return s.pending.get(index);
  }
  // Prefetch must never move the active reading position or evict its chapter.
  async function prefetch(book, index, focus) {
    if (!book?.chapters?.[index] || loaded(book, index)) return false;
    const s = state(book);
    if (s.focus !== focus || book.chapters[index].length > 1000000) return false;
    await ensure(book, index, focus);
    return true;
  }
  function focus(book, index) { state(book).focus = index; }
  return { loaded, ensure, prefetch, focus };
})();
