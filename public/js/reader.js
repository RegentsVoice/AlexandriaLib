let pageMetrics = { mode: "pages" };
const readerState = {
  chapter: 0, offset: 0, page: 0, pages: 1, columns: 1,
  stride: 0, phase: 0, mainColumns: 1, previewChapter: null, previewComplete: false,
  history: [], flow: null, segments: [], segmentCache: new Map(), titleCache: new Map(), timer: null, saveChain: Promise.resolve()
};

function readerMode() {
  return ReaderText.layoutMode(settings.layoutMode || "spread",
    window.innerWidth, settings.fontSize || 18);
}

function canTurnPages() {
  return !isTtsActivelyPlaying();
}

function isTtsActivelyPlaying() {
  return typeof ttsStopped !== "undefined" && !ttsStopped && isSpeaking && ttsAudio && !ttsAudio.paused;
}

function readerChapterText(ch) {
  return currentBook?.chapters?.[ch]?.text || "";
}

function readerChapterSegments(ch) {
  if (!readerState.segmentCache.has(ch)) {
    readerState.segmentCache.set(ch, ReaderText.segments(readerChapterText(ch)).map(s => ({ ...s, ch })));
    if (readerState.segmentCache.size > 8) {
      for (const key of readerState.segmentCache.keys()) {
        if (key !== readerState.chapter && key !== ch) { readerState.segmentCache.delete(key); break; }
      }
    }
  }
  return readerState.segmentCache.get(ch);
}

function collectSentencesFromChapter(ch) {
  if (readerIsTitleOnly(ch)) return [];
  const segments = readerChapterSegments(ch);
  const text = readerChapterText(ch);
  const title = currentBook?.chapters?.[ch]?.title;
  const spoken = ReaderText.speechSegments(segments, text, title);
  if (ReaderText.isNumberedHeading(title) && text.split(/\r?\n/, 1)[0].trim() !== title.trim()) {
    spoken.unshift({ ch, si: segments.length, start: 0, end: 1, text: title, heading: true });
  }
  return spoken;
}

function readerIsTitleOnly(ch) {
  if (!ReaderLoader.loaded(currentBook, ch)) return !!currentBook?.chapters?.[ch]?.titleOnly;
  const prefix = readerTitlePrefix(ch);
  return prefix.count > 0 && !readerChapterText(ch).slice(prefix.end).trim();
}

function readerTitlePrefix(ch) {
  if (!readerState.titleCache.has(ch)) {
    readerState.titleCache.set(ch, ReaderText.titlePrefix(
      readerChapterText(ch), currentBook?.chapters?.[ch]?.title));
  }
  return readerState.titleCache.get(ch);
}

function collectFromPick(ch, si) {
  return collectSentencesFromChapter(ch).filter(s => s.si >= si);
}

function collectFromVisiblePage() {
  const segments = collectSentencesFromChapter(readerState.chapter);
  const first = segments.find(s => s.end > readerState.offset);
  if (!first) return [];
  return segments.slice(segments.indexOf(first)).map((s, i) => {
    if (i || s.heading || readerState.offset <= s.start) return s;
    const start = readerState.offset;
    return { ...s, start, text: s.text.slice(start - s.start) };
  });
}

function normSentenceText(s) {
  return String(s || "").replace(/\s+/g, " ").trim();
}

function readerMakeFlow() {
  const viewport = $("#readerContent");
  const text = readerChapterText(readerState.chapter);
  const flow = document.createElement("article");
  flow.className = "reader-flow";
  if (readerState.chapter > 0 && readerIsTitleOnly(readerState.chapter - 1)) {
    const section = document.createElement("div");
    section.className = "reader-section-label";
    section.textContent = currentBook.chapters[readerState.chapter - 1].title;
    flow.appendChild(section);
  }
  const title = document.createElement("h2");
  title.className = "reader-flow-title";
  title.textContent = currentBook.chapters[readerState.chapter]?.title || "";
  const paragraphs = ReaderText.paragraphs(text);
  const prefix = readerTitlePrefix(readerState.chapter);
  const titleInText = prefix.count > 0;
  if (title.textContent && !titleInText) flow.appendChild(title);
  readerState.segments = readerChapterSegments(readerState.chapter);
  let index = 0;
  for (const [paragraphIndex, paragraph] of paragraphs.entries()) {
    const p = document.createElement(titleInText && paragraphIndex === 0 ? "h2" : "p");
    if (titleInText && paragraphIndex === 0) p.className = "reader-flow-title";
    if (paragraphIndex > 0 && paragraphIndex < prefix.count) p.className = "reader-duplicate-title";
    while (index < readerState.segments.length) {
      const segment = readerState.segments[index];
      if (segment.start >= paragraph.end) break;
      const span = document.createElement("span");
      span.className = "reader-segment";
      span.dataset.si = String(segment.si);
      span.dataset.start = String(segment.start);
      span.textContent = segment.text;
      p.appendChild(span);
      index++;
    }
    flow.appendChild(p);
  }
  viewport.replaceChildren(flow);
  readerState.flow = flow;
}

function readerNextContentChapter(ch) {
  for (let next = ch + 1; next < (currentBook?.chapters?.length || 0); next++) {
    if (!readerIsTitleOnly(next) && (currentBook.chapters[next].length || readerChapterText(next).trim())) return next;
  }
  return null;
}

function readerAppendPreview(ch) {
  const section = document.createElement("section");
  section.className = "reader-preview";
  section.dataset.chapter = String(ch);
  const title = currentBook.chapters[ch]?.title || "";
  const text = readerChapterText(ch);
  const prefix = readerTitlePrefix(ch);
  if (title && !prefix.count) {
    const heading = document.createElement("h2");
    heading.className = "reader-flow-title";
    heading.textContent = title;
    section.appendChild(heading);
  }
  const segments = readerChapterSegments(ch);
  let index = 0;
  for (const [i, paragraph] of ReaderText.paragraphs(text).entries()) {
    const p = document.createElement(prefix.count && i === 0 ? "h2" : "p");
    if (prefix.count && i === 0) p.className = "reader-flow-title";
    if (i > 0 && i < prefix.count) p.className = "reader-duplicate-title";
    while (index < segments.length && segments[index].start < paragraph.end) {
      const segment = segments[index++];
      const span = document.createElement("span");
      span.className = "reader-segment";
      span.dataset.si = String(segment.si);
      span.dataset.start = String(segment.start);
      span.dataset.ch = String(ch);
      span.textContent = segment.text;
      p.appendChild(span);
    }
    section.appendChild(p);
  }
  readerState.flow.appendChild(section);
  return section;
}

function readerSpanAt(offset) {
  const segments = readerState.segments;
  let lo = 0, hi = segments.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const s = segments[mid];
    if (offset < s.start) hi = mid - 1;
    else if (offset >= s.end) lo = mid + 1;
    else return readerVisibleSpan(s);
  }
  const s = segments[Math.min(lo, segments.length - 1)];
  return s ? readerVisibleSpan(s) : null;
}

function readerVisibleSpan(segment) {
  const span = readerState.flow?.querySelector('[data-si="' + segment.si + '"]');
  if (span?.closest(".reader-duplicate-title")) {
    return readerState.flow.querySelector(".reader-flow-title .reader-segment");
  }
  return span;
}

function readerCharRect(span, index = 0) {
  if (!span?.firstChild) return null;
  const length = span.firstChild.textContent.length;
  if (!length) return null;
  const range = document.createRange();
  const i = Math.max(0, Math.min(index, length - 1));
  range.setStart(span.firstChild, i);
  range.setEnd(span.firstChild, i + 1);
  return range.getBoundingClientRect();
}

function readerColumnAt(span, index = 0) {
  const rect = readerCharRect(span, index);
  const base = readerState.flow?.getBoundingClientRect();
  if (!rect || !base || !readerState.stride) return 0;
  return Math.max(0, Math.floor((rect.left - base.left + 1) / readerState.stride));
}



function readerSpeechEnd(ch, si, start, end, page = readerState.page) {
  if (readerMode() === "scroll" || !readerState.stride || !readerState.flow) return end;
  const span = ch === readerState.chapter
    ? readerState.flow.querySelector('.reader-segment:not([data-ch])[data-si="' + si + '"]')
    : readerState.flow.querySelector('.reader-preview[data-chapter="' + ch + '"] [data-si="' + si + '"]');
  if (!span) return end;
  const base = Number(span.dataset.start);
  const target = (page + 1) * readerState.columns + readerState.phase;
  let lo = Math.max(start, base), hi = Math.min(end, base + span.textContent.length);
  let probe = hi - 1;
  while (probe > lo && /\s/.test(span.textContent[probe - base])) probe--;
  if (lo >= hi || readerColumnAt(span, probe - base) < target) return end;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (readerColumnAt(span, mid - base) < target) lo = mid + 1;
    else hi = mid;
  }
  return lo > start ? lo : end;
}

function readerLastColumn(container) {
  const spans = container.querySelectorAll(".reader-segment");
  const base = readerState.flow.getBoundingClientRect();
  for (let i = spans.length - 1; i >= 0; i--) {
    const rects = [...spans[i].getClientRects()];
    if (rects.length) return Math.max(0, Math.floor(
      (rects[rects.length - 1].left - base.left + 1) / readerState.stride));
  }
  return 0;
}

function readerPositionPage(offset) {
  const span = readerSpanAt(offset);
  if (!span) return 0;
  const column = readerColumnAt(span, offset - Number(span.dataset.start));
  return Math.max(0, Math.floor((column - readerState.phase) / readerState.columns));
}

function readerPageStart(page) {
  const target = page * readerState.columns + readerState.phase;
  const spans = readerState.flow?.querySelectorAll(".reader-segment:not([data-ch])") || [];
  const base = readerState.flow?.getBoundingClientRect();
  if (!base || !readerState.stride || !spans.length) return 0;
  let left = 0, right = spans.length;
  while (left < right) {
    const mid = (left + right) >> 1;
    const rects = [...spans[mid].getClientRects()];
    const last = rects[rects.length - 1];
    const column = last ? Math.floor((last.left - base.left + 1) / readerState.stride) : -1;
    if (column < target) left = mid + 1;
    else right = mid;
  }
  if (left < spans.length) {
    const span = spans[left];
    const rects = [...span.getClientRects()];
    let lo = 0, hi = Math.max(0, span.textContent.length - 1);
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (readerColumnAt(span, mid) < target) lo = mid + 1;
      else hi = mid;
    }
    return Number(span.dataset.start) + lo;
  }
  return 0;
}

function readerMeasure() {
  const viewport = $("#readerContent");
  const flow = readerState.flow;
  if (!flow || !viewport.clientWidth || !viewport.clientHeight) return;
  const mode = readerMode();
  pageMetrics.mode = mode === "scroll" ? "scroll" : "pages";
  viewport.dataset.mode = mode;
  readerState.columns = mode === "spread" ? 2 : 1;
  if (mode !== "spread") readerState.phase = 0;
  flow.querySelector(".reader-preview")?.remove();
  readerState.previewChapter = null;
  readerState.previewComplete = false;
  flow.style.transform = "";
  if (mode === "scroll") {
    readerState.pages = 1;
    readerState.stride = 0;
    renderReaderHighlights();
    return;
  }
  const gap = mode === "spread" ? 48 : 0;
  const width = (viewport.clientWidth - gap * (readerState.columns - 1)) / readerState.columns;
  flow.style.setProperty("--column-width", Math.max(1, width) + "px");
  flow.style.setProperty("--column-gap", gap + "px");
  flow.style.setProperty("--reader-columns", String(readerState.columns));
  readerState.stride = width + gap;
  const count = readerLastColumn(flow) + 1;
  readerState.mainColumns = count;
  readerState.phase = Math.min(readerState.phase, count - 1);
  readerState.pages = Math.max(1, Math.ceil((count - readerState.phase) / readerState.columns));
  if (mode === "spread" && (count - readerState.phase) % 2 === 1) {
    const next = readerNextContentChapter(readerState.chapter);
    if (next !== null && ReaderLoader.loaded(currentBook, next)) {
      readerState.previewChapter = next;
      const preview = readerAppendPreview(next);
      readerState.previewComplete = readerLastColumn(preview) <= count;
    }
  }
  renderReaderHighlights();
}

function readerShowOffset(offset) {
  const viewport = $("#readerContent");
  const flow = readerState.flow;
  if (!flow) return;
  if (readerMode() === "scroll") {
    const span = readerSpanAt(offset);
    if (span) {
      const rect = readerCharRect(span, offset - Number(span.dataset.start));
      if (rect) viewport.scrollTop += rect.top - viewport.getBoundingClientRect().top;
    } else viewport.scrollTop = 0;
    readerState.page = 0;
  } else {
    viewport.scrollLeft = 0;
    readerState.page = Math.min(readerState.pages - 1, readerPositionPage(offset));
    readerTransform();
  }
  updatePageIndicator();
}

function readerTransform() {
  if (readerState.flow && readerMode() !== "scroll") {
    readerState.flow.style.transform = "translateX(" +
      (-(readerState.page * readerState.columns + readerState.phase) * readerState.stride) + "px)";
  }
}

let readerNavigation = 0;
function readerLoading(visible) {
  const status = $("#readerLoadStatus");
  if (status) status.hidden = !visible;
}
async function readerGoTo(ch, offset = 0, save = true, phase = 0) {
  if (!currentBook?.chapters?.length) return;
  const book = currentBook;
  const navigation = ++readerNavigation;
  readerLoading(false);
  ch = Math.max(0, Math.min(currentBook.chapters.length - 1, Math.trunc(ch) || 0));
  const direction = ch < readerState.chapter ? -1 : 1;
  while (readerIsTitleOnly(ch) && ch + direction >= 0 && ch + direction < currentBook.chapters.length) {
    ch += direction;
    offset = direction > 0 ? 0 : (book.chapters[ch].length ?? readerChapterText(ch).length);
  }
  if (!ReaderLoader.loaded(book, ch)) {
    const timer = setTimeout(() => { if (navigation === readerNavigation && currentBook === book) readerLoading(true); }, 200);
    try { await ReaderLoader.ensure(book, ch); }
    catch (error) { if (navigation === readerNavigation) showToast(error.message, "error"); return false; }
    finally { clearTimeout(timer); if (navigation === readerNavigation) readerLoading(false); }
    if (currentBook !== book || navigation !== readerNavigation) return false;
  }
  ReaderLoader.focus(book, ch);
  offset = Math.max(0, Math.min(readerChapterText(ch).length, Math.trunc(offset) || 0));
  const changed = ch !== readerState.chapter || !readerState.flow;
  readerState.chapter = ch;
  if (changed && typeof Achievements !== "undefined") Achievements.chapterVisited(book, ch);
  if (changed) readerState.phase = phase;
  readerState.offset = offset;
  currentChapterIndex = ch;
  if (changed) {
    readerMakeFlow();
    readerMeasure();
  }
  readerShowOffset(offset);
  if (save) saveProgressDebounced();
  readerWarmNeighbors(book, ch);
  return true;
}

function readerWarmNeighbors(book, ch) {
  const next = readerNextContentChapter(ch);
  const needsPreview = next !== null && !ReaderLoader.loaded(book, next);
  (async () => {
    for (const i of [...new Set([next, ch - 1])]) {
      if (currentBook !== book || readerState.chapter !== ch) return;
      try { if (i !== null && i >= 0) await ReaderLoader.prefetch(book, i, ch); }
      catch (_) { continue; }
      if (currentBook !== book || readerState.chapter !== ch || !readerState.flow) return;
      if (i === next && needsPreview && ReaderLoader.loaded(book, next) &&
          readerMode() === "spread" && readerState.previewChapter === null) {
        const offset = readerState.offset;
        readerMeasure();
        readerShowOffset(offset);
      }
    }
  })();
}

function applyLayoutMode() {
  if (!currentBook || $("#readerView")?.classList.contains("hidden")) return;
  if (!readerState.flow) return;
  const offset = readerState.offset;
  readerState.phase = 0;
  readerMeasure();
  if (readerMode() === "spread" && offset > 0) {
    const span = readerSpanAt(offset);
    if (span) {
      readerState.phase = readerColumnAt(span, offset - Number(span.dataset.start)) % 2;
      readerMeasure();
    }
  }
  readerShowOffset(offset);
}

function readerNextSpreadChapter() {
  const preview = readerState.previewChapter;
  if (preview === null) return { ch: readerNextContentChapter(readerState.chapter), phase: 0 };
  if (readerState.previewComplete) return { ch: readerNextContentChapter(preview), phase: 0 };
  return { ch: preview, phase: 1 };
}

async function turnPage(direction) {
  if (!currentBook || !canTurnPages()) return;
  if (readerMode() === "scroll") {
    const viewport = $("#readerContent");
    if (direction > 0 && viewport.scrollTop + viewport.clientHeight >= viewport.scrollHeight - 2) {
      if (readerState.chapter + 1 < currentBook.chapters.length) readerGoTo(readerState.chapter + 1, 0);
    } else if (direction < 0 && viewport.scrollTop <= 2) {
      if (readerState.chapter > 0) {
        const ch = readerState.chapter - 1;
        await readerGoTo(ch, currentBook.chapters[ch].length ?? readerChapterText(ch).length);
      }
    } else viewport.scrollBy({ top: direction * viewport.clientHeight * 0.85, behavior: "smooth" });
    return;
  }
  const page = readerState.page + direction;
  if (page < 0) {
    const previous = readerState.history[readerState.history.length - 1];
    if (previous?.to === readerState.chapter) {
      readerState.history.pop();
      readerGoTo(previous.ch, previous.offset, true, previous.phase);
      return;
    }
    if (readerState.chapter > 0) {
      const ch = readerState.chapter - 1;
      await readerGoTo(ch, currentBook.chapters[ch].length ?? readerChapterText(ch).length);
    }
    return;
  }
  if (page >= readerState.pages) {
    const next = readerNextSpreadChapter();
    if (next.ch !== null) {
      readerState.history.push({ ch: readerState.chapter, offset: readerState.offset,
        phase: readerState.phase, to: next.ch });
      if (readerState.history.length > 500) readerState.history.shift();
      if (!await readerGoTo(next.ch, 0, false, next.phase)) return;
      if (readerState.phase) {
        readerState.offset = readerPageStart(0);
        readerShowOffset(readerState.offset);
      }
      saveProgressDebounced();
    } else {
      readerState.offset = readerChapterText(readerState.chapter).length;
      saveProgress();
    }
    return;
  }
  readerState.page = page;
  readerState.offset = readerPageStart(page);
  readerTransform();
  updatePageIndicator();
  saveProgressDebounced();
}

function scrollToChapter(ch) { readerGoTo(ch, 0); }
function restoreReadingView() { clearHighlight(); }

function updatePageIndicator() {
  if (typeof StatsTracker !== "undefined") StatsTracker.sample();
  if (!currentBook) return;
  if (typeof Achievements !== "undefined" && readerState.flow) {
    let first = 0;
    while (first < currentBook.chapters.length - 1 && readerIsTitleOnly(first)) first++;
    Achievements.readingBoundary(currentBook, readerState.chapter === first && readerState.offset === 0,
      !!readerCompletedPosition());
  }
  const chapters = currentBook.chapters || [];
  const visibleEnd = readerMode() === "scroll" ? readerState.offset
    : readerState.page >= readerState.pages - 1
      ? readerChapterText(readerState.chapter).length
      : readerPageStart(readerState.page + 1);
  const endChapter = readerState.page >= readerState.pages - 1 && readerState.previewComplete
    ? readerState.previewChapter : readerState.chapter;
  const endOffset = endChapter !== readerState.chapter ? readerChapterText(endChapter).length : visibleEnd;
  if (typeof Achievements !== "undefined" && endChapter != null &&
      endOffset >= readerChapterText(endChapter).length && endOffset > 0) {
    Achievements.chapterEnded(currentBook, endChapter);
  }
  const progress = ReaderText.progression(chapters, endChapter, endOffset) * 100;
  const percent = progress > 0 && progress < 1 ? "<1%" : Math.floor(progress) + "%";
  const indicator = $("#pageIndicator");
  if (indicator) {
    const parts = [];
    if (settings.showChapterPages) {
      const scroll = readerMode() === "scroll";
      const total = scroll ? Math.max(1, Math.ceil(readerChapterText(readerState.chapter).length / 1800)) : readerState.mainColumns;
      const page = scroll ? Math.max(1, Math.ceil(readerState.offset / 1800))
        : Math.min(total, readerState.page * readerState.columns + readerState.phase + 1);
      parts.push("Гл. " + page + " / " + total + " стр.");
    }
    if (settings.showBookPages !== false) {
      const pages = ReaderText.bookPages(chapters, endChapter ?? readerState.chapter, endOffset);
      parts.push("Кн. " + pages.current + " / " + pages.total + " стр.");
    }
    if (settings.showBookPercent) parts.push(percent);
    indicator.textContent = parts.join(" · ");
    indicator.hidden = !parts.length;
    indicator.title = "Прогресс чтения";
  }
  const chapter = $("#readerBarChapter");
  if (chapter) chapter.textContent = chapters[readerState.chapter]?.title || "";
  const bar = $("#readerBottomBar");
  if (bar) {
    bar.style.setProperty("--reading-progress", progress.toFixed(2) + "%");
    bar.classList.toggle("show-reading-progress", settings.showBookPages !== false || !!settings.showBookPercent);
  }
  const prev = $("#readerPrev");
  const next = $("#readerNext");
  if (prev) prev.disabled = readerMode() !== "scroll" && readerState.chapter === 0 && readerState.page === 0;
  if (next) next.disabled = readerMode() !== "scroll" &&
    readerState.page >= readerState.pages - 1 && readerNextSpreadChapter().ch === null;
  if (typeof updateReaderBarTts === "function") updateReaderBarTts();
}

function saveProgressDebounced() {
  writeReaderCheckpoint();
  clearTimeout(readerState.timer);
  readerState.timer = setTimeout(saveProgress, 700);
}

function readerCheckpointKey() {
  return currentUser && currentBook ? "al_pending_" + currentUser.id + "_" + currentBook.id : null;
}
function readerCompletedPosition() {
  if (!currentBook || !readerState.flow) return null;
  const chapter = readerState.chapter;
  if (readerMode() === "scroll") {
    const viewport = $("#readerContent");
    if (viewport.scrollTop + viewport.clientHeight < viewport.scrollHeight - 2 ||
        readerNextContentChapter(chapter) !== null) return null;
    return { chapterIndex: chapter, charOffset: readerChapterText(chapter).length };
  }
  if (readerState.page < readerState.pages - 1) return null;
  const endChapter = readerState.previewComplete ? readerState.previewChapter : chapter;
  if (endChapter == null || readerNextContentChapter(endChapter) !== null) return null;
  return { chapterIndex: endChapter, charOffset: readerChapterText(endChapter).length };
}
function writeReaderCheckpoint() {
  const key = readerCheckpointKey();
  if (!key) return null;
  const completed = readerCompletedPosition();
  const ch = completed?.chapterIndex ?? readerState.chapter;
  const offset = completed?.charOffset ?? readerState.offset;
  const body = { chapterIndex: ch, charOffset: offset, positionVersion: ReaderSync.state(currentBook).version,
    progress: completed ? 100 : Math.floor(ReaderText.progression(currentBook.chapters, ch, offset) * 100),
    lastTts: currentBook.lastTts || null };
  const value = JSON.stringify(body);
  try { localStorage.setItem(key, value); } catch (_) {}
  return { key, value, body };
}
function clearReaderCheckpoint(checkpoint) {
  if (!checkpoint) return;
  try {
    if (localStorage.getItem(checkpoint.key) === checkpoint.value) localStorage.removeItem(checkpoint.key);
  } catch (_) {}
}
function saveProgress() {
  clearTimeout(readerState.timer);
  const book = currentBook;
  if (!book) return Promise.resolve();
  const sync = ReaderSync.state(book);
  const checkpoint = writeReaderCheckpoint();
  if (!checkpoint || sync.conflict) return Promise.resolve();
  const generation = sync.generation;
  readerState.saveChain = readerState.saveChain.catch(() => {}).then(async () => {
    if (sync.conflict || sync.generation !== generation) return;
    const body = { ...checkpoint.body, positionVersion: sync.version };
    try {
      const result = await api("/api/books/" + encodeURIComponent(book.id) + "/progress", {
        method: "PUT", body: JSON.stringify(body)
      });
      ReaderSync.accept(book, result.positionVersion);
      clearReaderCheckpoint(checkpoint);
      book.chapterIndex = body.chapterIndex;
      book.charOffset = body.charOffset;
      book.progress = body.progress;
      if (body.progress === 100 && book.status !== "finished") {
        book.status = "finished";
        if (typeof Achievements !== "undefined") Achievements.check(true);
      }
    } catch (error) {
      if (error.status === 409 && error.data?.position) ReaderSync.conflict(book, error.data.position);
      else if (currentBook === book && typeof showToast === "function") showToast("Не удалось сохранить позицию", "error");
    }
  });
  return readerState.saveChain;
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden" && currentBook &&
      !$("#readerView").classList.contains("hidden")) saveProgress();
});
window.addEventListener("pagehide", () => {
  if (!currentBook || $("#readerView").classList.contains("hidden")) return;
  const checkpoint = writeReaderCheckpoint();
  if (!checkpoint || ReaderSync.state(currentBook).conflict) return;
  fetch("/api/books/" + currentBook.id + "/progress", {
    method: "PUT", credentials: "same-origin", keepalive: true,
    headers: { "Content-Type": "application/json" }, body: checkpoint.value
  }).then(response => { if (response.ok) clearReaderCheckpoint(checkpoint); }).catch(() => {});
});

let readerOpenRequest = 0;
async function openBook(id) {
  const request = ++readerOpenRequest;
  stopTts(false);
  const book = await api("/api/books/" + encodeURIComponent(id) + "/manifest");
  const initial = Math.max(0, Math.min(book.chapters.length - 1, book.chapterIndex || 0));
  await ReaderLoader.ensure(book, initial);
  if (request !== readerOpenRequest) return;
  if (book.status !== "reading") {
    try {
      const result = await api("/api/books/" + encodeURIComponent(id), {
        method: "PATCH", body: JSON.stringify({ status: "reading" })
      });
      book.positionVersion = result.positionVersion || 0;
      book.status = "reading";
    } catch (error) {
      showToast(error.message || "Не удалось обновить статус чтения", "error");
    }
    if (request !== readerOpenRequest) return;
  }
  currentBook = book;
  if (typeof Achievements !== "undefined") Achievements.opened(book.id);
  loadReaderAnnotations(book);
  let resume = null;
  try {
    const key = readerCheckpointKey();
    const pending = key && JSON.parse(localStorage.getItem(key) || "null");
    if (pending && Number.isInteger(pending.chapterIndex) && pending.chapterIndex >= 0 &&
        pending.chapterIndex < book.chapters.length && Number.isInteger(pending.charOffset) && pending.charOffset >= 0) {
      if (pending.chapterIndex === book.chapterIndex && pending.charOffset === book.charOffset) localStorage.removeItem(key);
      else if (confirm("На этом устройстве осталась несохранённая позиция. Продолжить с неё?")) resume = pending;
      else localStorage.removeItem(key);
    }
  } catch (_) {}
  readerState.flow = null;
  readerState.segmentCache.clear();
  readerState.titleCache.clear();
  readerState.history = [];
  readerState.phase = 0;
  readerState.chapter = 0;
  readerState.offset = 0;
  $("#libraryView").classList.add("hidden");
  $("#bookDetailView").classList.add("hidden");
  $("#readerView").classList.remove("hidden");
  $("#readerTitle").textContent = book.title;
  $("#readerAuthor").textContent = book.author || "";
  await readerGoTo(resume?.chapterIndex ?? book.chapterIndex ?? 0, resume?.charOffset ?? book.charOffset ?? 0, !!resume);
  if (readerMode() === "spread" && readerState.offset > 0) {
    const span = readerSpanAt(readerState.offset);
    if (span) {
      readerState.phase = readerColumnAt(span, readerState.offset - Number(span.dataset.start)) % 2;
      readerMeasure();
      readerShowOffset(readerState.offset);
    }
  }
  if (document.fonts?.ready) document.fonts.ready.then(applyLayoutMode);
}

function highlightSentence(ch, si, offset = null) {
  if (si === readerChapterSegments(ch).length && ReaderText.isNumberedHeading(currentBook?.chapters?.[ch]?.title)) {
    if (ch === readerState.previewChapter) {
      const heading = readerState.flow?.querySelector(".reader-preview .reader-flow-title");
      const viewport = $("#readerContent").getBoundingClientRect();
      if (heading && [...heading.getClientRects()].some(r => r.right > viewport.left && r.left < viewport.right)) {
        clearHighlight();
        heading.classList.add("active");
        return;
      }
    }
    if (ch !== readerState.chapter || readerState.page > 0) {
      readerGoTo(ch, 0).then(() => highlightSentence(ch, si)); return;
    }
    clearHighlight();
    readerState.flow?.querySelector(".reader-flow-title")?.classList.add("active");
    return;
  }
  const segment = readerChapterSegments(ch)[si];
  if (!segment) return;
  const position = offset == null ? segment.start : Math.max(segment.start, Math.min(offset, segment.end - 1));
  if (ch === readerState.previewChapter) {
    const preview = readerState.flow?.querySelector('.reader-preview [data-si="' + si + '"]');
    const viewport = $("#readerContent").getBoundingClientRect();
    const rect = readerCharRect(preview, position - segment.start);
    if (rect && rect.right > viewport.left && rect.left < viewport.right) {
      clearHighlight();
      preview.classList.add("active");
      return;
    }
  }
  const visible = ch === readerState.chapter && (readerMode() === "scroll" ||
    readerPositionPage(position) === readerState.page);
  if (!visible) readerGoTo(ch, position);
  else {
    readerState.offset = position;
    saveProgressDebounced();
  }
  clearHighlight();
  const span = readerState.flow?.querySelector('[data-si="' + si + '"]');
  if (span) {
    span.classList.add("active");
    if (readerMode() === "scroll") {
      const r = span.getBoundingClientRect(), v = $("#readerContent").getBoundingClientRect();
      if (r.top < v.top || r.bottom > v.bottom) span.scrollIntoView({ block: "nearest" });
    }
  }
}

function clearHighlight() {
  readerState.flow?.querySelectorAll(".reader-segment.active, .reader-flow-title.active").forEach(el => el.classList.remove("active"));
}

$("#readerContent")?.addEventListener("click", e => {
  const span = e.target.closest(".reader-segment");
  if (!span || !window.getSelection()?.isCollapsed) return;
  if (typeof ttsPanelOpen !== "undefined" && ttsPanelOpen) {
    ttsPicked = { ch: span.dataset.ch == null ? readerState.chapter : Number(span.dataset.ch),
      si: Number(span.dataset.si), text: span.textContent };
    startTtsFromPick();
  }
});

$("#readerContent")?.addEventListener("scroll", () => {
  if (!currentBook || readerMode() !== "scroll" || !readerState.flow) return;
  const viewport = $("#readerContent").getBoundingClientRect();
  const spans = readerState.flow.querySelectorAll(".reader-segment");
  for (const span of spans) {
    if (span.getBoundingClientRect().bottom >= viewport.top + 1) {
      readerState.offset = Number(span.dataset.start);
      break;
    }
  }
  const el = $("#readerContent");
  if (el.scrollTop + el.clientHeight >= el.scrollHeight - 2) {
    readerState.offset = readerChapterText(readerState.chapter).length;
  }
  updatePageIndicator();
  saveProgressDebounced();
}, { passive: true });

let tocMarkerObserver = null;
let tocMarkerTooltip = null;
let tocTooltipTimer = 0;
function hideTocMarkerTooltip() {
  clearTimeout(tocTooltipTimer);
  if (tocMarkerTooltip) tocMarkerTooltip.hidden = true;
}
function deferHideTocMarkerTooltip() {
  clearTimeout(tocTooltipTimer);
  tocTooltipTimer = setTimeout(hideTocMarkerTooltip, 180);
}
function showTocMarkerTooltip(button, source, comment) {
  clearTimeout(tocTooltipTimer);
  if (!tocMarkerTooltip) {
    tocMarkerTooltip = document.createElement("div");
    tocMarkerTooltip.className = "annotation-tooltip toc-marker-tooltip";
    tocMarkerTooltip.setAttribute("role", "tooltip");
    tocMarkerTooltip.addEventListener("pointerenter", () => clearTimeout(tocTooltipTimer));
    tocMarkerTooltip.addEventListener("pointerleave", hideTocMarkerTooltip);
    document.body.append(tocMarkerTooltip);
  }
  const section = (title, text) => {
    const block = document.createElement("div");
    const heading = document.createElement("span");
    heading.className = "toc-tooltip-heading";
    heading.textContent = title;
    const body = document.createElement("div");
    body.className = "toc-tooltip-text";
    body.textContent = text;
    block.append(heading, body);
    return block;
  };
  tocMarkerTooltip.replaceChildren(section("Фрагмент", source));
  if (comment?.trim()) tocMarkerTooltip.append(section("Комментарий", comment));
  tocMarkerTooltip.hidden = false;
  const anchor = button.getBoundingClientRect();
  const box = tocMarkerTooltip.getBoundingClientRect();
  const [x, y] = annotationTooltipPosition([anchor], anchor, box.width, box.height, innerWidth, innerHeight);
  tocMarkerTooltip.style.left = x + "px";
  tocMarkerTooltip.style.top = y + "px";
}
function layoutTocMarkers(track) {
  const width = track.clientWidth;
  const rail = track.querySelector(".toc-marker-rail");
  if (!width || !rail) return;
  const markers = [...rail.children];
  const sizes = markers.map(marker => marker.offsetWidth);
  if (markers.length === 1) {
    markers[0].style.left = Math.max(0, width - sizes[0]) + "px";
    rail.style.width = width + "px";
    return;
  }
  const baseWidth = Math.max(width, sizes.reduce((sum, size) => sum + size + 6, 0) - 6);
  let end = -6;
  for (const [index, marker] of markers.entries()) {
    const proportional = Number(marker.dataset.ratio) * Math.max(0, baseWidth - sizes[index]);
    const x = Math.max(proportional, end + 6);
    marker.style.left = x + "px";
    end = x + sizes[index];
  }
  rail.style.width = Math.max(baseWidth, end) + "px";
}
function renderReaderToc() {
  if (!currentBook) return;
  const list = $("#tocList");
  list.replaceChildren();
  hideTocMarkerTooltip();
  tocMarkerObserver?.disconnect();
  const byChapter = new Map();
  const add = (chapter, item) => {
    if (!byChapter.has(chapter)) byChapter.set(chapter, []);
    byChapter.get(chapter).push(item);
  };
  for (const mark of currentBook.bookmarks || [])
    add(mark.chapterIndex, { offset: mark.charOffset, ...mark });
  for (const note of currentBook.annotations || [])
    add(note.chapterIndex, { offset: note.start, ...note });
  if (typeof ResizeObserver !== "undefined") {
    tocMarkerObserver = new ResizeObserver(entries => {
      for (const entry of entries) layoutTocMarkers(entry.target);
      hideTocMarkerTooltip();
    });
  }
  currentBook.chapters.forEach((ch, index) => {
    const row = document.createElement("div");
    row.className = "toc-chapter-row";
    const button = document.createElement("button");
    button.className = "toc-entry";
    button.textContent = ch.title || "Глава " + (index + 1);
    button.addEventListener("click", () => {
      stopTts();
      readerGoTo(index, 0);
      closeReaderToc();
    });
    row.append(button);
    const marks = (byChapter.get(index) || []).sort((a, b) => a.offset - b.offset);
    if (marks.length) {
      const track = document.createElement("div");
      track.className = "toc-marker-track";
      track.style.setProperty("--marker-count", String(marks.length));
      track.setAttribute("aria-label", "Закладки главы");
      const rail = document.createElement("div");
      rail.className = "toc-marker-rail";
      track.append(rail);
      track.addEventListener("scroll", hideTocMarkerTooltip, { passive: true });
      const length = ch.length || ch.text?.length || Math.max(1, ...marks.map(m => m.offset));
      for (const mark of marks) {
        const marker = document.createElement("button");
        marker.type = "button";
        marker.className = "toc-marker";
        marker.dataset.ratio = String(Math.max(0, Math.min(1, mark.offset / length)));
        const color = BookmarkStyle.colors[mark.color] || BookmarkStyle.colors.yellow;
        marker.style.setProperty("--marker-color", color[1]);
        const label = mark.quote || mark.label || ch.title || "Закладка страницы";
        const icon = document.createElement("span");
        icon.className = "toc-marker-icon";
        icon.innerHTML = bookmarkIconSvg(mark.icon);
        marker.append(icon);
        const showDetails = () => showTocMarkerTooltip(marker, label, mark.comment);
        marker.setAttribute("aria-label", mark.comment ? label + ": " + mark.comment : label);
        marker.addEventListener("pointerenter", showDetails);
        marker.addEventListener("pointerleave", deferHideTocMarkerTooltip);
        marker.addEventListener("focus", showDetails);
        marker.addEventListener("blur", hideTocMarkerTooltip);
        marker.addEventListener("click", () => {
          stopTts();
          readerGoTo(index, mark.offset);
          closeReaderToc();
        });
        rail.append(marker);
      }
      row.append(track);
    }
    list.append(row);
    const track = row.querySelector(".toc-marker-track");
    if (track) {
      tocMarkerObserver?.observe(track);
      requestAnimationFrame(() => { if (track.isConnected) layoutTocMarkers(track); });
    }
  });
}
function closeReaderToc() {
  $("#tocOverlay").classList.add("hidden");
  tocMarkerObserver?.disconnect();
  hideTocMarkerTooltip();
}
$("#btnToc")?.addEventListener("click", () => {
  if (!currentBook) return;
  $("#tocOverlay").classList.remove("hidden");
  renderReaderToc();
});
$("#btnCloseToc")?.addEventListener("click", closeReaderToc);
$("#tocList")?.addEventListener("scroll", hideTocMarkerTooltip);
window.addEventListener("resize", hideTocMarkerTooltip);

$("#readerPrev")?.addEventListener("click", () => turnPage(-1));
$("#readerNext")?.addEventListener("click", () => turnPage(1));

let readerTouch = null;
$(".reader-view-wrap")?.addEventListener("touchstart", e => {
  if (readerMode() !== "scroll") readerTouch = { x: e.touches[0].clientX, y: e.touches[0].clientY };
}, { passive: true });
$(".reader-view-wrap")?.addEventListener("touchend", e => {
  if (!readerTouch) return;
  const dx = e.changedTouches[0].clientX - readerTouch.x;
  const dy = e.changedTouches[0].clientY - readerTouch.y;
  readerTouch = null;
  if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.5) turnPage(dx < 0 ? 1 : -1);
}, { passive: true });

function readerSelectionPosition() {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) {
    return { ch: readerState.chapter, offset: readerState.offset, label: "" };
  }
  const range = selection.getRangeAt(0);
  const node = range.startContainer;
  const span = (node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement)?.closest(".reader-segment");
  if (!span || !readerState.flow?.contains(span)) {
    return { ch: readerState.chapter, offset: readerState.offset, label: "" };
  }
  const before = document.createRange();
  before.selectNodeContents(span);
  before.setEnd(node, range.startOffset);
  return {
    ch: span.dataset.ch == null ? readerState.chapter : Number(span.dataset.ch),
    offset: Number(span.dataset.start) + before.toString().length,
    label: selection.toString().slice(0, 1000)
  };
}

function readerToolButton(label, detail, action, query = "") {
  const button = document.createElement("button");
  button.className = "toc-entry";
  const title = document.createElement("strong");
  title.textContent = label;
  const sub = document.createElement("small");
  const index = query ? String(detail).toLocaleLowerCase().indexOf(query.toLocaleLowerCase()) : -1;
  if (index >= 0) {
    const match = document.createElement("mark");
    match.textContent = detail.slice(index, index + query.length);
    sub.append(detail.slice(0, index), match, detail.slice(index + query.length));
  } else sub.textContent = detail;
  button.append(title, sub);
  button.addEventListener("click", action);
  return button;
}

function readerCloseTools() {
  clearTimeout(readerSearchTimer);
  readerSearchRequest++;
  $("#readerToolsOverlay").classList.add("hidden");
}

function readerJump(ch, offset) {
  stopTts();
  readerGoTo(ch, offset);
  readerCloseTools();
}

function readerShowSearch() {
  if (!currentBook) return;
  $("#readerToolsTitle").textContent = "Поиск по книге";
  $("#readerSearchBox").classList.remove("hidden");
  $("#annotationSearch").classList.add("hidden");
  $("#readerMarksFilters").classList.add("hidden");
  $("#readerAddMark").classList.add("hidden");
  $("#readerToolsList").replaceChildren(readerToolsMessage("Введите минимум два символа"));
  $("#readerSearchInput").value = "";
  $("#readerToolsOverlay").classList.remove("hidden");
  $("#readerSearchInput").focus();
}

let readerSearchTimer = null;
let readerSearchRequest = 0;
function readerToolsMessage(text) {
  const message = document.createElement("p");
  message.className = "reader-tools-message";
  message.textContent = text;
  return message;
}
function readerToolsHeading(text) {
  const heading = document.createElement("h3");
  heading.className = "reader-tools-heading";
  heading.textContent = text;
  return heading;
}
$("#readerSearchInput")?.addEventListener("input", e => {
  clearTimeout(readerSearchTimer);
  const query = e.target.value.trim();
  const request = ++readerSearchRequest;
  const book = currentBook;
  readerSearchTimer = setTimeout(async () => {
    const list = $("#readerToolsList");
    list.replaceChildren();
    if (!book || query.length < 2 || query.length > 200) {
      list.append(readerToolsMessage("Введите от 2 до 200 символов")); return;
    }
    list.append(readerToolsMessage("Поиск…"));
    try {
      const results = await api("/api/books/" + encodeURIComponent(book.id) + "/search?q=" + encodeURIComponent(query));
      if (request !== readerSearchRequest || currentBook !== book) return;
      list.replaceChildren();
      if (results.length) list.append(readerToolsHeading("Результаты · " + results.length));
      for (const result of results) list.appendChild(readerToolButton(
        result.title || "Глава " + (result.ch + 1), result.snippet, () => readerJump(result.ch, result.offset), query));
      if (!results.length) list.append(readerToolsMessage("Ничего не найдено"));
    } catch (error) { if (request === readerSearchRequest) list.textContent = error.message; }
  }, 200);
});

function readerShowMarks() {
  if (!currentBook) return;
  clearTimeout(readerSearchTimer);
  readerSearchRequest++;
  $("#readerToolsTitle").textContent = "Закладки и заметки";
  $("#readerSearchBox").classList.add("hidden");
  $("#readerMarksFilters").classList.remove("hidden");
  readerSetMarkFilter("all", false);
  $("#annotationSearch").classList.remove("hidden");
  $("#annotationSearch").value = "";
  $("#readerAddMark").classList.remove("hidden");
  $("#readerToolsOverlay").classList.remove("hidden");
  readerRenderMarks();
}

let readerMarkFilter = "all";
function readerSetMarkFilter(value, render = true) {
  readerMarkFilter = value;
  $$("#readerMarksFilters [data-mark-filter]").forEach(button =>
    button.setAttribute("aria-pressed", String(button.dataset.markFilter === value)));
  if (render) readerRenderMarks();
}
$$("#readerMarksFilters [data-mark-filter]").forEach(button =>
  button.addEventListener("click", () => readerSetMarkFilter(button.dataset.markFilter)));

function readerRenderMarks() {
  const list = $("#readerToolsList");
  const book = currentBook;
  list.replaceChildren();
  if (!book) return;
  const query = ($("#annotationSearch").value || "").trim();
  const normalized = query.toLocaleLowerCase();
  if (readerMarkFilter !== "notes") {
    const marks = (book.bookmarks || []).filter(mark =>
      [mark.label, mark.comment, book.chapters[mark.chapterIndex]?.title].join(" ").toLocaleLowerCase().includes(normalized));
    if (marks.length) list.append(readerToolsHeading("Закладки страниц · " + marks.length));
    for (const mark of marks) {
      const location = book.chapters[mark.chapterIndex]?.title || "Глава " + (mark.chapterIndex + 1);
      const { card, actions } = readerMarkCard("bookmarks", mark.label || "Закладка", mark.comment || "", location,
        () => readerJump(mark.chapterIndex, mark.charOffset));
      readerRecordAction(actions, "Изменить", () => openPageBookmarkEditor(
        { ch: mark.chapterIndex, offset: mark.charOffset }, mark));
      readerRecordAction(actions, "Удалить", async () => {
        if (!confirm("Удалить закладку?")) return;
        try {
          await api("/api/books/" + book.id + "/bookmarks/" + mark.id, { method: "DELETE" });
          book.bookmarks = book.bookmarks.filter(m => m.id !== mark.id);
          readerRenderMarks();
        } catch (error) { showToast(error.message, "error"); }
      });
      list.append(card);
    }
  }
  if (readerMarkFilter !== "bookmarks") {
    const count = (book.annotations || []).filter(n =>
      [n.quote, n.comment, book.chapters[n.chapterIndex]?.title].join(" ").toLocaleLowerCase().includes(normalized)).length;
    if (count) list.append(readerToolsHeading("Закладки в тексте · " + count));
    appendAnnotationList(list, query);
  }
  if (!list.children.length) list.append(readerToolsMessage(query ? "Ничего не найдено" :
    readerMarkFilter === "bookmarks" ? "Закладок пока нет" :
    readerMarkFilter === "notes" ? "Выделений пока нет. Выделите текст в книге, чтобы добавить заметку." :
    "Закладок и выделений пока нет"));
}

let pageBookmarkState = null;
const pageBookmarkDialog = $("#pageBookmarkEditor");
function openPageBookmarkEditor(pos = readerSelectionPosition(), existing = null) {
  if (!currentBook || pageBookmarkDialog.open) return;
  const chapter = currentBook.chapters[pos.ch];
  pageBookmarkState = { book: currentBook, chapterIndex: pos.ch, charOffset: pos.offset, existing };
  $("#pageBookmarkLocation").textContent = chapter?.title || "Глава " + (pos.ch + 1);
  $("#pageBookmarkTitle").textContent = existing ? "Изменить закладку" : "Закладка страницы";
  $("#pageBookmarkLabel").value = existing?.label ?? (pos.label || chapter?.title || "");
  $("#pageBookmarkComment").value = existing?.comment || "";
  bookmarkPickerFor("pageBookmarkPicker").set(existing?.icon, existing?.color);
  $("#pageBookmarkError").hidden = true;
  $("#pageBookmarkSave").disabled = false;
  pageBookmarkDialog.showModal();
  $("#pageBookmarkLabel").focus();
  $("#pageBookmarkLabel").select();
}
$("#readerAddMark")?.addEventListener("click", () => openPageBookmarkEditor());
$("#pageBookmarkClose")?.addEventListener("click", () => pageBookmarkDialog.close());
$("#pageBookmarkCancel")?.addEventListener("click", () => pageBookmarkDialog.close());
pageBookmarkDialog?.addEventListener("close", () => { pageBookmarkState = null; });
$("#pageBookmarkForm")?.addEventListener("submit", async e => {
  e.preventDefault();
  const state = pageBookmarkState;
  if (!state || currentBook !== state.book) return;
  const { book, chapterIndex, charOffset, existing } = state;
  const label = $("#pageBookmarkLabel").value.trim();
  const comment = $("#pageBookmarkComment").value.trim();
  const { icon, color } = bookmarkPickerFor("pageBookmarkPicker").get();
  const save = $("#pageBookmarkSave");
  const error = $("#pageBookmarkError");
  save.disabled = true;
  error.hidden = true;
  try {
    const url = "/api/books/" + encodeURIComponent(book.id) + "/bookmarks";
    if (existing) {
      await api(url + "/" + encodeURIComponent(existing.id), {
        method: "PATCH", body: JSON.stringify({ label, comment, icon, color })
      });
      Object.assign(existing, { label, comment, icon, color });
    } else {
      const mark = await api(url, {
        method: "POST", body: JSON.stringify({ chapterIndex, charOffset, label, comment, icon, color })
      });
      (book.bookmarks ||= []).unshift(mark);
    }
    if (currentBook === book) readerRenderMarks();
    if (comment && typeof Achievements !== "undefined") Achievements.check(true);
    if (pageBookmarkState === state) pageBookmarkDialog.close();
    showToast("Закладка сохранена", "ok");
  } catch (err) {
    if (pageBookmarkState === state) {
      error.textContent = err.message;
      error.hidden = false;
    }
  } finally { save.disabled = false; }
});

$("#btnReaderSearch")?.addEventListener("click", readerShowSearch);
$("#btnReaderMarks")?.addEventListener("click", readerShowMarks);
$("#readerToolsClose")?.addEventListener("click", readerCloseTools);
