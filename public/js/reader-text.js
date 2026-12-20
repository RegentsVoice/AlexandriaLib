// Offsets use UTF-16 indices, matching JavaScript strings and DOM Range.
const ReaderText = (() => {
  function* iterateParagraphs(text) {
    const re = /[^\n]+(?:\n(?!\n)[^\n]+)*/g;
    for (const match of String(text || "").matchAll(re)) {
      yield { start: match.index, end: match.index + match[0].length, text: match[0] };
    }
  }
  function paragraphs(text) { return [...iterateParagraphs(text)]; }

  function* segmentParagraphs(text) {
    for (const p of iterateParagraphs(text)) {
      const line = p.text.match(/^([^\r\n]+)(\r?\n)/);
      if (line && isNumberedHeading(line[1])) {
        const end = p.start + line[0].length;
        yield { start: p.start, end, text: line[0] };
        if (end < p.end) yield { start: end, end: p.end, text: text.slice(end, p.end) };
      } else yield p;
    }
  }

  function segments(text, max = 500) {
    if (!Number.isInteger(max) || max < 2) throw new RangeError("Invalid segment size");
    const result = [];
    for (const p of segmentParagraphs(text)) {
      // Retain every character and its source offset, including whitespace.
      const sentences = p.text.matchAll(/[\s\S]+?(?:[.!?…]+[»”"']*(?=\s|$)\s*|$)/g);
      for (const sentence of sentences) {
        let start = p.start + sentence.index;
        const end = start + sentence[0].length;
        while (start < end) {
          let stop = Math.min(end, start + max);
          if (stop < end) {
            const part = text.slice(start, stop);
            const space = Math.max(part.lastIndexOf(" "), part.lastIndexOf("\n"));
            if (space >= Math.floor(max / 2)) stop = start + space + 1;
            const code = text.charCodeAt(stop - 1);
            if (code >= 0xd800 && code <= 0xdbff) stop--;
          }
          result.push({ start, end: stop, text: text.slice(start, stop), si: result.length });
          start = stop;
        }
      }
    }
    return result;
  }

  function titlePrefix(text, title) {
    const normalize = s => String(s || "").replace(/\s+/g, " ").trim();
    const expected = normalize(title);
    if (!expected) return { count: 0, firstEnd: 0, end: 0 };
    let count = 0, firstEnd = 0, end = 0;
    for (const paragraph of iterateParagraphs(text)) {
      if (normalize(paragraph.text) !== expected) break;
      count++;
      if (count === 1) firstEnd = paragraph.end;
      end = paragraph.end;
    }
    return { count, firstEnd, end };
  }
  function isNumberedHeading(title) {
    return /^(?:(?:глава|часть|раздел|том|chapter|part)\s*)?\d+(?:[.·–—-]\d+)*[.)]?$/iu.test(String(title || "").trim());
  }
  function speechSegments(segments, text, title) {
    const prefix = titlePrefix(text, title);
    return segments.filter(s =>
      (prefix.count < 2 || s.start < prefix.firstEnd || s.start >= prefix.end) && /[\p{L}\p{N}]/u.test(s.text));
  }

  function layoutMode(preference, screenWidth, fontSize = 18) {
    if (preference === "scroll" || preference === "page") return preference;
    const minSpreadWidth = Math.max(760, fontSize * 36 + 120);
    return screenWidth >= minSpreadWidth ? "spread" : "page";
  }

  function progression(chapters, ch, offset) {
    if (Number.isFinite(chapters[ch]?.start) && Number.isFinite(chapters[ch]?.length)) {
      const last = chapters[chapters.length - 1];
      const total = last.start + last.length;
      return total ? Math.max(0, Math.min(1,
        (chapters[ch].start + Math.min(Math.max(0, offset), chapters[ch].length)) / total)) : 0;
    }
    const total = chapters.reduce((n, c) => n + (c.text || "").length, 0);
    if (!total) return 0;
    let before = 0;
    for (let i = 0; i < ch; i++) before += (chapters[i]?.text || "").length;
    return Math.max(0, Math.min(1, (before + Math.min(Math.max(0, offset), (chapters[ch]?.text || "").length)) / total));
  }
  // Book pages use the same fixed 1800-character unit as the library page count.
  function bookPages(chapters, ch, offset) {
    const length = i => Number.isFinite(chapters[i]?.length) ? chapters[i].length : (chapters[i]?.text || "").length;
    const last = chapters.length - 1;
    const total = Number.isFinite(chapters[last]?.start) ? chapters[last].start + length(last)
      : chapters.reduce((sum, _, i) => sum + length(i), 0);
    const start = Number.isFinite(chapters[ch]?.start) ? chapters[ch].start
      : chapters.slice(0, ch).reduce((sum, _, i) => sum + length(i), 0);
    const pages = Math.max(1, Math.ceil(total / 1800));
    return { current: Math.max(1, Math.min(pages, Math.ceil((start + Math.max(0, Math.min(offset, length(ch)))) / 1800))), total: pages };
  }
  return { paragraphs, segments, progression, bookPages, titlePrefix, isNumberedHeading, speechSegments, layoutMode };
})();
if (typeof module !== "undefined" && module.exports) module.exports = ReaderText;
