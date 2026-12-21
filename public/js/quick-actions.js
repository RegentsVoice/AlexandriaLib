
const QUICK_ACTIONS = [
  { id: "toc", label: "Оглавление", key: "T", icon: "toc", button: "#btnToc" },
  { id: "search", label: "Поиск по книге", key: "/", icon: "search", button: "#btnReaderSearch" },
  { id: "marks", label: "Закладки и заметки", key: "M", icon: "bookmark", button: "#btnReaderMarks" },
  { id: "bookmark", label: "Добавить закладку", key: "B", icon: "plus", button: "#btnQuickBookmark" },
  { id: "play", label: "Воспроизведение", key: "Space", icon: "play", button: "#btnQuickPlay" },
  { id: "audio", label: "Настройки озвучки", key: "A", icon: "headphones", button: "#btnTtsPanel" }
];

function quickActionPreferences() {
  const saved = Array.isArray(settings.quickActions) ? settings.quickActions : [];
  const result = [];
  for (const entry of saved) {
    if (entry && QUICK_ACTIONS.some(a => a.id === entry.id) && !result.some(a => a.id === entry.id))
      result.push({ id: entry.id, pinned: entry.pinned === true });
  }
  for (const action of QUICK_ACTIONS) {
    if (!result.some(a => a.id === action.id))
      result.push({ id: action.id, pinned: ["toc", "search", "marks", "audio"].includes(action.id) });
  }
  return result;
}

function closeQuickMenu(focus = false) {
  $("#quickMenu").classList.add("hidden");
  $("#btnQuickMenu").setAttribute("aria-expanded", "false");
  if (focus) $("#btnQuickMenu").focus();
}

function runQuickAction(id) {
  if (!currentBook || $("#readerView").classList.contains("hidden")) return;
  closeQuickMenu();
  if (id === "play") $("#btnTtsPlay").click();
  else {
    const action = QUICK_ACTIONS.find(a => a.id === id);
    if (action) $(action.button)?.click();
  }
}

function quickIcon(icon) {
  return '<svg class="icon" aria-hidden="true"><use href="#i-' + icon + '"/></svg>';
}

function renderQuickToolbar() {
  const menuButton = $("#btnQuickMenu");
  const header = menuButton.parentElement;
  const items = $("#quickMenuItems");
  const enabled = settings.quickActionsEnabled === true;
  menuButton.classList.toggle("hidden", !enabled);
  if (!enabled) closeQuickMenu();
  items.replaceChildren();
  let priority = 0;
  const prefs = enabled ? quickActionPreferences() : QUICK_ACTIONS.map(action =>
    ({ id: action.id, pinned: ["toc", "search", "marks", "audio"].includes(action.id) }));
  for (const pref of prefs) {
    const action = QUICK_ACTIONS.find(a => a.id === pref.id);
    const button = $(action.button);
    header.insertBefore(button, menuButton);
    button.classList.toggle("quick-unpinned", !pref.pinned);
    button.dataset.quickPriority = String(pref.pinned ? priority++ : -1);
    button.title = action.label + " (" + action.key + ")";
    button.setAttribute("aria-label", button.title);
    const item = document.createElement("button");
    item.type = "button";
    item.className = "quick-menu-item";
    item.innerHTML = quickIcon(action.icon) + "<span>" + action.label + "</span><kbd>" + action.key + "</kbd>";
    item.addEventListener("click", () => runQuickAction(action.id));
    items.appendChild(item);
  }
}

function saveQuickActions(prefs) {
  settings.quickActions = prefs;
  saveSettings();
  renderQuickToolbar();
  renderQuickSettings();
}

function renderQuickSettings() {
  const list = $("#quickActionSettings");
  list.replaceChildren();
  $("#enableQuickActions").checked = settings.quickActionsEnabled === true;
  const prefs = quickActionPreferences();
  prefs.forEach((pref, index) => {
    const action = QUICK_ACTIONS.find(a => a.id === pref.id);
    const row = document.createElement("div");
    row.className = "quick-setting-row";
    row.innerHTML = '<span class="quick-setting-icon">' + quickIcon(action.icon) + '</span>' +
      '<label class="quick-setting-label"><strong>' + action.label + '</strong><small>Показать на панели</small></label>' +
      '<kbd>' + action.key + '</kbd><div class="quick-order"></div>';
    const check = document.createElement("input");
    check.type = "checkbox";
    check.checked = pref.pinned;
    check.setAttribute("aria-label", "Показать на панели: " + action.label);
    row.querySelector("label").prepend(check);
    check.addEventListener("change", () => {
      pref.pinned = check.checked;
      saveQuickActions(prefs);
      list.querySelectorAll("input")[index]?.focus();
    });
    const order = row.querySelector(".quick-order");
    for (const direction of [-1, 1]) {
      const move = document.createElement("button");
      move.type = "button";
      move.textContent = direction < 0 ? "↑" : "↓";
      move.title = direction < 0 ? "Выше" : "Ниже";
      move.setAttribute("aria-label", action.label + ": " + move.title);
      move.disabled = index + direction < 0 || index + direction >= prefs.length;
      move.addEventListener("click", () => {
        [prefs[index], prefs[index + direction]] = [prefs[index + direction], prefs[index]];
        saveQuickActions(prefs);
        const nextRow = list.children[index + direction];
        const nextButton = nextRow?.querySelectorAll(".quick-order button")[direction < 0 ? 0 : 1];
        (nextButton?.disabled ? nextRow?.querySelector("input") : nextButton)?.focus();
      });
      order.appendChild(move);
    }
    list.appendChild(row);
  });
}

function addQuickBookmark() {
  if (!currentBook) return;
  const book = currentBook;
  const pos = readerSelectionPosition();
  if (book.bookmarks?.some(m => m.chapterIndex === pos.ch && m.charOffset === pos.offset)) {
    showToast("Закладка здесь уже есть", "ok");
    return;
  }
  openPageBookmarkEditor(pos);
}

function handleQuickShortcut(e) {
  if (settings.quickActionsEnabled !== true || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || e.repeat ||
      !currentBook || $("#readerView").classList.contains("hidden") ||
      document.querySelector(".overlay:not(.hidden)")) return false;
  if (e.code === "Space" && e.target?.closest?.("button, a")) return false;
  const codes = { KeyT: "toc", Slash: "search", KeyM: "marks", KeyA: "audio", KeyB: "bookmark", Space: "play" };
  const id = codes[e.code];
  if (!id) return false;
  e.preventDefault();
  runQuickAction(id);
  return true;
}

$("#btnQuickBookmark").addEventListener("click", addQuickBookmark);
$("#btnQuickPlay").addEventListener("click", () => $("#btnTtsPlay").click());
$("#btnQuickMenu").addEventListener("click", () => {
  const menu = $("#quickMenu");
  const opening = menu.classList.contains("hidden");
  menu.classList.toggle("hidden", !opening);
  $("#btnQuickMenu").setAttribute("aria-expanded", String(opening));
  if (opening) menu.querySelector("button")?.focus();
});
$("#quickCustomize").addEventListener("click", () => {
  closeQuickMenu(true);
  openSettings("keys");
});
$("#enableQuickActions").addEventListener("change", e => {
  settings.quickActionsEnabled = e.target.checked;
  saveSettings();
  renderQuickToolbar();
});
$("#resetQuickActions").addEventListener("click", () => {
  delete settings.quickActions;
  delete settings.quickActionsEnabled;
  saveSettings();
  renderQuickToolbar();
  renderQuickSettings();
});
document.addEventListener("click", e => {
  if (!e.target.closest("#quickMenu, #btnQuickMenu")) closeQuickMenu();
});
document.addEventListener("keydown", e => {
  const menu = $("#quickMenu");
  if (menu.classList.contains("hidden")) return;
  if (e.key === "Escape") {
    e.preventDefault();
    e.stopImmediatePropagation();
    closeQuickMenu(true);
  } else if (["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key) && menu.contains(document.activeElement)) {
    const buttons = [...menu.querySelectorAll("button")];
    const index = buttons.indexOf(document.activeElement);
    const next = e.key === "Home" ? 0 : e.key === "End" ? buttons.length - 1 :
      (index + (e.key === "ArrowUp" ? -1 : 1) + buttons.length) % buttons.length;
    e.preventDefault();
    e.stopImmediatePropagation();
    buttons[next].focus();
  }
}, true);
