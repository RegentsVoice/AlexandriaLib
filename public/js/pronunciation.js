 
let pronunciationDraft = null;
let pronunciationAudio = null;
let pronunciationUrl = null;
let pronunciationRequest = null;
const pronunciationDialog = $("#pronunciationDialog");
const pronunciationInput = $("#pronunciationInput");
const pronunciationScope = $("#pronunciationScope");

function pronunciationKey(text) {
  return text.trim().normalize("NFC").toLocaleLowerCase("ru");
}

function pronunciationContext(text, start, end) {
  const left = text.slice(Math.max(0, start - 350), start);
  const right = text.slice(end, end + 350);
  const boundaries = /[.!?…\n]/g;
  let match, cut = 0;
  while ((match = boundaries.exec(left))) cut = match.index + 1;
  const next = right.search(/[.!?…\n]/);
  return { before: left.slice(cut).trimStart(), after: next < 0 ? right : right.slice(0, next + 1) };
}

function stopPronunciationAudio() {
  pronunciationRequest?.abort();
  pronunciationRequest = null;
  if (pronunciationAudio) {
    pronunciationAudio.onended = null;
    pronunciationAudio.pause();
    pronunciationAudio = null;
  }
  if (pronunciationUrl) URL.revokeObjectURL(pronunciationUrl);
  pronunciationUrl = null;
  $("#pronunciationListen").textContent = "▶ Прослушать";
}

function closePronunciation() {
  stopPronunciationAudio();
  pronunciationDraft = null;
  if (pronunciationDialog.open) pronunciationDialog.close();
}

function renderPronunciationContext() {
  if (!pronunciationDraft) return;
  const context = $("#pronunciationContext");
  const mark = document.createElement("mark");
  mark.textContent = pronunciationInput.value || pronunciationDraft.source;
  context.replaceChildren(document.createTextNode(pronunciationDraft.before), mark,
    document.createTextNode(pronunciationDraft.after));
}

function renderPronunciationSuggestions() {
  const host = $("#pronunciationSuggestions");
  host.replaceChildren();
  const word = pronunciationInput.value.replace(/\+/g, "");
  if (!/^[\p{L}'’‑-]+$/u.test(word)) return;
  [...word].forEach((letter, index) => {
    if (!/[аеёиоуыэюя]/i.test(letter)) return;
    const suggestion = word.slice(0, index) + "+" + word.slice(index);
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = suggestion;
    button.classList.toggle("active", pronunciationInput.value === suggestion);
    button.onclick = () => {
      pronunciationInput.value = suggestion;
      onPronunciationInput();
    };
    host.appendChild(button);
  });
}

function currentPronunciationRule() {
  if (!pronunciationDraft) return null;
  const bookId = pronunciationScope.value === "book" ? pronunciationDraft.bookId : "";
  return pronunciationDraft.rules.find(rule => rule.bookId === bookId &&
    pronunciationKey(rule.source) === pronunciationKey(pronunciationDraft.source)) || null;
}

function updatePronunciationDelete() {
  $("#pronunciationDelete").classList.toggle("hidden", !currentPronunciationRule());
}

function onPronunciationInput() {
  stopPronunciationAudio();
  renderPronunciationContext();
  renderPronunciationSuggestions();
  $("#pronunciationStatus").textContent = "";
}

$("#annotationPronunciation")?.addEventListener("click", async () => {
  const selection = annotationSelection;
  if (!selection || selection.book !== currentBook) return;
  const text = readerChapterText(selection.chapterIndex);
  const selected = text.slice(selection.start, selection.end);
  const source = selected.trim();
  if (!/^[\p{L}\p{M}][\p{L}\p{M}'’‑-]{0,99}$/u.test(source)) {
    showToast("Выделите одно слово", "error");
    return;
  }
  const start = selection.start + selected.indexOf(source);
  const context = pronunciationContext(text, start, start + source.length);
  pronunciationDraft = { ...context, source, bookId: currentBook.id, rules: [] };
  stopTts();
  window.getSelection()?.removeAllRanges();
  hideAnnotationTools();
  pronunciationInput.value = source;
  pronunciationScope.value = "book";
  $("#pronunciationStatus").textContent = "Загрузка исправлений…";
  $("#pronunciationSave").disabled = true;
  $("#pronunciationListen").disabled = false;
  updatePronunciationDelete();
  renderPronunciationContext();
  renderPronunciationSuggestions();
  pronunciationDialog.showModal();
  const draft = pronunciationDraft;
  try {
    const rules = await api("/api/pronunciations?bookId=" + encodeURIComponent(draft.bookId));
    if (pronunciationDraft !== draft) return;
    draft.rules = rules;
    const existing = currentPronunciationRule() ||
      rules.find(rule => !rule.bookId && pronunciationKey(rule.source) === pronunciationKey(source));
    if (existing && pronunciationInput.value === source) pronunciationInput.value = existing.spoken;
    onPronunciationInput();
    updatePronunciationDelete();
  } catch (error) {
    if (pronunciationDraft === draft) $("#pronunciationStatus").textContent = error.message;
  } finally {
    if (pronunciationDraft === draft) $("#pronunciationSave").disabled = false;
  }
});

pronunciationInput.addEventListener("input", onPronunciationInput);
pronunciationScope.addEventListener("change", updatePronunciationDelete);
$("#pronunciationClose").onclick = $("#pronunciationCancel").onclick = closePronunciation;
pronunciationDialog.addEventListener("cancel", event => { event.preventDefault(); closePronunciation(); });
pronunciationDialog.addEventListener("keydown", event => event.stopPropagation());

$("#pronunciationListen").onclick = async () => {
  if (!pronunciationDraft) return;
  if (pronunciationRequest) { stopPronunciationAudio(); return; }
  if (pronunciationAudio) {
    if (pronunciationAudio.paused) {
      try {
        await pronunciationAudio.play();
        $("#pronunciationListen").textContent = "■ Остановить";
      } catch (_) { $("#pronunciationStatus").textContent = "Браузер не разрешил воспроизведение"; }
    } else stopPronunciationAudio();
    return;
  }
  const draft = pronunciationDraft;
  const spoken = pronunciationInput.value.trim();
  if (!spoken) return;
  const controller = new AbortController();
  pronunciationRequest = controller;
  const button = $("#pronunciationListen");
  button.textContent = "■ Остановить";
  $("#pronunciationStatus").textContent = "Подготовка аудио…";
  try {
    const response = await fetch("/api/tts/tts", {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal,
      body: JSON.stringify({ text: draft.before + spoken + draft.after,
        speaker: getTtsSpeaker(), speed: getTtsSpeed(), rawPronunciation: true })
    });
    if (!response.ok) throw new Error("Не удалось получить аудио");
    const blob = await response.blob();
    if (controller.signal.aborted || pronunciationDraft !== draft) return;
    pronunciationUrl = URL.createObjectURL(blob);
    pronunciationAudio = new Audio(pronunciationUrl);
    pronunciationAudio.onended = stopPronunciationAudio;
    pronunciationRequest = null;
    try { await pronunciationAudio.play(); }
    catch (error) {
      if (error.name !== "NotAllowedError") throw error;
      button.textContent = "▶ Воспроизвести";
      $("#pronunciationStatus").textContent = "Нажмите ещё раз для воспроизведения";
      return;
    }
    $("#pronunciationStatus").textContent = "";
  } catch (error) {
    if (!controller.signal.aborted) {
      stopPronunciationAudio();
      $("#pronunciationStatus").textContent = error.message;
    }
  }
};

async function savePronunciation(remove = false) {
  const draft = pronunciationDraft;
  if (!draft) return;
  const spoken = pronunciationInput.value.trim();
  if (!remove && (!spoken || !/^[\p{L}\p{M}\s+'’‑-]+$/u.test(spoken) || !/\p{L}/u.test(spoken))) {
    $("#pronunciationStatus").textContent = "Введите произношение буквами, при необходимости добавьте +.";
    return;
  }
  const bookId = pronunciationScope.value === "book" ? draft.bookId : "";
  const save = $("#pronunciationSave"), del = $("#pronunciationDelete");
  save.disabled = del.disabled = true;
  try {
    await api("/api/pronunciations", {
      method: remove ? "DELETE" : "PUT", body: JSON.stringify({ bookId, source: draft.source, spoken })
    });
    clearPrefetch();
    if (pronunciationDraft === draft) closePronunciation();
    showToast(remove ? "Исправление удалено" : "Произношение сохранено", "ok");
  } catch (error) {
    if (pronunciationDraft === draft) $("#pronunciationStatus").textContent = error.message;
  } finally { save.disabled = del.disabled = false; }
}
$("#pronunciationSave").onclick = () => savePronunciation();
$("#pronunciationDelete").onclick = () => savePronunciation(true);
