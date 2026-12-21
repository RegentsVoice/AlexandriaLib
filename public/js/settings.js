function loadSettings() {
  try {
    const s = JSON.parse((localStorage.getItem("al_settings") || localStorage.getItem("sr_settings")) || "{}");
    if (!["auto", "page", "spread", "scroll"].includes(s.layoutMode)) s.layoutMode = "spread";
    if (s.layoutMode === "auto") s.layoutMode = "spread";
    s.theme = s.theme === "black" ? "dark" : ["light", "dark", "sepia"].includes(s.theme) ? s.theme : "light";
    Object.assign(s, progressSettings(s));
    delete s.pageIndicatorMode;
    if (s.volume == null) s.volume = 1;
    if (s.showWaveform == null) s.showWaveform = true;
    if (s.showMiniPlayer == null) s.showMiniPlayer = true;
    return s;
  } catch {
    return {
      layoutMode: "spread",
      theme: "light",
      ...progressSettings({}),
      volume: 1,
      showWaveform: true,
      showMiniPlayer: true,
    };
  }
}

function saveSettings() {
  localStorage.setItem("al_settings", JSON.stringify(settings));
}

$("#exportSettings")?.addEventListener("click", () => {
  const profile = { version: 1, settings: normalizeSettingsProfile(settings) };
  const url = URL.createObjectURL(new Blob([JSON.stringify(profile, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "alexandria-settings.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
$("#importSettings")?.addEventListener("click", () => $("#settingsFile").click());
$("#settingsFile")?.addEventListener("change", async (event) => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  try {
    if (file.size > 65536) throw new Error("Слишком большой файл настроек");
    const profile = JSON.parse(await file.text());
    if (profile?.version !== 1 || !profile.settings || typeof profile.settings !== "object" || Array.isArray(profile.settings))
      throw new Error("Неизвестный формат настроек");
    const next = normalizeSettingsProfile(profile.settings);
    if (!Object.keys(next).length) throw new Error("В файле нет поддерживаемых настроек");
    if (!confirm("Заменить настройки этого браузера?")) return;
    settings = { layoutMode: "spread", theme: "light", volume: 1,
      showWaveform: true, showMiniPlayer: true, ...next, ...progressSettings(next) };
    saveSettings();
    applySettings();
    showToast("Настройки импортированы", "ok");
  } catch (error) { showToast(error.message || "Ошибка импорта", "error"); }
});

function applySettings() {
  const root = document.documentElement;
  const fontSize = settings.fontSize || 18;
  const lineHeight = settings.lineHeight || 1.65;
  const theme = settings.theme || "light";
  const width = settings.contentWidth || "normal";

  root.style.setProperty("--reader-font-size", fontSize + "px");
  root.style.setProperty("--reader-line-height", String(lineHeight));

  const widths = { narrow: "560px", normal: "680px", wide: "860px" };
  root.style.setProperty("--reader-max-width", widths[width] || "680px");

  const nextTheme = ["dark", "light", "sepia"].includes(theme) ? theme : "light";
  root.setAttribute("data-theme", nextTheme);
  if (document.body) document.body.setAttribute("data-theme", nextTheme);

  const meta = document.querySelector('meta[name="theme-color"]');
  const colors = { dark: "#171717", light: "#f4f4f4", sepia: "#eee7da" };
  if (meta) meta.setAttribute("content", colors[nextTheme] || colors.light);

  const content = $("#readerContent");
  if (content) {
    content.style.fontSize = fontSize + "px";
    content.style.lineHeight = String(lineHeight);
    content.classList.remove("width-narrow", "width-wide");
    if (width === "narrow") content.classList.add("width-narrow");
    if (width === "wide") content.classList.add("width-wide");
  }

  applyLayoutMode();
  if ($("#readerLayoutMode")) $("#readerLayoutMode").value = settings.layoutMode || "spread";

  if ($("#fontSize")) {
    $("#fontSize").value = fontSize;
    $("#fontSizeVal").textContent = fontSize;
  }
  if ($("#lineHeight")) {
    $("#lineHeight").value = lineHeight;
    $("#lineHeightVal").textContent = lineHeight;
  }
  if ($("#contentWidth")) $("#contentWidth").value = width;
  $$("[data-progress-setting]").forEach(input => { input.checked = settings[input.dataset.progressSetting]; });
  if (typeof updatePageIndicator === "function") updatePageIndicator();
  if (typeof updateThemeSwatches === "function") updateThemeSwatches();

  if (settings.speaker && $("#ttsSpeaker")) $("#ttsSpeaker").value = settings.speaker;
  if (settings.speed && $("#ttsSpeed")) {
    $("#ttsSpeed").value = settings.speed;
    $("#ttsSpeedVal").textContent = Number(settings.speed).toFixed(1) + "×";
  }
  const vol = settings.volume != null ? Number(settings.volume) : 1;
  if ($("#ttsVolume")) {
    $("#ttsVolume").value = vol;
    $("#ttsVolumeVal").textContent = Math.round(vol * 100) + "%";
  }
  if (typeof ttsAudio !== "undefined" && ttsAudio) {
    ttsAudio.volume = Math.min(1, Math.max(0, vol));
  }
  if ($("#settingShowWaveform")) $("#settingShowWaveform").checked = settings.showWaveform !== false;
  if ($("#settingShowMiniPlayer")) $("#settingShowMiniPlayer").checked = settings.showMiniPlayer !== false;
  if (typeof updateReaderBarTts === "function") updateReaderBarTts();
  if (typeof renderQuickToolbar === "function") renderQuickToolbar();
}

function updateAdminTabsVisibility() {
  const isAdmin = !!(currentUser && currentUser.isAdmin);
  $$(".settings-tab.admin-only").forEach((t) => {
    t.classList.toggle("hidden", !isAdmin);
  });
}

let settingsReturnFocus = null;
function openSettings(tab) {
  settingsReturnFocus = document.activeElement;
  applySettings();
  updateThemeSwatches();
  updateAdminTabsVisibility();
  const isAdmin = !!(currentUser && currentUser.isAdmin);
  let target = tab || "theme";
  if (!isAdmin && (target === "server" || target === "users")) target = "theme";
  selectSettingsTab(target);
  if (isAdmin && target === "server") loadServerConfig();
  if (isAdmin && target === "users") loadAdminUsers();
  $("#settingsOverlay").classList.remove("hidden");
  $("#btnCloseSettings").focus();
}

function closeSettings() {
  $("#settingsOverlay").classList.add("hidden");
  settingsReturnFocus?.focus();
}

function selectSettingsTab(name) {
  $$(".settings-tab").forEach((t) => {
    const on = t.dataset.tab === name;
    t.classList.toggle("active", on);
    t.setAttribute("aria-selected", on ? "true" : "false");
  });
  $$(".settings-pane").forEach((p) => {
    const on = p.dataset.pane === name;
    p.classList.toggle("active", on);
    if (on) p.removeAttribute("hidden");
    else p.setAttribute("hidden", "");
  });
  if (name === "catalog" && typeof BookCatalog !== "undefined") BookCatalog.settings();
  if (name === "server" && currentUser?.isAdmin) loadServerConfig();
  if (name === "users" && currentUser?.isAdmin) loadAdminUsers();
  if (name === "keys" && typeof renderQuickSettings === "function") renderQuickSettings();
  if (name === "pronunciations" && typeof loadSharedPronunciations === "function") loadSharedPronunciations();
}

async function loadServerConfig() {
  try {
    const cfg = await api("/api/admin/config");
    const lo = $("#cfgLocalhostOnly");
    const reg = $("#cfgRegistrationDisabled");
    if (lo) lo.checked = !!cfg.localhostOnly;
    if (reg) reg.checked = !!cfg.registrationDisabled;
    const hint = $("#cfgServerHint");
    if (hint) hint.textContent = "";
  } catch (err) {
    showToast(err.message || "Ошибка загрузки настроек", "error");
  }
}

async function saveServerConfig() {
  const body = {
    localhostOnly: !!$("#cfgLocalhostOnly")?.checked,
    registrationDisabled: !!$("#cfgRegistrationDisabled")?.checked,
  };
  try {
    const res = await api("/api/admin/config", {
      method: "PUT",
      body: JSON.stringify(body),
    });
    const hint = $("#cfgServerHint");
    if (hint) {
      hint.textContent = res.message || "Сохранено";
      hint.className = "settings-hint";
    }
    showToast(res.message || "Настройки сервера сохранены", "ok");
  } catch (err) {
    showToast(err.message || "Ошибка сохранения", "error");
  }
}

let adminUsersCache = [];

async function loadAdminUsers() {
  const list = $("#adminUsersList");
  if (!list) return;
  list.innerHTML = "<p class='settings-hint'>Загрузка…</p>";
  try {
    const data = await api("/api/admin/users");
    adminUsersCache = data.users || [];
    const q = ($("#adminUserSearch")?.value || "").trim();
    renderAdminUsersList(q);
  } catch (err) {
    list.innerHTML = `<p class="settings-hint">${escapeHtml(err.message || "Ошибка")}</p>`;
  }
}

function renderAdminUsersList(query) {
  const list = $("#adminUsersList");
  if (!list) return;
  const q = String(query || "").trim().toLowerCase();
  const users = !q
    ? adminUsersCache
    : adminUsersCache.filter((u) => String(u.username || "").toLowerCase().includes(q));
  if (!adminUsersCache.length) {
    list.innerHTML = "<p class='settings-hint'>Нет пользователей</p>";
    return;
  }
  if (!users.length) {
    list.innerHTML = "<p class='settings-hint'>Никого не найдено</p>";
    return;
  }
  list.innerHTML = users
    .map((u) => {
      const me = currentUser && currentUser.id === u.id;
      return `<div class="admin-user-row" data-id="${u.id}" data-username="${escapeHtml(u.username || "")}">
        <div class="admin-user-main">
          <strong>${escapeHtml(u.username)}</strong>
          ${u.isAdmin ? '<span class="admin-badge">admin</span>' : ""}
          ${me ? '<span class="admin-badge me">вы</span>' : ""}
        </div>
        <div class="admin-user-actions">
          ${
            !me
              ? `<button type="button" class="btn-secondary sm" data-action="admin" data-id="${u.id}" data-admin="${u.isAdmin ? "0" : "1"}">${
                  u.isAdmin ? "Снять админа" : "Сделать админом"
                }</button>
          <button type="button" class="btn-secondary sm danger" data-action="del" data-id="${u.id}">Удалить</button>`
              : ""
          }
        </div>
      </div>`;
    })
    .join("");
  list.querySelectorAll("[data-action]").forEach((btn) => {
    btn.addEventListener("click", onAdminUserAction);
  });
}

async function onAdminUserAction(e) {
  const btn = e.currentTarget;
  const action = btn.dataset.action;
  const id = Number(btn.dataset.id);
  if (!Number.isFinite(id)) return;
  if (action === "admin") {
    const makeAdmin = btn.dataset.admin === "1";
    try {
      await api("/api/admin/users/" + id + "/set-admin", {
        method: "POST",
        body: JSON.stringify({ isAdmin: makeAdmin }),
      });
      showToast(makeAdmin ? "Права admin выданы" : "Права admin сняты", "ok");
      await loadAdminUsers();
    } catch (err) {
      showToast(err.message || "Ошибка", "error");
    }
    return;
  }
  if (action === "del") {
    if (!confirm("Удалить аккаунт, все его книги, закладки и прогресс? Это действие необратимо.")) return;
    try {
      await api("/api/admin/users/" + id, {
        method: "DELETE",
        body: JSON.stringify({ confirmDeletion: true }),
      });
      showToast("Пользователь удалён", "ok");
      await loadAdminUsers();
      await loadBooks();
    } catch (err) {
      showToast(err.message || "Ошибка", "error");
    }
  }
}

function setTheme(theme) {
  if (!["light", "dark", "sepia"].includes(theme)) return;
  const next = theme;
  if (settings.theme === next) {
    updateThemeSwatches();
    return;
  }
  settings.theme = next;
  saveSettings();
  applySettings();
  updateThemeSwatches();
}

function updateThemeSwatches() {
  const theme = settings.theme || "light";
  $$(".theme-swatch").forEach((s) => {
    const active = s.dataset.palette === theme;
    s.classList.toggle("active", active);
    s.setAttribute("aria-pressed", String(active));
  });
}

$("#btnSettings")?.addEventListener("click", () => openSettings());
$("#btnSettingsLib")?.addEventListener("click", () => openSettings());
$("#btnSettingsDetail")?.addEventListener("click", () => openSettings());

$("#btnCloseSettings")?.addEventListener("click", closeSettings);
$("#settingsOverlay")?.addEventListener("click", (e) => {
  if (e.target === $("#settingsOverlay")) closeSettings();
});

$$(".settings-tab").forEach((tab) => {
  tab.addEventListener("click", () => selectSettingsTab(tab.dataset.tab));
});

$$(".theme-swatch").forEach((sw) => {
  sw.addEventListener("click", () => {
    setTheme(sw.dataset.palette);
  });
});

$("#btnSaveServerConfig")?.addEventListener("click", () => saveServerConfig());

$("#settingShowWaveform")?.addEventListener("change", (e) => {
  settings.showWaveform = !!e.target.checked;
  saveSettings();
  if (typeof updateReaderBarTts === "function") updateReaderBarTts();
});
$("#settingShowMiniPlayer")?.addEventListener("change", (e) => {
  settings.showMiniPlayer = !!e.target.checked;
  saveSettings();
  if (typeof updateReaderBarTts === "function") updateReaderBarTts();
});
$("#adminUserSearch")?.addEventListener("input", (e) => {
  renderAdminUsersList(e.target.value || "");
});

$("#fontSize").addEventListener("input", (e) => {
  settings.fontSize = Number(e.target.value);
  $("#fontSizeVal").textContent = settings.fontSize;
  applySettings();
  saveSettings();
});

$("#lineHeight").addEventListener("input", (e) => {
  settings.lineHeight = Number(e.target.value);
  $("#lineHeightVal").textContent = settings.lineHeight;
  applySettings();
  saveSettings();
});

$("#settingsOverlay")?.addEventListener("keydown", e => {
  if (e.key === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    closeSettings();
  } else if (e.key === "Tab") {
    const controls = [...$("#settingsOverlay").querySelectorAll("button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex='-1'])")]
      .filter(el => el.getClientRects().length);
    if (!controls.length) return;
    if (e.shiftKey && document.activeElement === controls[0]) {
      e.preventDefault();
      controls[controls.length - 1].focus();
    } else if (!e.shiftKey && document.activeElement === controls[controls.length - 1]) {
      e.preventDefault();
      controls[0].focus();
    }
  }
});
$(".settings-tabs")?.addEventListener("keydown", e => {
  if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return;
  const tabs = [...$$(".settings-tab")].filter(t => !t.classList.contains("hidden"));
  const index = tabs.indexOf(document.activeElement);
  if (index < 0) return;
  const next = e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 :
    (index + (["ArrowLeft", "ArrowUp"].includes(e.key) ? -1 : 1) + tabs.length) % tabs.length;
  e.preventDefault();
  e.stopPropagation();
  selectSettingsTab(tabs[next].dataset.tab);
  tabs[next].focus();
});

$("#contentWidth").addEventListener("change", (e) => {
  settings.contentWidth = e.target.value;
  applySettings();
  saveSettings();
});

$("#readerLayoutMode")?.addEventListener("change", e => {
  settings.layoutMode = e.target.value;
  applySettings();
  saveSettings();
});

$$('[data-progress-setting]').forEach(input => input.addEventListener("change", () => {
  settings[input.dataset.progressSetting] = input.checked;
  saveSettings();
  updatePageIndicator();
}));
