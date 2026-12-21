let ttsSentences = [];
let ttsPos = 0;
let ttsCache = new Map();
let ttsPartCache = new Map();
let ttsPrefetching = new Set();
let ttsStopped = true;
let ttsPicked = null;
let ttsPanelOpen = false;
let ttsGeneration = 0;
let ttsAbort = null;
const TTS_PREFETCH_AHEAD = 3;
let sleepTimerId = null;
let sleepTimerEndsAt = 0;
let sleepStopAtChapterEnd = false;
let sleepCountdownId = null;

let waveCtx = null;
let waveAnalyser = null;
let waveSource = null;
let waveData = null;
let waveRaf = 0;
let waveAudioCtx = null;

function setTtsPlayDisabled(disabled) {
  for (const selector of ["#btnTtsPlay", "#btnTtsStart"]) {
    const button = $(selector);
    if (button) button.disabled = disabled;
  }
}

function setPlayIcon(playing) {
  const href = playing ? "#i-pause" : "#i-play";
  const title = playing ? "Пауза" : "Слушать";
  const start = $("#btnTtsStart");
  if (start) start.textContent = playing ? "Пауза" : "Старт";
  ["#btnTtsPlay", "#btnBarTtsPlay", "#btnQuickPlay"].forEach((sel) => {
    const btn = $(sel);
    if (!btn) return;
    btn.innerHTML = `<svg class="icon icon-play"><use href="${href}"/></svg>`;
    btn.title = title;
    btn.setAttribute("aria-label", title);
  });
}

function updateReaderBarTts() {
  const bar = $("#readerBarTts");
  if (!bar) return;
  const active = !ttsStopped;
  const showMini = !settings || settings.showMiniPlayer !== false;
  const showWave = !settings || settings.showWaveform !== false;
  bar.classList.toggle("hidden", !active || (!showMini && !showWave));
  const waveWrap = bar.querySelector(".reader-bar-wave-wrap");
  if (waveWrap) waveWrap.classList.toggle("hidden", !showWave);
  const controls = bar.querySelector(".reader-bar-controls");
  if (controls) controls.classList.toggle("hidden", !showMini);
  if (active && showWave) startWaveform();
  else stopWaveform();
}

function ensureWaveAnalyser() {
  const audio = $("#ttsAudio");
  if (!audio) return null;
  try {
    if (!waveAudioCtx) {
      waveAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (!waveSource) {
      waveSource = waveAudioCtx.createMediaElementSource(audio);
      waveAnalyser = waveAudioCtx.createAnalyser();
      waveAnalyser.fftSize = 128;
      waveAnalyser.smoothingTimeConstant = 0.75;
      waveSource.connect(waveAnalyser);
      waveAnalyser.connect(waveAudioCtx.destination);
      waveData = new Uint8Array(waveAnalyser.frequencyBinCount);
    }
    if (waveAudioCtx.state === "suspended") waveAudioCtx.resume().catch(() => {});
    return waveAnalyser;
  } catch (_) {
    return null;
  }
}

function startWaveform() {
  const canvas = $("#readerBarWave");
  if (!canvas) return;
  const analyser = ensureWaveAnalyser();
  if (!analyser || !waveData) {
    drawWaveIdle(canvas);
    return;
  }
  if (waveRaf) cancelAnimationFrame(waveRaf);
  const ctx = canvas.getContext("2d");
  const bars = 32;
  const draw = () => {
    waveRaf = requestAnimationFrame(draw);
    analyser.getByteFrequencyData(waveData);
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const gap = 2;
    const barW = Math.max(2, (w - gap * (bars - 1)) / bars);
    const step = Math.floor(waveData.length / bars);
    const playing = ttsAudio && !ttsAudio.paused && !ttsStopped;
    for (let i = 0; i < bars; i++) {
      let v = 0;
      const base = i * step;
      for (let j = 0; j < step; j++) v += waveData[base + j] || 0;
      v = v / step / 255;
      if (!playing) v = 0.12 + Math.sin(Date.now() / 400 + i * 0.4) * 0.04;
      const bh = Math.max(2, v * (h - 4));
      const x = i * (barW + gap);
      const y = (h - bh) / 2;
      ctx.fillStyle = getComputedStyle(document.body)
        .getPropertyValue("--accent")
        .trim() || "#888888";
      ctx.globalAlpha = 0.35 + v * 0.65;
      ctx.fillRect(x, y, barW, bh);
    }
    ctx.globalAlpha = 1;
  };
  draw();
}

function drawWaveIdle(canvas) {
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  const bars = 32;
  const gap = 2;
  const barW = Math.max(2, (w - gap * (bars - 1)) / bars);
  ctx.fillStyle = getComputedStyle(document.documentElement)
    .getPropertyValue("--text3")
    .trim() || "#888";
  ctx.globalAlpha = 0.35;
  for (let i = 0; i < bars; i++) {
    const bh = 4 + (i % 5) * 2;
    const x = i * (barW + gap);
    const y = (h - bh) / 2;
    ctx.fillRect(x, y, barW, bh);
  }
  ctx.globalAlpha = 1;
}

function stopWaveform() {
  if (waveRaf) {
    cancelAnimationFrame(waveRaf);
    waveRaf = 0;
  }
  const canvas = $("#readerBarWave");
  if (canvas) {
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
}

function updateMediaSession(state) {
  if (!("mediaSession" in navigator)) return;
  try {
    const title = currentBook?.title || "AlexandriaLib";
    const artist = currentBook?.author || "Озвучка";
    navigator.mediaSession.metadata = new MediaMetadata({
      title,
      artist,
      album: "AlexandriaLib",
    });
    navigator.mediaSession.playbackState = state || "none";
  } catch (_) {}
}

function setupMediaSessionHandlers() {
  if (!("mediaSession" in navigator) || setupMediaSessionHandlers.done) return;
  setupMediaSessionHandlers.done = true;
  try {
    navigator.mediaSession.setActionHandler("play", () => {
      if (ttsAudio.paused) {
        ttsAudio.play().catch(() => {});
        setPlayIcon(true);
        setScrollLock(true);
        updateMediaSession("playing");
      }
    });
    navigator.mediaSession.setActionHandler("pause", () => {
      ttsAudio.pause();
      setPlayIcon(false);
      setScrollLock(false);
      updateMediaSession("paused");
    });
    navigator.mediaSession.setActionHandler("previoustrack", () => {
      $("#btnTtsPrev")?.click();
    });
    navigator.mediaSession.setActionHandler("nexttrack", () => {
      $("#btnTtsNext")?.click();
    });
    navigator.mediaSession.setActionHandler("stop", () => {
      stopTts();
      updateMediaSession("none");
    });
  } catch (_) {}
}

const ttsAudio = $("#ttsAudio");
const ttsStatus = $("#ttsStatus"); 

function openTtsPanel() {
  ttsPanelOpen = true;
  $("#ttsPanel").classList.remove("hidden");
  $("#btnTtsPanel").classList.add("active");
  document.body.classList.add("tts-pick-mode");
  if (typeof updateSleepLabel === "function") updateSleepLabel();
  if (ttsStopped) checkTtsConnection();
}

async function checkTtsConnection() {
  if (!ttsStatus) return;
  const generation = ttsGeneration;
  ttsStatus.textContent = "";
  try {
    const response = await fetch("/api/tts/diagnostics", { cache: "no-store", signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error("health");
    const health = await response.json();
    if (generation !== ttsGeneration || !ttsStopped || !ttsPanelOpen) return;
    ttsStatus.textContent = health.state === "ready"
      ? ""
      : health.state === "timeout" ? "Сервис не ответил вовремя. Проверьте терминал сервера."
      : health.state === "invalid" ? "Сервис вернул неверный ответ. Перезапустите сервер."
      : "Сервис недоступен. Проверьте терминал и доступ к 127.0.0.1:8765 в настройках VPN.";
  } catch (_) {
    if (generation === ttsGeneration && ttsStopped && ttsPanelOpen) {
      ttsStatus.textContent = "Нет связи с локальным сервером. Проверьте доступ к 127.0.0.1 через VPN.";
    }
  }
}

function closeTtsPanel() {
  ttsPanelOpen = false;
  $("#ttsPanel").classList.add("hidden");
  $("#btnTtsPanel").classList.remove("active");
  document.body.classList.remove("tts-pick-mode");
  $$(".sentence.hover").forEach((el) => el.classList.remove("hover"));
}

$("#btnTtsPanel").addEventListener("click", (e) => {
  e.stopPropagation();
  if (ttsPanelOpen) closeTtsPanel();
  else openTtsPanel();
});

$("#btnTtsPanelClose")?.addEventListener("click", (e) => {
  e.stopPropagation();
  closeTtsPanel();
});

$("#ttsSpeed").addEventListener("input", (e) => {
  const v = Number(e.target.value);
  $("#ttsSpeedVal").textContent = v.toFixed(1) + "×";
  settings.speed = v;
  saveSettings();
  if (!ttsStopped) restartTtsWithNewSettings();
});

$("#ttsSpeaker").addEventListener("change", (e) => {
  settings.speaker = e.target.value;
  saveSettings();
  if (!ttsStopped) restartTtsWithNewSettings();
});

function onTtsPlayClick() {
  const hasAudio = ttsAudio && ttsAudio.src && !ttsStopped && isSpeaking;
  if (hasAudio) {
    if (ttsAudio.paused) {
      ttsAudio.play().then(() => {
        isSpeaking = true;
        setPlayIcon(true);
        setScrollLock(true);
        updateMediaSession("playing");
        if (ttsStatus) ttsStatus.textContent = `${ttsPos + 1} / ${ttsSentences.length}`;
      }).catch(() => {
        if (ttsStatus) ttsStatus.textContent = "Не удалось запустить аудио";
        if (typeof showToast === "function") showToast("Не удалось запустить аудио", "error");
      });
    } else {
      ttsAudio.pause();
      setPlayIcon(false);
      setScrollLock(false);
      updateMediaSession("paused");
    }
    return;
  }

  if (!ttsStopped && !hasAudio) {
    ttsStopped = true;
    isSpeaking = false;
    updateReaderBarTts();
  }

  if (ttsPicked) startTtsFromPick();
  else startTtsFromLastOrChapter();
}

$("#btnTtsPlay").addEventListener("click", onTtsPlayClick);
$("#btnTtsStart")?.addEventListener("click", onTtsPlayClick);
$("#btnBarTtsPlay")?.addEventListener("click", onTtsPlayClick);

let lastPrevClick = 0;
function onTtsPrevClick() {
  if (ttsStopped || !ttsSentences.length) return;
  const nearStart = ttsPos <= 0;
  if (nearStart) {
    const ch =
      ttsSentences[0] && ttsSentences[0].ch != null
        ? ttsSentences[0].ch
        : currentChapterIndex;
    if (ch > 0) {
      advanceToChapter(ch - 1, true);
      return;
    }
    jumpToQueueIndex(0);
    return;
  }
  const target = Math.max(0, ttsPos - 1);
  jumpToQueueIndex(target);
}

function onTtsNextClick() {
  if (ttsStopped) {
    if (ttsPicked) startTtsFromPick();
    else startTtsFromLastOrChapter();
    return;
  }
  if (!ttsSentences.length) return;
  if (ttsPos >= ttsSentences.length - 1) {
    const ch =
      ttsSentences[ttsSentences.length - 1] &&
      ttsSentences[ttsSentences.length - 1].ch != null
        ? ttsSentences[ttsSentences.length - 1].ch
        : currentChapterIndex;
    advanceToChapter(ch + 1, false);
    return;
  }
  jumpToQueueIndex(ttsPos + 1);
}

$("#btnTtsPrev").addEventListener("click", onTtsPrevClick);
$("#btnBarTtsPrev")?.addEventListener("click", onTtsPrevClick);
$("#btnTtsNext").addEventListener("click", onTtsNextClick);
$("#btnBarTtsNext")?.addEventListener("click", onTtsNextClick);

function restartCurrentSentence() {
  if (!ttsSentences.length || ttsStopped) return;
  const rest = ttsSentences.slice(ttsPos);
  beginQueue(rest);
}

function jumpToQueueIndex(index) {
  if (!ttsSentences.length) return;
  index = Math.max(0, Math.min(ttsSentences.length - 1, index));
  const rest = ttsSentences.slice(index);
  beginQueue(rest);
}

function setScrollLock(on) {
  const content = $("#readerContent");
  if (!content) return;
  content.classList.toggle("tts-scroll-lock", !!on);
}

function getTtsSpeaker() {
  return $("#ttsSpeaker")?.value || settings.speaker || "xenia";
}

function getTtsSpeed() {
  const v = Number($("#ttsSpeed")?.value || settings.speed || 1);
  return Number.isFinite(v) && v > 0 ? v : 1;
}

function sanitizeTtsText(text) {
  let t = String(text || "");
  t = t.replace(/[\u0000\ufeff\u200b\u200c\u200d]/g, "");
  t = t.replace(/\u00a0/g, " ");
  t = t.replace(/[\u2014\u2013\u2012]/g, " — ");
  t = t.replace(/\u2026/g, "...");
  t = t.replace(/[\u00ab\u00bb\u201c\u201d\u201e]/g, '"');
  t = t.replace(/[\u2018\u2019\u00b4]/g, "'");
  t = t.replace(/\s*—\s*/g, " — ");
  t = t.replace(/\s+/g, " ").trim();
  t = t.replace(/\s+([,.;:!?…])/g, "$1");
  if (!t) return "";
  if (!/[0-9A-Za-zА-Яа-яЁё]/.test(t)) return "";
  if (!/[.!?…:]$/.test(t) && /[0-9A-Za-zА-Яа-яЁё]$/.test(t)) t = t + ".";
  return t;
}

async function fetchSentenceAudio(text, gen, { signal } = {}) {
  const speaker = getTtsSpeaker();
  const speed = getTtsSpeed();
  let t = sanitizeTtsText(text);
  if (!t) throw new Error("Пустое предложение");

  const doFetch = async () => {
    let res;
    try {
      res = await fetch("/api/tts/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: t, speaker, speed, bookId: currentBook?.id }),
        signal,
      });
    } catch (err) {
      if (err.name === "AbortError" || gen !== ttsGeneration) throw new Error("cancelled");
      throw new Error("Сеть / TTS недоступен");
    }

    if (gen !== ttsGeneration) throw new Error("cancelled");

    if (!res.ok) {
      const raw = await res.text().catch(() => "");
      let msg = "Ошибка TTS (" + res.status + ")";
      try {
        const err = JSON.parse(raw);
        if (typeof err.detail === "string") msg = err.detail;
        else if (Array.isArray(err.detail))
          msg = err.detail.map((d) => d.msg || JSON.stringify(d)).join("; ");
        else if (err.error) msg = err.error + (err.detail ? ": " + err.detail : "");
        else if (err.message) msg = err.message;
      } catch (_) {
        if (raw && raw.length < 200) msg = raw;
      }
      throw new Error(msg);
    }

    const blob = await res.blob();
    if (gen !== ttsGeneration) throw new Error("cancelled");
    return URL.createObjectURL(blob);
  };

  try {
    return await doFetch();
  } catch (err) {
    if (err.message === "cancelled") throw err;
    if (signal && signal.aborted) throw new Error("cancelled");
    await new Promise((r) => setTimeout(r, 350));
    if (gen !== ttsGeneration) throw new Error("cancelled");
    return await doFetch();
  }
}

function clearPrefetch() {
  for (const entry of ttsPartCache.values()) {
    if (entry.url) URL.revokeObjectURL(entry.url);
  }
  ttsPartCache.clear();
  for (const entry of ttsCache.values()) {
    try {
      if (entry && entry.url) URL.revokeObjectURL(entry.url);
    } catch (_) {}
  }
  ttsCache.clear();
  ttsPrefetching.clear();
}

function prepareTtsPart(pos, start, end, text, gen) {
  const key = pos + ":" + start + ":" + end;
  if (!ttsPartCache.has(key)) {
    const entry = {};
    ttsPartCache.set(key, entry);
    entry.promise = fetchSentenceAudio(text, gen, { signal: ttsAbort?.signal }).then(url => {
      if (ttsPartCache.get(key) !== entry || gen !== ttsGeneration) {
        URL.revokeObjectURL(url);
        throw new Error("cancelled");
      }
      entry.url = url;
      return url;
    }).catch(error => {
      if (ttsPartCache.get(key) === entry) ttsPartCache.delete(key);
      throw error;
    });

    entry.promise.catch(() => {});
  }
  return ttsPartCache.get(key).promise;
}

async function takeTtsPart(pos, start, end, text, gen) {
  const key = pos + ":" + start + ":" + end;
  const promise = prepareTtsPart(pos, start, end, text, gen);
  const url = await promise;
  ttsPartCache.delete(key);
  return url;
}

function fillPrefetch(gen) {
  if (ttsStopped || gen !== ttsGeneration) return;
  if (!ttsSentences.length) return;

  if (!ttsAbort) ttsAbort = new AbortController();
  const signal = ttsAbort.signal;

  const start = ttsPos + 1;
  const end = Math.min(ttsSentences.length, ttsPos + 1 + TTS_PREFETCH_AHEAD);

  for (let i = start; i < end; i++) {
    if (ttsCache.has(i) || ttsPrefetching.has(i)) continue;
    const item = ttsSentences[i];
    if (!item || !sanitizeTtsText(item.text)) continue;

    ttsPrefetching.add(i);
    const idx = i;
    fetchSentenceAudio(item.text, gen, { signal })
      .then((url) => {
        if (ttsStopped || gen !== ttsGeneration) {
          try { URL.revokeObjectURL(url); } catch (_) {}
          return;
        }
        if (ttsCache.has(idx)) {
          try { URL.revokeObjectURL(url); } catch (_) {}
          return;
        }
        ttsCache.set(idx, { url, index: idx });
        for (const [k, entry] of ttsCache) {
          if (k < ttsPos - 1) {
            try { URL.revokeObjectURL(entry.url); } catch (_) {}
            ttsCache.delete(k);
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        ttsPrefetching.delete(idx);
      });
  }
}

async function advanceToChapter(chIndex, fromEnd) {
  if (!currentBook || chIndex < 0 || chIndex >= currentBook.chapters.length) return false;
  const book = currentBook;
  const generation = ttsGeneration;
  try { await ReaderLoader.ensure(book, chIndex, readerState.chapter); }
  catch (error) { showToast(error.message, "error"); return false; }
  if (currentBook !== book || generation !== ttsGeneration || ttsStopped) return false;
  if (sleepStopAtChapterEnd && !fromEnd) {
    if (typeof Achievements !== "undefined") Achievements.sleepExpired();
    clearSleepTimer(true);
    finishTts();
    if (typeof showToast === "function") showToast("Таймер сна: конец главы", "ok");
    return false;
  }
  let list = collectSentencesFromChapter(chIndex);
  list = (list || []).filter((s) => sanitizeTtsText(s.text));
  if (!list.length) {
    const next = chIndex + (fromEnd ? -1 : 1);
    if (next !== chIndex && next >= 0 && next < currentBook.chapters.length) {
      return await advanceToChapter(next, fromEnd);
    }
    return false;
  }
  currentChapterIndex = chIndex;
  ttsPicked = null;
  try {
    scrollToChapter(chIndex, true);
  } catch (_) {}
  saveProgressDebounced();
  if (fromEnd) {
    beginQueue(list.slice(Math.max(0, list.length - 1)));
  } else {
    beginQueue(list);
  }
  return true;
}

async function playAt(pos, gen, partOffset = 0) {
  if (gen !== ttsGeneration) return;
  if (ttsStopped) {
    finishTts();
    return;
  }
  if (pos >= ttsSentences.length) {
    const lastCh =
      ttsSentences.length && ttsSentences[ttsSentences.length - 1]
        ? ttsSentences[ttsSentences.length - 1].ch
        : currentChapterIndex;
    if (ttsAudio) {
      ttsAudio.onended = null;
      ttsAudio.onerror = null;
    }
    clearPrefetch();
    const nextCh = (Number.isFinite(lastCh) ? lastCh : currentChapterIndex) + 1;
    setTimeout(async () => {
      if (ttsStopped) return;
      if (gen !== ttsGeneration) return;
      if (!await advanceToChapter(nextCh, false) && gen === ttsGeneration) finishTts();
    }, 20);
    return;
  }

  ttsPos = pos;
  const segment = ttsSentences[pos];
  if (!segment || !sanitizeTtsText(segment.text)) {
    return playAt(pos + 1, gen);
  }




  const start = segment.start + partOffset;
  highlightSentence(segment.ch, segment.si, start);
  const end = segment.heading || typeof readerSpeechEnd !== "function"
    ? segment.end : readerSpeechEnd(segment.ch, segment.si, start, segment.end);
  const split = !segment.heading && (partOffset > 0 || end < segment.end);
  const item = split
    ? { ...segment, text: segment.text.slice(partOffset, end - segment.start) }
    : segment;
  if (!sanitizeTtsText(item.text)) {
    return end < segment.end ? playAt(pos, gen, end - segment.start) : playAt(pos + 1, gen);
  }

  currentChapterIndex = item.ch;
  if (typeof currentBook !== "undefined" && currentBook) {
    currentBook.lastTts = { ch: item.ch, si: item.si };
  }
  saveProgressDebounced();
  if (ttsStatus) ttsStatus.textContent = `${pos + 1} / ${ttsSentences.length}`;

  let url = null;
  let fromCache = false;
  const cached = ttsCache.get(pos);
  if (cached && cached.url) {
    if (split) URL.revokeObjectURL(cached.url);
    else {
      url = cached.url;
      fromCache = true;
    }
    ttsCache.delete(pos);
  }

  try {
    if (!url) {
      setTtsPlayDisabled(true);
      if (ttsStatus) ttsStatus.textContent = `Генерация ${pos + 1}/${ttsSentences.length}...`;
      if (!ttsAbort) ttsAbort = new AbortController();
      const audioPromise = split
        ? takeTtsPart(pos, start, end, item.text, gen)
        : fetchSentenceAudio(item.text, gen, { signal: ttsAbort.signal });
      if (end < segment.end && typeof readerSpeechEnd === "function") {
        const nextEnd = readerSpeechEnd(segment.ch, segment.si, end, segment.end, readerState.page + 1);
        const nextText = segment.text.slice(end - segment.start, nextEnd - segment.start);
        if (sanitizeTtsText(nextText)) prepareTtsPart(pos, end, nextEnd, nextText, gen);
      }
      fillPrefetch(gen);
      url = await audioPromise;
      if (gen !== ttsGeneration) {
        try { URL.revokeObjectURL(url); } catch (_) {}
        return;
      }
      setTtsPlayDisabled(false);
    }
  } catch (err) {
    if (err.message === "cancelled") return;
    setTtsPlayDisabled(false);
    const msg = err.message || "Ошибка TTS";
    if (ttsStatus) ttsStatus.textContent = msg;
    if (typeof showToast === "function") showToast(msg, "error");
    highlightSentence(item.ch, item.si, start);
    isSpeaking = false;
    ttsStopped = true;
    setPlayIcon(false);
    setScrollLock(false);
    updateReaderBarTts();
    return;
  }

  highlightSentence(item.ch, item.si, start);
  fillPrefetch(gen);

  ttsAudio.onended = null;
  ttsAudio.onerror = null;
  ttsAudio.src = url;

  ttsAudio.onended = () => {
    if (!ttsStopped && gen === ttsGeneration && typeof StatsTracker !== "undefined")
      StatsTracker.spoken(currentBook, item.text, end >= segment.end && ttsSentences[pos + 1]?.ch !== item.ch);
    try { URL.revokeObjectURL(url); } catch (_) {}
    if (!ttsStopped && gen === ttsGeneration) {
      if (end < segment.end) playAt(pos, gen, end - segment.start);
      else playAt(pos + 1, gen);
    }
  };
  ttsAudio.onerror = () => {
    try { URL.revokeObjectURL(url); } catch (_) {}
    if (ttsStopped || gen !== ttsGeneration) return;
    if (ttsStatus) ttsStatus.textContent = "Ошибка воспроизведения";
    if (typeof showToast === "function") showToast("Ошибка воспроизведения", "error");
    highlightSentence(item.ch, item.si, start);
    isSpeaking = false;
    ttsStopped = true;
    setPlayIcon(false);
    setScrollLock(false);
    updateReaderBarTts();
  };

  try {
    ttsAudio.volume = Math.min(
      1,
      Math.max(0, Number(settings.volume != null ? settings.volume : 1))
    );
    await ttsAudio.play();
    if (gen !== ttsGeneration) return;
    isSpeaking = true;
    setScrollLock(true);
    setPlayIcon(true);
    setupMediaSessionHandlers();
    updateMediaSession("playing");
    if (ttsStatus) {
      ttsStatus.textContent = fromCache
        ? `${pos + 1} / ${ttsSentences.length}`
        : `${pos + 1} / ${ttsSentences.length}`;
    }
  } catch (err) {
    if (gen !== ttsGeneration || ttsStopped) return;
    isSpeaking = false;
    setPlayIcon(false);
    setScrollLock(false);
    if (err.name === "NotAllowedError") {

      isSpeaking = true;
      if (ttsStatus) ttsStatus.textContent = "Нажмите «Слушать» для запуска аудио";
      if (typeof showToast === "function") showToast("Нажмите «Слушать» для запуска аудио");
    } else {
      ttsStopped = true;
      if (ttsStatus) ttsStatus.textContent = "Ошибка воспроизведения";
      if (typeof showToast === "function") showToast("Ошибка воспроизведения", "error");
    }
    updateReaderBarTts();
  }
}

function beginQueue(sentences) {
  sentences = (sentences || []).filter((s) => sanitizeTtsText(s && s.text));
  if (!sentences.length) {
    if (ttsStatus) ttsStatus.textContent = "Нет текста";
    if (typeof showToast === "function") showToast("Нет текста для озвучки", "error");
    return;
  }
  if (!ttsAudio) {
    if (typeof showToast === "function") showToast("Аудиоэлемент не найден", "error");
    return;
  }
  ttsGeneration++;
  const gen = ttsGeneration;
  clearPrefetch();
  if (ttsAbort) {
    try { ttsAbort.abort(); } catch (_) {}
    ttsAbort = null;
  }
  try {
    ttsAudio.onended = null;
    ttsAudio.onerror = null;
    ttsAudio.pause();
    ttsAudio.removeAttribute("src");
  } catch (_) {}

  ttsSentences = sentences;
  if (typeof Achievements !== "undefined") Achievements.audioRequested();
  ttsStopped = false;
  ttsPos = 0;
  isSpeaking = false;
  document.body.classList.add("tts-pick-mode");
  setPlayIcon(true);
  updateReaderBarTts();
  if (ttsStatus) ttsStatus.textContent = "Генерация…";
  ttsAbort = new AbortController();
  setTimeout(() => {
    if (gen !== ttsGeneration || ttsStopped) return;
    playAt(0, gen);
  }, 10);
}

function collectFromResume(ch, si) {
  const nCh = currentBook?.chapters?.length || 0;
  if (!nCh) return [];
  ch = Math.max(0, Math.min(nCh - 1, Number(ch) || 0));
  si = Number(si);
  if (!Number.isFinite(si) || si < 0) si = 0;

  let all = collectSentencesFromChapter(ch);
  if (!all.length) {
    for (let c = ch + 1; c < nCh; c++) {
      all = collectSentencesFromChapter(c);
      if (all.length) return all;
    }
    return [];
  }

  let start = all.findIndex((s) => s.si === si);
  if (start < 0) {
    start = 0;
    for (let i = 0; i < all.length; i++) {
      if (all[i].si <= si) start = i;
      if (all[i].si >= si) {
        start = i;
        break;
      }
    }
  }

  const rest = all.slice(start);
  if (rest.length) return rest;

  for (let c = ch + 1; c < nCh; c++) {
    all = collectSentencesFromChapter(c);
    if (all.length) return all;
  }
  return [];
}

async function startTtsFromLastOrChapter() {
  const generation = ttsGeneration;
  const lt = typeof currentBook !== "undefined" && currentBook && currentBook.lastTts;
  if (lt && lt.ch != null && lt.si != null) {
    const ch = Number(lt.ch);
    const si = Number(lt.si);
    if (Number.isFinite(ch) && Number.isFinite(si)) {
      const book = currentBook;
      let target = Math.max(0, Math.min(book.chapters.length - 1, Math.trunc(ch)));
      while (target < book.chapters.length - 1 && book.chapters[target].titleOnly) target++;
      try { await ReaderLoader.ensure(book, target, readerState.chapter); }
      catch (error) { showToast(error.message, "error"); return; }
      if (currentBook !== book || generation !== ttsGeneration) return;
      const list = collectFromResume(target, target === ch ? si : 0);
      if (list && list.length) {
        ttsPicked = null;
        try {
          highlightSentence(list[0].ch, list[0].si);
        } catch (_) {}
        beginQueue(list);
        return;
      }
    }
  }
  startTtsFromCurrentChapter();
}

function startTtsFromCurrentChapter() {
  if (!currentBook) {
    if (typeof showToast === "function") showToast("Сначала откройте книгу", "error");
    return;
  }
  const visible = collectFromVisiblePage();
  if (visible && visible.length) {
    beginQueue(visible);
    return;
  }
  const list = collectSentencesFromChapter(currentChapterIndex);
  if (!list.length) {
    if (typeof showToast === "function") showToast("В этой главе нет текста", "error");
    return;
  }
  beginQueue(list);
}

function startTtsFromPick() {
  if (!currentBook || !ttsPicked) {
    startTtsFromCurrentChapter();
    return;
  }
  const list = collectFromPick(
    ttsPicked.ch,
    ttsPicked.si,
    ttsPicked.text || ""
  );
  if (!list.length) {
    startTtsFromCurrentChapter();
    return;
  }
  currentChapterIndex = list[0].ch;
  highlightSentence(list[0].ch, list[0].si);
  beginQueue(list);
}

function restartTtsWithNewSettings() {
  if (!ttsSentences.length || ttsStopped) return;
  
  const rest = ttsSentences.slice(ttsPos);
  beginQueue(rest);
}

const SLEEP_STEPS = [0, 5, 15, 30, 45, 60, 90, -1];
let sleepSelectedStep = 0;
let sleepActive = false;
let sleepDurationMs = 0;

function sleepStepLabel(step) {
  const v = SLEEP_STEPS[step] ?? 0;
  if (v === 0) return "Выкл";
  if (v < 0) return "До конца главы";
  return v + " мин";
}

function formatSleepLeft() {
  if (!sleepActive) return sleepStepLabel(sleepSelectedStep);
  if (sleepStopAtChapterEnd) return "до конца главы";
  if (!sleepTimerEndsAt) return sleepStepLabel(sleepSelectedStep);
  const sec = Math.max(0, Math.round((sleepTimerEndsAt - Date.now()) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m + ":" + String(s).padStart(2, "0");
}

function updateSleepLabel() {
  const el = $("#ttsSleepVal");
  if (el) el.textContent = formatSleepLeft();
  const range = $("#ttsSleepRange");
  const startBtn = $("#btnTtsSleepStart");
  const cancelBtn = $("#btnTtsSleepCancel");
  if (sleepActive && sleepDurationMs > 0 && !sleepStopAtChapterEnd && range) {
    const left = Math.max(0, sleepTimerEndsAt - Date.now());
    const ratio = left / sleepDurationMs;
    range.value = String(Math.round(ratio * sleepSelectedStep));
  }
  if (startBtn) {
    startBtn.disabled = sleepActive || sleepSelectedStep <= 0;
    startBtn.textContent = sleepActive ? "Идёт…" : "Старт";
  }
  if (cancelBtn) {
    cancelBtn.classList.toggle("hidden", !sleepActive);
  }
  const badge = $("#sleepHeaderBadge");
  const badgeText = $("#sleepHeaderText");
  if (badge) {
    badge.classList.toggle("hidden", !sleepActive);
    if (sleepActive && badgeText) {
      if (sleepStopAtChapterEnd) badgeText.textContent = "глава";
      else badgeText.textContent = formatSleepLeft();
    }
  }
}

function clearSleepTimer(resetSelect) {
  if (sleepTimerId) {
    clearTimeout(sleepTimerId);
    sleepTimerId = null;
  }
  if (sleepCountdownId) {
    clearInterval(sleepCountdownId);
    sleepCountdownId = null;
  }
  sleepTimerEndsAt = 0;
  sleepDurationMs = 0;
  sleepStopAtChapterEnd = false;
  sleepActive = false;
  if (resetSelect) {
    sleepSelectedStep = 0;
    if ($("#ttsSleepRange")) $("#ttsSleepRange").value = "0";
  } else if ($("#ttsSleepRange") && !sleepActive) {
    $("#ttsSleepRange").value = String(sleepSelectedStep);
  }
  updateSleepLabel();
}

function startSleepTimerFromUi() {
  const step = sleepSelectedStep;
  const mins = SLEEP_STEPS[step] ?? 0;
  clearSleepTimer(false);
  if (step <= 0 || mins === 0) {
    updateSleepLabel();
    return;
  }
  sleepActive = true;
  sleepSelectedStep = step;
  if (mins < 0) {
    sleepStopAtChapterEnd = true;
    sleepDurationMs = 0;
    sleepTimerEndsAt = 0;
    updateSleepLabel();
    if (typeof showToast === "function") showToast("Таймер: до конца главы", "ok");
    return;
  }
  sleepDurationMs = mins * 60 * 1000;
  sleepTimerEndsAt = Date.now() + sleepDurationMs;
  sleepTimerId = setTimeout(() => {
    if (typeof Achievements !== "undefined") Achievements.sleepExpired();
    clearSleepTimer(true);
    stopTts();
    if (typeof showToast === "function") showToast("Таймер сна", "ok");
  }, sleepDurationMs);
  sleepCountdownId = setInterval(updateSleepLabel, 1000);
  updateSleepLabel();
  if (typeof showToast === "function") showToast("Таймер: " + mins + " мин", "ok");
}

$("#ttsSleepRange")?.addEventListener("input", (e) => {
  if (sleepActive) return;
  sleepSelectedStep = Number(e.target.value) || 0;
  updateSleepLabel();
  const startBtn = $("#btnTtsSleepStart");
  if (startBtn) startBtn.disabled = sleepSelectedStep <= 0;
});

$("#btnTtsSleepStart")?.addEventListener("click", () => {
  if (sleepActive || sleepSelectedStep <= 0) return;
  startSleepTimerFromUi();
});

$("#btnTtsSleepCancel")?.addEventListener("click", () => {
  clearSleepTimer(true);
  if (typeof showToast === "function") showToast("Таймер сброшен", "ok");
});

$("#sleepHeaderBadge")?.addEventListener("click", (e) => {
  e.stopPropagation();
  if (!ttsPanelOpen) openTtsPanel();
});

$("#ttsVolume")?.addEventListener("input", (e) => {
  const v = Number(e.target.value);
  settings.volume = v;
  if ($("#ttsVolumeVal")) $("#ttsVolumeVal").textContent = Math.round(v * 100) + "%";
  if (ttsAudio) ttsAudio.volume = Math.min(1, Math.max(0, v));
  saveSettings();
});

function finishTts() {
  isSpeaking = false;
  ttsStopped = true;
  setScrollLock(false);
  setPlayIcon(false);
  updateMediaSession("none");
  updateReaderBarTts();
  setTtsPlayDisabled(false);
  if (ttsStatus) ttsStatus.textContent = ttsPos >= ttsSentences.length - 1 ? "Готово" : "";
  clearHighlight();
  if (!ttsPanelOpen) document.body.classList.remove("tts-pick-mode");
  if (typeof restoreReadingView === "function") {
    try {
      restoreReadingView();
    } catch (_) {}
  }
}

function stopTts(updateUi = true) {
  if (
    typeof currentBook !== "undefined" &&
    currentBook &&
    ttsSentences.length &&
    ttsPos >= 0 &&
    ttsPos < ttsSentences.length
  ) {
    const cur = ttsSentences[ttsPos];
    if (cur && cur.ch != null && cur.si != null) {
      currentBook.lastTts = { ch: cur.ch, si: cur.si };
    }
  }
  ttsGeneration++;
  ttsStopped = true;
  isSpeaking = false;
  setScrollLock(false);
  if (ttsAbort) {
    try { ttsAbort.abort(); } catch (_) {}
    ttsAbort = null;
  }
  try {
    ttsAudio.pause();
    ttsAudio.onended = null;
    ttsAudio.onerror = null;
    ttsAudio.removeAttribute("src");
    ttsAudio.load();
  } catch (_) {}
  clearPrefetch();

  if (updateUi) {
    setPlayIcon(false);
    updateReaderBarTts();
    setTtsPlayDisabled(false);
    if (ttsStatus) ttsStatus.textContent = "";
    clearHighlight();
    if (!ttsPanelOpen) document.body.classList.remove("tts-pick-mode");
    if (typeof restoreReadingView === "function") {
      try {
        restoreReadingView();
      } catch (_) {}
    }
  }
}

