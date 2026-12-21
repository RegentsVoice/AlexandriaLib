const StatsTracker = (() => {
  const idleMs = 120000;
  let last = Date.now(), input = last, previous = null, batch = null, sending = false, waiting = false;
  const key = id => "al_activity_queue_" + id;
  function id() {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, n => n.toString(16).padStart(2, "0")).join("");
  }
  function queue(userId) {
    try { return JSON.parse(localStorage.getItem(key(userId)) || "[]"); } catch { return []; }
  }
  function store(userId, items) {
    try { localStorage.setItem(key(userId), JSON.stringify(items.slice(-10000))); } catch (_) {}
  }
  function seal() {
    if (!batch) return;
    const { userId, bookId, start, end, mode, words, chapters, speed, voice } = batch;
    if (end > start) store(userId, [...queue(userId), { id: id(), bookId, start, end, mode, words, chapters, speed, voice }]);
    batch = null;
  }
  async function send() {
    const userId = currentUser?.id;
    if (!userId || sending || !navigator.onLine) return;
    const items = queue(userId).filter(i => i.end >= Date.now() - 30 * 86400000);
    store(userId, items);
    if (!items.length) return;
    sending = true;
    try {
      const part = items.slice(0, 100);
      const response = await fetch("/api/stats/activity", {
        method: "POST", credentials: "same-origin", keepalive: true,
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: part })
      });
      if (response.ok || response.status === 404) {
        const sent = new Set(part.map(i => i.id));
        store(userId, queue(userId).filter(i => !sent.has(i.id)));
        if (typeof Achievements !== "undefined") Achievements.check();
      }
    } catch (_) {
    } finally { sending = false; }
  }
  function snapshot(now) {
    if (!currentUser || !currentBook) return null;
    const audio = typeof ttsAudio !== "undefined" && ttsAudio && !ttsAudio.paused && !ttsAudio.ended &&
      ttsAudio.readyState >= 2 && !waiting && typeof ttsStopped !== "undefined" && !ttsStopped;
    const visible = document.visibilityState === "visible" &&
      !$("#readerView").classList.contains("hidden") &&
      $("#statsOverlay").classList.contains("hidden") && now - input < idleMs;
    const mode = audio ? "audio" : visible ? "read" : null;
    if (!mode) return null;
    const ch = readerState.chapter;
    return { userId: currentUser.id, bookId: currentBook.id, book: currentBook, mode, ch,
      offset: readerState.offset, text: currentBook.chapters?.[ch]?.text || "",
      speed: mode === "audio" ? Number(settings.speed || 1) : 1,
      voice: mode === "audio" ? String(settings.speaker || "") : "" };
  }
  function count(text) { return (String(text).match(/[\p{L}\p{N}]+(?:[’'-][\p{L}\p{N}]+)*/gu) || []).length; }
  function sample() {
    const now = Date.now(), next = snapshot(now);
    if (previous && now > last) {
      const elapsed = now - last;
      const cap = previous.mode === "audio" ? 30000 : 12000;
      const end = previous.mode === "read" ? Math.min(now, input + idleMs) : now;
      const start = Math.max(last, end - cap);
      if (end > start) {
        if (batch && (batch.userId !== previous.userId || batch.bookId !== previous.bookId ||
            batch.mode !== previous.mode || batch.speed !== previous.speed || batch.voice !== previous.voice ||
            start - batch.end > 1000 || end - batch.start > 45000)) seal();
        if (!batch) batch = { userId: previous.userId, bookId: previous.bookId, mode: previous.mode,
          speed: previous.speed, voice: previous.voice, start, end, words: 0, chapters: 0 };
        batch.end = end;
        if (previous.mode === "read" && next?.mode === "read" && previous.book === next.book) {
          let text = "", chapters = 0;
          if (next.ch === previous.ch && next.offset > previous.offset)
            text = previous.text.slice(previous.offset, next.offset);
          else if (next.ch === previous.ch + 1 && previous.text.length - previous.offset < 6000) {
            text = previous.text.slice(previous.offset) + " " + next.text.slice(0, next.offset);
            chapters = 1;
          }
          if (text.length <= 6000) {
            batch.words = Math.min(5000, batch.words + count(text));
            batch.chapters = Math.min(10, batch.chapters + chapters);
          }
        }
        if (batch.end - batch.start >= 30000) seal();
      }
    }
    last = now;
    previous = next;
  }
  function spoken(book, text, chapterDone) {
    sample();
    if (!currentUser || !book) return;
    if (!batch || batch.bookId !== book.id || batch.mode !== "audio") {
      seal();
      const end = Date.now();
      batch = { userId: currentUser.id, bookId: book.id, mode: "audio", start: end - 1, end,
        speed: Number(settings.speed || 1), voice: String(settings.speaker || ""), words: 0, chapters: 0 };
    }
    batch.words = Math.min(5000, batch.words + count(text));
    if (chapterDone) batch.chapters = Math.min(10, batch.chapters + 1);
  }
  function flush() { sample(); seal(); return send(); }
  for (const event of ["pointerdown", "keydown", "wheel", "touchstart"])
    document.addEventListener(event, () => { input = Date.now(); }, { passive: true });
  document.addEventListener("visibilitychange", () => { sample(); seal(); if (document.visibilityState === "hidden") send(); });
  window.addEventListener("pagehide", flush);
  window.addEventListener("online", send);
  document.addEventListener("DOMContentLoaded", () => {
    const audio = $("#ttsAudio");
    for (const event of ["playing", "pause", "ended", "timeupdate", "seeked"])
      audio?.addEventListener(event, () => { if (event === "playing") waiting = false; sample(); });
    for (const event of ["waiting", "stalled"])
      audio?.addEventListener(event, () => { sample(); waiting = true; });
    setInterval(() => { sample(); send(); }, 5000);
  });
  return { sample, spoken, flush };
})();
