const annotationColors = ["yellow", "green", "blue", "pink"];
let annotationSelection = null;
let annotationLoad = 0;

async function loadReaderAnnotations(book) {
  const load = ++annotationLoad;
  try {
    const notes = await api("/api/books/" + encodeURIComponent(book.id) + "/annotations");
    if (currentBook !== book || load !== annotationLoad) return;
    book.annotations = Array.isArray(notes) ? notes : [];
    renderReaderHighlights();
    if (!$("#readerToolsOverlay").classList.contains("hidden") && !$("#annotationSearch").classList.contains("hidden"))
      readerRenderMarks();
  } catch (_) { /* Reading remains available if notes cannot be loaded. */ }
}

function renderReaderHighlights() {
  if (!globalThis.CSS?.highlights || typeof Highlight === "undefined") return;
  for (const color of annotationColors) CSS.highlights.delete("al-" + color);
  const flow = readerState.flow;
  if (!flow || !currentBook?.annotations?.length) return;
  const groups = Object.fromEntries(annotationColors.map(c => [c, new Highlight()]));
  const byChapter = new Map();
  for (const note of currentBook.annotations) {
    if (!groups[note.color]) continue;
    if (!byChapter.has(note.chapterIndex)) byChapter.set(note.chapterIndex, []);
    byChapter.get(note.chapterIndex).push(note);
  }
  for (const span of flow.querySelectorAll(".reader-segment")) {
    const ch = span.dataset.ch == null ? readerState.chapter : Number(span.dataset.ch);
    const notes = byChapter.get(ch);
    const node = span.firstChild;
    if (!notes || !node || node.nodeType !== Node.TEXT_NODE) continue;
    const start = Number(span.dataset.start), end = start + node.length;
    for (const note of notes) {
      const a = Math.max(start, note.start), b = Math.min(end, note.end);
      if (a >= b) continue;
      const range = document.createRange();
      range.setStart(node, a - start); range.setEnd(node, b - start);
      groups[note.color].add(range);
    }
  }
  for (const color of annotationColors) CSS.highlights.set("al-" + color, groups[color]);
}

function annotationEndpoint(node, offset) {
  const span = (node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement)?.closest(".reader-segment");
  if (!span || !readerState.flow?.contains(span)) return null;
  const range = document.createRange();
  range.selectNodeContents(span);
  try { range.setEnd(node, offset); } catch (_) { return null; }
  return { ch: span.dataset.ch == null ? readerState.chapter : Number(span.dataset.ch),
    offset: Number(span.dataset.start) + range.toString().length };
}
function hideAnnotationTools() {
  annotationSelection = null;
  $("#annotationTools").classList.add("hidden");
}
document.addEventListener("selectionchange", () => {
  const selection = window.getSelection();
  if (!currentBook || $("#readerView").classList.contains("hidden") || !selection ||
      selection.isCollapsed || !selection.rangeCount) return hideAnnotationTools();
  const range = selection.getRangeAt(0);
  const a = annotationEndpoint(range.startContainer, range.startOffset);
  const b = annotationEndpoint(range.endContainer, range.endOffset);
  if (!a || !b || a.ch !== b.ch || b.offset <= a.offset || b.offset - a.offset > 2000)
    return hideAnnotationTools();
  annotationSelection = { book: currentBook, chapterIndex: a.ch, start: a.offset, end: b.offset };
  $("#annotationTools").classList.remove("hidden");
});
$("#annotationTools")?.addEventListener("pointerdown", e => e.preventDefault());
async function saveAnnotation(color, withComment = false) {
  const selection = annotationSelection;
  if (!selection || selection.book !== currentBook) return;
  const comment = withComment ? prompt("Комментарий к выделению", "") : "";
  if (comment === null) return;
  try {
    const { book, ...position } = selection;
    const note = await api("/api/books/" + encodeURIComponent(book.id) + "/annotations", {
      method: "POST", body: JSON.stringify({ ...position, color, comment })
    });
    (book.annotations ||= []).push(note);
    window.getSelection()?.removeAllRanges();
    hideAnnotationTools();
    if (currentBook === book) renderReaderHighlights();
    showToast("Выделение сохранено", "ok");
  } catch (error) { showToast(error.message, "error"); }
}
$$('#annotationTools [data-color]').forEach(button =>
  button.addEventListener("click", () => saveAnnotation(button.dataset.color)));
$("#annotationComment")?.addEventListener("click", () => saveAnnotation("yellow", true));

function appendAnnotationList(list, query = "") {
  const notes = (currentBook?.annotations || []).filter(n =>
    (n.quote + " " + n.comment).toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  if (notes.length) list.append(readerToolsHeading("Заметки · " + notes.length));
  for (const note of notes) {
    const row = document.createElement("div");
    row.className = "reader-mark-row annotation-row";
    const jump = readerToolButton(note.quote.slice(0, 100), note.comment || "Выделение", () =>
      readerJump(note.chapterIndex, note.start));
    jump.dataset.color = note.color;
    row.appendChild(jump);
    const color = document.createElement("select");
    color.setAttribute("aria-label", "Цвет выделения");
    const names = { yellow: "Жёлтый", green: "Зелёный", blue: "Синий", pink: "Розовый" };
    for (const value of annotationColors) color.add(new Option(names[value], value, false, value === note.color));
    color.onchange = async () => {
      try {
        await api("/api/books/" + currentBook.id + "/annotations/" + note.id,
          { method: "PATCH", body: JSON.stringify({ color: color.value, comment: note.comment }) });
        note.color = color.value; jump.dataset.color = note.color; renderReaderHighlights();
      } catch (error) { color.value = note.color; showToast(error.message, "error"); }
    };
    row.appendChild(color);
    const edit = document.createElement("button");
    edit.type = "button"; edit.className = "btn-secondary sm"; edit.textContent = "Изменить";
    edit.onclick = async () => {
      const comment = prompt("Комментарий", note.comment || "");
      if (comment === null) return;
      try {
        await api("/api/books/" + currentBook.id + "/annotations/" + note.id,
          { method: "PATCH", body: JSON.stringify({ color: note.color, comment }) });
        note.comment = comment; readerRenderMarks();
      } catch (error) { showToast(error.message, "error"); }
    };
    const remove = document.createElement("button");
    remove.type = "button"; remove.className = "btn-secondary sm"; remove.textContent = "Удалить";
    remove.onclick = async () => {
      if (!confirm("Удалить выделение?")) return;
      const book = currentBook;
      try {
        await api("/api/books/" + book.id + "/annotations/" + note.id, { method: "DELETE" });
        book.annotations = book.annotations.filter(n => n.id !== note.id);
        renderReaderHighlights(); readerRenderMarks();
      } catch (error) { showToast(error.message, "error"); }
    };
    row.append(edit, remove); list.appendChild(row);
  }
}
$("#annotationSearch")?.addEventListener("input", () => readerRenderMarks());

let fullscreenControlsTimer;
let nativeReaderFullscreen = false;
let fullscreenAnimationTimer;
function setReaderFullscreen(enabled, requestNative = false) {
  const view = $("#readerView");
  clearTimeout(fullscreenAnimationTimer);
  view.classList.remove("fullscreen-entering", "fullscreen-leaving");
  view.classList.add(enabled ? "fullscreen-entering" : "fullscreen-leaving");
  fullscreenAnimationTimer = setTimeout(() => view.classList.remove("fullscreen-entering", "fullscreen-leaving"), 350);
  view.classList.toggle("reader-fullscreen", enabled);
  $("#btnReaderFullscreen").setAttribute("aria-pressed", String(enabled));
  $("#btnReaderFullscreen use").setAttribute("href", enabled ? "#i-collapse" : "#i-expand");
  $("#exitReaderFullscreen").classList.toggle("hidden", !enabled);
  view.classList.remove("fullscreen-controls");
  clearTimeout(fullscreenControlsTimer);
  if (enabled && requestNative && document.fullscreenEnabled && !document.fullscreenElement && document.documentElement.requestFullscreen) {
    nativeReaderFullscreen = true;
    document.documentElement.requestFullscreen().then(() => {
      if (!$("#readerView").classList.contains("reader-fullscreen") && document.fullscreenElement === document.documentElement)
        document.exitFullscreen().catch(() => {});
    }).catch(() => { nativeReaderFullscreen = false; });
  } else if (!enabled && nativeReaderFullscreen) {
    nativeReaderFullscreen = false;
    if (document.fullscreenElement === document.documentElement) document.exitFullscreen().catch(() => {});
  }
  if (enabled) revealFullscreenControls(true);
  requestAnimationFrame(applyLayoutMode);
}
function scheduleFullscreenControlsCollapse() {
  const view = $("#readerView");
  clearTimeout(fullscreenControlsTimer);
  fullscreenControlsTimer = setTimeout(() => {
    if (!view.classList.contains("reader-fullscreen")) return;
    if (document.querySelector(".overlay:not(.hidden), #ttsPanel:not(.hidden), #quickMenu:not(.hidden)") ||
        view.querySelector(".reader-header :focus-visible, .reader-bottom-bar :focus-visible")) {
      scheduleFullscreenControlsCollapse();
      return;
    }
    view.classList.remove("fullscreen-controls");
  }, 2500);
}
function revealFullscreenControls(force = false) {
  const view = $("#readerView");
  view.classList.toggle("fullscreen-controls", force || !view.classList.contains("fullscreen-controls"));
  clearTimeout(fullscreenControlsTimer);
  if (view.classList.contains("fullscreen-controls")) scheduleFullscreenControlsCollapse();
}
document.addEventListener("fullscreenchange", () => {
  if (nativeReaderFullscreen && !document.fullscreenElement) {
    nativeReaderFullscreen = false;
    setReaderFullscreen(false);
  }
});
$("#btnReaderFullscreen")?.addEventListener("click", () => setReaderFullscreen(!$("#readerView").classList.contains("reader-fullscreen"), true));
$("#exitReaderFullscreen")?.addEventListener("click", () => setReaderFullscreen(false));
$("#readerView .reader-header")?.addEventListener("pointerdown", () => {
  if ($("#readerView").classList.contains("reader-fullscreen")) scheduleFullscreenControlsCollapse();
});
$("#readerContent")?.addEventListener("click", e => {
  if (!$("#readerView").classList.contains("reader-fullscreen") || !window.getSelection()?.isCollapsed ||
      (typeof ttsPanelOpen !== "undefined" && ttsPanelOpen)) return;
  const rect = $("#readerContent").getBoundingClientRect();
  const fraction = (e.clientX - rect.left) / rect.width;
  if (fraction < .22) turnPage(-1);
  else if (fraction > .78) turnPage(1);
  else revealFullscreenControls();
});
document.addEventListener("keydown", e => {
  if (e.key === "Escape" && $("#readerView").classList.contains("reader-fullscreen") &&
      !document.querySelector(".overlay:not(.hidden)") && (typeof ttsStopped === "undefined" || ttsStopped)) {
    e.preventDefault(); e.stopImmediatePropagation(); setReaderFullscreen(false); return;
  }
  if (e.key.toLowerCase() !== "f" || e.ctrlKey || e.metaKey || e.altKey ||
      /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable ||
      $("#readerView").classList.contains("hidden") || document.querySelector(".overlay:not(.hidden)")) return;
  e.preventDefault();
  setReaderFullscreen(!$("#readerView").classList.contains("reader-fullscreen"), true);
}, true);
