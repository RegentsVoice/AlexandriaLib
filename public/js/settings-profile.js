function progressSettings(s) {
  const keys = ["showChapterPages", "showBookPages", "showBookPercent"];
  if (!keys.some(key => typeof s[key] === "boolean") && s.pageIndicatorMode === "chapter")
    return { showChapterPages: true, showBookPages: false, showBookPercent: false };
  return { showChapterPages: s.showChapterPages === true, showBookPages: s.showBookPages !== false,
    showBookPercent: s.showBookPercent === true };
}
// Only device preferences are portable. Account data and credentials are excluded.
function normalizeSettingsProfile(s) {
  const out = {};
  const choice = (key, values) => { if (values.includes(s[key])) out[key] = s[key]; };
  const range = (key, min, max) => {
    if (typeof s[key] === "number" && Number.isFinite(s[key]))
      out[key] = Math.min(max, Math.max(min, s[key]));
  };
  choice("theme", ["light", "dark", "sepia"]);
  choice("layoutMode", ["spread", "page", "scroll"]);
  choice("contentWidth", ["narrow", "normal", "wide"]);
  for (const key of ["showChapterPages", "showBookPages", "showBookPercent"])
    if (typeof s[key] === "boolean") out[key] = s[key];
  if (!["showChapterPages", "showBookPages", "showBookPercent"].some(key => key in out) && s.pageIndicatorMode === "chapter") {
    out.showChapterPages = true;
    out.showBookPages = false;
  }
  choice("speaker", ["xenia", "kseniya", "baya", "aidar", "eugene"]);
  range("fontSize", 14, 28);
  range("lineHeight", 1.3, 2);
  range("speed", 0.7, 1.4);
  range("volume", 0, 1);
  for (const key of ["showWaveform", "showMiniPlayer"])
    if (typeof s[key] === "boolean") out[key] = s[key];
  if (Array.isArray(s.quickActions)) {
    const ids = ["toc", "search", "marks", "audio", "bookmark", "play"];
    out.quickActions = [];
    for (const entry of s.quickActions) {
      if (entry && ids.includes(entry.id) && !out.quickActions.some(a => a.id === entry.id))
        out.quickActions.push({ id: entry.id, pinned: entry.pinned === true });
    }
  }
  return out;
}
if (typeof module !== "undefined" && module.exports) module.exports = { normalizeSettingsProfile, progressSettings };
