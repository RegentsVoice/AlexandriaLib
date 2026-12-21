const Achievements = (() => {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const key = () => currentUser?.id ? "al_achievement_events_" + currentUser.id : "";
  let busy = false, last = 0, pendingAudio = false, timer = 0, showing = false;
  const noticeQueue = [];
  const unlockSound = new Audio("/achievement-unlock.wav");
  unlockSound.volume = 0.45;
  function playUnlockSound() {
    try {
      unlockSound.currentTime = 0;
      const playback = unlockSound.play();
      playback?.catch(() => {});
    } catch (_) {}
  }
  const completedChapters = new Set();
  let lastVisit = "", readingRun = null, finishTimer = 0;
  function iconUrl(id) {
    return /^(?:a(?:0[1-9]|1[0-8])|s(?:0[1-9]|1[0-8]|2[0-2]))$/.test(String(id || "")) ? "/achievements/" + id + ".svg" : "";
  }
  function queue() {
    try { return JSON.parse(localStorage.getItem(key()) || "[]"); } catch { return []; }
  }
  function save(items) {
    try { localStorage.setItem(key(), JSON.stringify(items.slice(-1000))); } catch (_) {}
  }
  function id() {
    const bytes = new Uint8Array(16); crypto.getRandomValues(bytes);
    return Array.from(bytes, n => n.toString(16).padStart(2, "0")).join("");
  }
  function event(kind, bookId, extra = {}) {
    if (!key() || !bookId) return;
    save([...queue(), { id: id(), kind, bookId, at: Date.now(), timezone: zone, ...extra }]);
    clearTimeout(timer); timer = setTimeout(() => check(true), kind === "chapter_visit" ? 15000 : 500);
  }
  function notify(items) {
    noticeQueue.push(...items);
    showNext();
  }
  function showNext() {
    if (showing || !noticeQueue.length) return;
    showing = true;
    const items = [noticeQueue.shift()];
    const host = document.createElement("div"); host.className = "achievement-toast";
    host.setAttribute("role", "status");
    const medal = document.createElement("span"); medal.className = "achievement-medal";
    const url = iconUrl(items[0].id);
    if (url) {
      const image = document.createElement("img"); image.src = url; image.alt = ""; medal.append(image);
    } else medal.textContent = items[0].icon;
    const text = document.createElement("button"); text.type = "button"; text.className = "achievement-toast-link";
    const label = document.createElement("small"); label.textContent = "Достижение получено";
    const title = document.createElement("strong"); title.textContent = items[0].title + (items.length > 1 ? " · ещё " + (items.length - 1) : "");
    text.append(label, title);
    const close = document.createElement("button"); close.type = "button"; close.className = "achievement-toast-close";
    close.textContent = "×"; close.setAttribute("aria-label", "Закрыть уведомление");
    host.append(medal, text, close);
    const container = document.getElementById("achievementNotifications") || (() => {
      const el = document.createElement("div"); el.id = "achievementNotifications"; document.body.append(el); return el;
    })();
    container.append(host);
    playUnlockSound();
    let timeout;
    const remove = () => {
      clearTimeout(timeout); host.remove(); showing = false; showNext();
    };
    close.addEventListener("click", remove);
    text.addEventListener("click", () => { remove(); ReadingStats.open("", "achievements"); });
    timeout = setTimeout(remove, 12000);
  }
  async function check(force = false) {
    if (!key() || busy || !navigator.onLine || (!force && Date.now() - last < 15000)) return;
    const storageKey = key(), items = queue().filter(e => e.at >= Date.now() - 30 * 86400000).slice(0, 100);
    busy = true;
    try {
      const result = await api("/api/achievements/check", { method: "POST", body: JSON.stringify({ timezone: zone, events: items }) });
      if (key() !== storageKey) return;
      const sent = new Set(items.map(e => e.id));
      save(queue().filter(e => !sent.has(e.id) && e.at >= Date.now() - 30 * 86400000));
      last = Date.now(); notify(result.notifications || []);
    } catch (_) {} finally { busy = false; }
  }
  function audioRequested() { pendingAudio = true; }
  function opened(bookId) {
    lastVisit = ""; readingRun = null; clearTimeout(finishTimer);
    event("open", bookId);
  }
  function chapterVisited(book, chapterIndex) {
    if (!book) return;
    const visit = book.id + ":" + chapterIndex;
    if (visit === lastVisit) return;
    lastVisit = visit;
    event("chapter_visit", book.id, { chapterIndex });
  }
  function readingBoundary(book, atStart, atEnd) {
    if (!book || !key()) return;
    if (atStart && !readingRun) {
      readingRun = { bookId: book.id, finished: false };
      event("book_start", book.id);
    }
    if (!atEnd) { clearTimeout(finishTimer); finishTimer = 0; return; }
    if (!readingRun || readingRun.bookId !== book.id || readingRun.finished || finishTimer) return;
    const run = readingRun;
    finishTimer = setTimeout(() => {
      finishTimer = 0;
      if (currentBook === book && readingRun === run && typeof readerCompletedPosition === "function" &&
          readerCompletedPosition()) {
        run.finished = true;
        if (typeof StatsTracker !== "undefined") StatsTracker.flush();
        event("book_finish", book.id);
      }
    }, 5000);
  }
  function sleepExpired() { event("sleep_expired", currentBook?.id); }
  function chapterEnded(book, chapterIndex) {
    if (!key() || !book) return;
    const rationality = /(?:метод[а-яё]* рационального мышления|methods of rationality|hpmor|мрм)/i.test(book.title || "");
    const potter = /^(?:гарри поттер и философский камень|harry potter and (?:the )?(?:philosopher's|sorcerer’s|sorcerer's) stone)/i.test(book.title || "");
    if (!rationality && !potter) return;
    const title = book.chapters?.[chapterIndex]?.title || "";
    if (potter && !/^\s*(?:(?:глава|chapter)\s*)?6(?:\s|[.:)–—-]|$)|путешествие с платформы|поезд с платформы|journey from platform/iu.test(title)) return;
    if (rationality && !/(?:^\s*(?:(?:глава|chapter)\s*)?(?:23|89)(?:\s|[.:)–—-]|$)|вера в веру|belief in belief|(?:цейтнот|time pressure).*?(?:часть\s*2|part\s*2|pt\.?\s*2)(?:\D|$))/iu.test(title)) return;
    const marker = key() + ":" + book.id + ":" + chapterIndex;
    if (completedChapters.has(marker)) return;
    completedChapters.add(marker);
    event("chapter_end", book.id, { chapterIndex });
  }
  document.addEventListener("DOMContentLoaded", () => {
    const audio = $("#ttsAudio");
    audio?.addEventListener("playing", () => {
      if (pendingAudio) { pendingAudio = false; event("audio_start", currentBook?.id); }
    });
    audio?.addEventListener("error", () => { pendingAudio = false; });
    setInterval(() => { if (document.visibilityState === "visible") check(); }, 60000);
    setTimeout(() => check(), 3000);
  });
  window.addEventListener("online", () => check(true));
  return { check, opened, audioRequested, chapterEnded, chapterVisited, readingBoundary, sleepExpired, iconUrl };
})();
