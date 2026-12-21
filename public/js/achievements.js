const Achievements = (() => {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const key = () => currentUser?.id ? "al_achievement_events_" + currentUser.id : "";
  let busy = false, last = 0, pendingAudio = false, timer = 0, showing = false;
  const noticeQueue = [];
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
  function event(kind, bookId) {
    if (!key() || !bookId) return;
    save([...queue(), { id: id(), kind, bookId, at: Date.now(), timezone: zone }]);
    clearTimeout(timer); timer = setTimeout(() => check(true), 500);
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
    const medal = document.createElement("span"); medal.className = "achievement-medal"; medal.textContent = items[0].icon;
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
    let timeout;
    const remove = () => {
      clearTimeout(timeout); host.remove(); showing = false; showNext();
    };
    close.addEventListener("click", remove);
    text.addEventListener("click", () => { remove(); ReadingStats.open("", "achievements"); });
    timeout = setTimeout(remove, 8000);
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
  return { check, opened: bookId => event("open", bookId), audioRequested };
})();
