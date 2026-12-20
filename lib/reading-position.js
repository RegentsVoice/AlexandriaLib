function validReadingPosition(body, chapterCount) {
  if (!body || !Number.isSafeInteger(body.chapterIndex) || body.chapterIndex < 0 ||
      body.chapterIndex >= chapterCount || !Number.isSafeInteger(body.charOffset) || body.charOffset < 0 ||
      !Number.isFinite(body.progress) || body.progress < 0 || body.progress > 100) return false;
  const t = body.lastTts;
  return t == null || (Number.isSafeInteger(t.ch) && t.ch >= 0 && t.ch < chapterCount &&
    Number.isSafeInteger(t.si) && t.si >= 0);
}
module.exports = { validReadingPosition };
