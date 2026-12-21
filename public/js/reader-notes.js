const annotationColors = Object.keys(BookmarkStyle.colors);
let annotationSelection = null;
let annotationLoad = 0;
let annotationCommentRanges = [];
let annotationCommentsBySpan = new WeakMap();
let annotationTooltip = null;
let annotationHoverFrame = 0;

function hideAnnotationTooltip() {
  if (annotationTooltip) annotationTooltip.hidden = true;
}


function annotationTooltipPosition(rects, anchor, width, height, viewportWidth, viewportHeight) {
  const gap = 9, margin = 8;
  const clamp = (n, max) => Math.max(margin, Math.min(n, max - margin));
  const candidates = [
    [anchor.right + gap, clamp(anchor.top, viewportHeight - height)],
    [anchor.left - width - gap, clamp(anchor.top, viewportHeight - height)],
    [clamp(anchor.left, viewportWidth - width), anchor.top - height - gap],
    [clamp(anchor.left, viewportWidth - width), anchor.bottom + gap]
  ];
  const fits = ([x, y]) => x >= margin && y >= margin &&
    x + width <= viewportWidth - margin && y + height <= viewportHeight - margin;
  const overlaps = ([x, y]) => rects.some(r =>
    x < r.right && x + width > r.left && y < r.bottom && y + height > r.top);
  return candidates.find(p => fits(p) && !overlaps(p)) ||
    candidates.find(fits) ||
    [clamp(anchor.left, viewportWidth - width), clamp(anchor.bottom + gap, viewportHeight - height)];
}

async function loadReaderAnnotations(book) {
  const load = ++annotationLoad;
  try {
    const notes = await api("/api/books/" + encodeURIComponent(book.id) + "/annotations");
    if (currentBook !== book || load !== annotationLoad) return;
    book.annotations = Array.isArray(notes) ? notes : [];
    renderReaderHighlights();
    if (!$("#tocOverlay").classList.contains("hidden")) renderReaderToc();
    if (!$("#readerToolsOverlay").classList.contains("hidden") && !$("#annotationSearch").classList.contains("hidden"))
      readerRenderMarks();
  } catch (_) {   }
}

function renderReaderHighlights() {
  hideAnnotationTooltip();
  annotationCommentRanges = [];
  annotationCommentsBySpan = new WeakMap();
  const canHighlight = !!globalThis.CSS?.highlights && typeof Highlight !== "undefined";
  if (canHighlight) for (const color of annotationColors) CSS.highlights.delete("al-" + color);
  const flow = readerState.flow;
  if (!flow || !currentBook?.annotations?.length) return;
  const groups = canHighlight ? Object.fromEntries(annotationColors.map(c => [c, new Highlight()])) : null;
  const byChapter = new Map();
  const comments = new Map();
  for (const note of currentBook.annotations) {
    if (!annotationColors.includes(note.color)) continue;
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
      if (groups) groups[note.color].add(range);
      if (note.comment?.trim()) {
        if (!comments.has(note)) comments.set(note, []);
        comments.get(note).push(range);
        if (!annotationCommentsBySpan.has(span)) annotationCommentsBySpan.set(span, []);
        annotationCommentsBySpan.get(span).push({ note, range });
      }
    }
  }
  annotationCommentRanges = Array.from(comments, ([note, ranges]) => ({ note, ranges }));
  if (groups) for (const color of annotationColors) CSS.highlights.set("al-" + color, groups[color]);
}

function showAnnotationTooltip(x, y) {
  if (!annotationCommentRanges.length || !window.getSelection()?.isCollapsed ||
      document.querySelector(".overlay:not(.hidden)") || $("#readerView").classList.contains("hidden")) {
    hideAnnotationTooltip(); return;
  }
  const span = document.elementFromPoint(x, y)?.closest(".reader-segment");
  for (const entry of (span && annotationCommentsBySpan.get(span)) || []) {
    if (!Array.from(entry.range.getClientRects()).some(r =>
      x >= r.left && x <= r.right && y >= r.top && y <= r.bottom)) continue;
    const { note } = entry;
    const ranges = annotationCommentRanges.find(item => item.note === note)?.ranges || [];
    const rects = ranges.flatMap(range => Array.from(range.getClientRects()))
      .filter(r => r.width > 0 && r.height > 0);
    const anchor = rects.find(r => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom);
    if (!anchor) continue;
    if (!annotationTooltip) {
      annotationTooltip = document.createElement("div");
      annotationTooltip.className = "annotation-tooltip";
      annotationTooltip.setAttribute("role", "tooltip");
      document.body.appendChild(annotationTooltip);
    }
    if (annotationTooltip.textContent !== note.comment) annotationTooltip.textContent = note.comment;
    annotationTooltip.hidden = false;
    const box = annotationTooltip.getBoundingClientRect();
    const [left, top] = annotationTooltipPosition(rects, anchor, box.width, box.height,
      window.innerWidth, window.innerHeight);
    annotationTooltip.style.left = left + "px";
    annotationTooltip.style.top = top + "px";
    return;
  }
  hideAnnotationTooltip();
}

$("#readerContent")?.addEventListener("pointermove", e => {
  if (e.pointerType !== "mouse" && e.pointerType !== "pen") return;
  const { clientX, clientY } = e;
  if (annotationHoverFrame) cancelAnimationFrame(annotationHoverFrame);
  annotationHoverFrame = requestAnimationFrame(() => {
    annotationHoverFrame = 0;
    showAnnotationTooltip(clientX, clientY);
  });
});
$("#readerContent")?.addEventListener("pointerleave", () => {
  cancelAnimationFrame(annotationHoverFrame);
  annotationHoverFrame = 0;
  hideAnnotationTooltip();
});
window.addEventListener("resize", hideAnnotationTooltip);
document.addEventListener("scroll", hideAnnotationTooltip, true);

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
  if (document.querySelector("dialog[open]")) return hideAnnotationTools();
  const selection = window.getSelection();
  if (!currentBook || $("#readerView").classList.contains("hidden") || !selection ||
      selection.isCollapsed || !selection.rangeCount) return hideAnnotationTools();
  const range = selection.getRangeAt(0);
  const a = annotationEndpoint(range.startContainer, range.startOffset);
  const b = annotationEndpoint(range.endContainer, range.endOffset);
  if (!a || !b || a.ch !== b.ch || b.offset <= a.offset)
    return hideAnnotationTools();
  const selected = readerChapterText(a.ch).slice(a.offset, b.offset);
  const end = a.offset + selected.trimEnd().length;
  if (end <= a.offset || end - a.offset > 2000) return hideAnnotationTools();
  annotationSelection = { book: currentBook, chapterIndex: a.ch, start: a.offset, end };
  $("#annotationTools").classList.remove("hidden");
});
$("#annotationTools")?.addEventListener("pointerdown", e => e.preventDefault());
let annotationEditorState = null;
const annotationEditor = $("#annotationEditor");
const annotationEditorForm = $("#annotationEditorForm");

function openAnnotationEditor() {
  const selection = annotationSelection;
  if (!selection || selection.book !== currentBook || annotationEditor.open) return;
  const { book, chapterIndex, start, end } = selection;
  const existing = (book.annotations || []).find(n =>
    n.chapterIndex === chapterIndex && n.start === start && n.end === end) ||
    (book.annotations || []).find(n => n.chapterIndex === chapterIndex && n.start <= start && n.end >= end);
  annotationEditorState = { book, chapterIndex, start, end, existing };
  $("#annotationEditorTitle").textContent = existing ? "Изменить закладку" : "Новая закладка";
  $("#annotationEditorQuote").textContent = existing ? existing.quote : readerChapterText(chapterIndex).slice(start, end);
  $("#annotationEditorComment").value = existing?.comment || "";
  $("#annotationEditorError").hidden = true;
  bookmarkPickerFor("annotationBookmarkPicker").set(existing?.icon, existing?.color);
  $("#annotationEditorRemove").hidden = !existing;
  $("#annotationEditorSave").disabled = false;
  hideAnnotationTools();
  hideAnnotationTooltip();
  annotationEditor.showModal();
}

$("#annotationBookmark")?.addEventListener("click", openAnnotationEditor);
$("#annotationEditorClose")?.addEventListener("click", () => annotationEditor.close());
annotationEditor?.addEventListener("close", () => {
  annotationEditorState = null;
  window.getSelection()?.removeAllRanges();
  hideAnnotationTools();
});
annotationEditorForm?.addEventListener("submit", async e => {
  e.preventDefault();
  const state = annotationEditorState;
  if (!state || currentBook !== state.book) return;
  const { book, chapterIndex, start, end, existing } = state;
  const { color, icon } = bookmarkPickerFor("annotationBookmarkPicker").get();
  const comment = $("#annotationEditorComment").value.trim();
  const save = $("#annotationEditorSave");
  const errorMessage = $("#annotationEditorError");
  errorMessage.hidden = true;
  save.disabled = true;
  try {
    const url = "/api/books/" + encodeURIComponent(book.id) + "/annotations";
    if (existing) {
      await api(url + "/" + encodeURIComponent(existing.id), { method: "PATCH", body: JSON.stringify({ color, icon, comment }) });
      existing.color = color;
      existing.icon = icon;
      existing.comment = comment;
    } else {
      const note = await api(url, { method: "POST", body: JSON.stringify({ chapterIndex, start, end, color, icon, comment }) });
      (book.annotations ||= []).push(note);
    }
    if (currentBook === book) renderReaderHighlights();
    if (comment && typeof Achievements !== "undefined") Achievements.check(true);
    if (annotationEditorState === state) annotationEditor.close();
    showToast("Закладка сохранена", "ok");
  } catch (error) {
    const legacyStyle = !["yellow", "green", "blue", "pink"].includes(color) || icon !== "bookmark";
    errorMessage.textContent = error.message === "Неверное выделение" && legacyStyle
      ? "Сервер не принял значок или цвет. Перезапустите сервер и повторите сохранение."
      : error.message;
    errorMessage.hidden = false;
  }
  finally { save.disabled = false; }
});
$("#annotationEditorRemove")?.addEventListener("click", async () => {
  const state = annotationEditorState;
  if (!state?.existing || currentBook !== state.book) return;
  const button = $("#annotationEditorRemove");
  button.disabled = true;
  try {
    await api("/api/books/" + encodeURIComponent(state.book.id) + "/annotations/" + encodeURIComponent(state.existing.id), { method: "DELETE" });
    state.book.annotations = state.book.annotations.filter(n => n.id !== state.existing.id);
    if (currentBook === state.book) renderReaderHighlights();
    if (annotationEditorState === state) annotationEditor.close();
    showToast("Закладка снята", "ok");
  } catch (error) { showToast(error.message, "error"); }
  finally { button.disabled = false; }
});
$("#annotationRead")?.addEventListener("click", async () => {
  const selection = annotationSelection;
  if (!selection || selection.book !== currentBook) return;
  const { book, chapterIndex, start } = selection;
  const text = readerChapterText(chapterIndex);
  const leading = text.slice(start).match(/^\s*/)?.[0].length || 0;
  const offset = start + leading;
  const segments = collectSentencesFromChapter(chapterIndex).filter(s => !s.heading && s.end > offset);
  if (!segments.length) return showToast("Нет текста для озвучки", "error");
  if (segments[0].start < offset) {
    const first = segments[0];
    segments[0] = { ...first, start: offset, text: first.text.slice(offset - first.start) };
  }
  stopTts();
  ttsPicked = null;
  window.getSelection()?.removeAllRanges();
  hideAnnotationTools();
  const moved = await readerGoTo(chapterIndex, offset);
  if (moved && currentBook === book) beginQueue(segments);
});

function readerMarkElement(tag, className, text) {
  const el = document.createElement(tag);
  el.className = className;
  if (text != null) el.textContent = text;
  return el;
}

function readerMarkCard(kind, title, detail, location, jump) {
  const card = readerMarkElement("article", "reader-record");
  const main = readerMarkElement("button", "reader-record-main");
  main.type = "button";
  main.append(readerMarkElement("span", "reader-record-location", location));
  main.append(readerMarkElement("strong", "reader-record-title", title));
  if (detail) main.append(readerMarkElement("span", "reader-record-comment", detail));
  main.addEventListener("click", jump);
  const actions = readerMarkElement("div", "reader-record-actions");
  card.dataset.kind = kind;
  card.append(main, actions);
  return { card, actions };
}

function readerRecordAction(actions, label, handler) {
  const button = readerMarkElement("button", "reader-record-action", label);
  button.type = "button";
  button.addEventListener("click", handler);
  actions.append(button);
}

function appendAnnotationList(list, query = "") {
  const book = currentBook;
  const notes = (book?.annotations || []).filter(n =>
    [n.quote, n.comment, book.chapters[n.chapterIndex]?.title].join(" ").toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  for (const note of notes) {
    const location = book.chapters[note.chapterIndex]?.title || "Глава " + (note.chapterIndex + 1);
    const { card, actions } = readerMarkCard("notes", note.quote, note.comment, location,
      () => readerJump(note.chapterIndex, note.start));
    card.dataset.color = note.color;
    readerRecordAction(actions, "Изменить", () => {
      if (card.querySelector("form")) return;
      const form = readerMarkElement("form", "reader-record-editor");
      const comment = document.createElement("textarea");
      comment.value = note.comment || "";
      comment.placeholder = "Комментарий";
      comment.setAttribute("aria-label", "Комментарий");
      const color = document.createElement("select");
      color.setAttribute("aria-label", "Цвет выделения");
      for (const value of annotationColors) color.add(new Option(BookmarkStyle.colors[value][0], value, false, value === note.color));
      const icon = document.createElement("select");
      icon.setAttribute("aria-label", "Значок закладки");
      for (const [value, data] of Object.entries(BookmarkStyle.icons))
        icon.add(new Option(data[0], value, false, value === (note.icon || "bookmark")));
      const save = readerMarkElement("button", "btn-primary sm", "Сохранить");
      save.type = "submit";
      const cancel = readerMarkElement("button", "reader-record-action", "Отмена");
      cancel.type = "button";
      cancel.onclick = () => form.remove();
      form.append(comment, color, icon, save, cancel);
      form.onsubmit = async e => {
        e.preventDefault();
        save.disabled = true;
        try {
          await api("/api/books/" + book.id + "/annotations/" + note.id,
            { method: "PATCH", body: JSON.stringify({ color: color.value, icon: icon.value, comment: comment.value }) });
          note.color = color.value;
          note.icon = icon.value;
          note.comment = comment.value;
          renderReaderHighlights(); readerRenderMarks();
        } catch (error) { showToast(error.message, "error"); save.disabled = false; }
      };
      card.append(form);
      comment.focus();
    });
    readerRecordAction(actions, "Удалить", async () => {
      if (!confirm("Удалить выделение?")) return;
      try {
        await api("/api/books/" + book.id + "/annotations/" + note.id, { method: "DELETE" });
        book.annotations = book.annotations.filter(n => n.id !== note.id);
        renderReaderHighlights(); readerRenderMarks();
      } catch (error) { showToast(error.message, "error"); }
    });
    list.append(card);
  }
}
$("#annotationSearch")?.addEventListener("input", () => readerRenderMarks());

let fullscreenControlsTimer;
let fullscreenSwitchFrame;
function setReaderFullscreen(enabled) {
  const view = $("#readerView");
  cancelAnimationFrame(fullscreenSwitchFrame);
  view.classList.add("fullscreen-switching");
  view.classList.toggle("reader-fullscreen", enabled);
  $("#btnReaderFullscreen").setAttribute("aria-pressed", String(enabled));
  $("#btnReaderFullscreen use").setAttribute("href", enabled ? "#i-collapse" : "#i-expand");
  $("#exitReaderFullscreen").classList.toggle("hidden", !enabled);
  view.classList.remove("fullscreen-controls");
  clearTimeout(fullscreenControlsTimer);
  fullscreenSwitchFrame = requestAnimationFrame(() => {
    applyLayoutMode();
    fullscreenSwitchFrame = requestAnimationFrame(() => view.classList.remove("fullscreen-switching"));
  });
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
$("#btnReaderFullscreen")?.addEventListener("click", () => setReaderFullscreen(!$("#readerView").classList.contains("reader-fullscreen")));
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
  if (e.key === "Escape" && !document.querySelector("dialog[open]") && $("#readerView").classList.contains("reader-fullscreen") &&
      !document.querySelector(".overlay:not(.hidden)") && (typeof ttsStopped === "undefined" || ttsStopped)) {
    e.preventDefault(); e.stopImmediatePropagation(); setReaderFullscreen(false); return;
  }
  if (e.key.toLowerCase() !== "f" || e.ctrlKey || e.metaKey || e.altKey ||
      /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable ||
      $("#readerView").classList.contains("hidden") || document.querySelector(".overlay:not(.hidden), dialog[open]")) return;
  e.preventDefault();
  setReaderFullscreen(!$("#readerView").classList.contains("reader-fullscreen"));
}, true);
