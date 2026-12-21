const ReaderSync = (() => {
  const states = new WeakMap();
  let active = null;
  const dialog = () => document.getElementById("readerSyncOverlay");
  function state(book) {
    if (!states.has(book)) states.set(book, {
      version: book.positionVersion || 0, generation: 0, conflict: null
    });
    return states.get(book);
  }
  function accept(book, version) {
    if (Number.isSafeInteger(version)) {
      state(book).version = version;
      book.positionVersion = version;
    }
  }
  function show(book) {
    if (currentBook !== book || !state(book).conflict) return;
    active = book;
    const position = state(book).conflict;
    const title = book.chapters[position.chapterIndex]?.title || "Глава " + (position.chapterIndex + 1);
    document.getElementById("readerSyncDetails").textContent =
      "На другом устройстве сохранено: " + title + " · " + Math.floor(position.progress || 0) + "%";
    dialog().classList.remove("hidden");
    document.getElementById("readerSyncRemote").focus();
  }
  function conflict(book, position) {
    if (!position || !Number.isSafeInteger(position.positionVersion)) return;
    const s = state(book);
    s.conflict = position;
    s.generation++;
    if (currentBook === book) {
      clearTimeout(readerState.timer);
      show(book);
    }
  }
  async function resolve(useRemote) {
    const book = active;
    if (!book) return;
    const s = state(book), position = s.conflict;
    if (!position || currentBook !== book) return;
    accept(book, position.positionVersion);
    s.conflict = null;
    s.generation++;
    active = null;
    dialog().classList.add("hidden");
    if (useRemote) {
      const key = readerCheckpointKey();
      try { if (key) localStorage.removeItem(key); } catch (_) {}
      book.chapterIndex = position.chapterIndex;
      book.charOffset = position.charOffset;
      book.progress = position.progress;
      await readerGoTo(position.chapterIndex, position.charOffset, false);
    } else {
      await saveProgress();
    }
  }
  let checking = false;
  async function check() {
    const book = currentBook;
    if (checking || !book || document.visibilityState !== "visible" ||
        $("#readerView").classList.contains("hidden")) return;
    const s = state(book);
    if (s.conflict) return;
    checking = true;
    try {
      await readerState.saveChain;
      const version = s.version;
      const position = await api("/api/books/" + encodeURIComponent(book.id) + "/position");
      if (currentBook !== book || s.version !== version || s.conflict ||
          position.positionVersion === version) return;
      if (position.chapterIndex === readerState.chapter && position.charOffset === readerState.offset) {
        accept(book, position.positionVersion);
      } else conflict(book, position);
    } catch (_) {
    } finally { checking = false; }
  }
  document.addEventListener("DOMContentLoaded", () => {
    document.getElementById("readerSyncRemote").addEventListener("click", () => resolve(true));
    document.getElementById("readerSyncLocal").addEventListener("click", () => resolve(false));
    setInterval(check, 15000);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") check();
    });
  });
  return { state, accept, conflict, check };
})();
