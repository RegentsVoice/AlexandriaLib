let sharedRules = [];
let sharedLimit = 50;
let sharedEditing = null;
let sharedLoad = 0;

function resetSharedForm() {
  sharedEditing = null;
  $("#sharedSource").value = "";
  $("#sharedSource").readOnly = false;
  $("#sharedSpoken").value = "";
  $("#sharedCancel").classList.add("hidden");
}

function renderSharedRules() {
  const list = $("#sharedRulesList");
  if (!list) return;
  const query = $("#sharedSearch").value.trim().toLocaleLowerCase("ru");
  const matches = sharedRules.filter(r => (r.source + " " + r.spoken).toLocaleLowerCase("ru").includes(query));
  list.replaceChildren();
  if (!matches.length) {
    const empty = document.createElement("p");
    empty.className = "settings-hint";
    empty.textContent = query ? "Ничего не найдено" : "Общих исправлений пока нет.";
    list.append(empty);
  }
  for (const rule of matches.slice(0, sharedLimit)) {
    const row = document.createElement("div");
    row.className = "shared-rule";
    const text = document.createElement("span");
    text.textContent = rule.source + " → " + rule.spoken;
    const actions = document.createElement("div");
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "btn-secondary";
    edit.textContent = "Изменить";
    edit.onclick = () => {
      sharedEditing = rule.source;
      $("#sharedSource").value = rule.source;
      $("#sharedSource").readOnly = true;
      $("#sharedSpoken").value = rule.spoken;
      $("#sharedCancel").classList.remove("hidden");
      $("#sharedSpoken").focus();
    };
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "btn-secondary";
    remove.textContent = "Удалить";
    remove.onclick = async () => {
      if (!confirm("Удалить «" + rule.source + "» из общих исправлений?")) return;
      try {
        await api("/api/pronunciations/shared", { method: "DELETE", body: JSON.stringify({ source: rule.source }) });
        if (sharedEditing === rule.source) resetSharedForm();
        clearPrefetch();
        await loadSharedPronunciations();
        showToast("Исправление удалено", "ok");
      } catch (error) { showToast(error.message, "error"); }
    };
    actions.append(edit, remove);
    row.append(text, actions);
    list.append(row);
  }
  $("#sharedMore").classList.toggle("hidden", matches.length <= sharedLimit);
}

async function loadSharedPronunciations() {
  const sequence = ++sharedLoad;
  try {
    const data = await api("/api/pronunciations/settings");
    if (sequence !== sharedLoad) return;
    sharedRules = data.rules;
    $("#useSharedPronunciations").checked = data.enabled;
    renderSharedRules();
  } catch (error) { if (sequence === sharedLoad) showToast(error.message, "error"); }
}

$("#useSharedPronunciations")?.addEventListener("change", async event => {
  const input = event.target, enabled = input.checked;
  input.disabled = true;
  try {
    await api("/api/pronunciations/settings", { method: "PUT", body: JSON.stringify({ enabled }) });
    clearPrefetch();
    showToast("Настройка сохранена", "ok");
  } catch (error) { input.checked = !enabled; showToast(error.message, "error"); }
  finally { input.disabled = false; }
});
$("#sharedPronunciationForm")?.addEventListener("submit", async event => {
  event.preventDefault();
  const button = $("#sharedSave");
  button.disabled = true;
  try {
    await api("/api/pronunciations/shared", {
      method: "PUT", body: JSON.stringify({ source: $("#sharedSource").value.trim(), spoken: $("#sharedSpoken").value.trim() })
    });
    resetSharedForm();
    clearPrefetch();
    await loadSharedPronunciations();
    showToast("Исправление сохранено", "ok");
  } catch (error) { showToast(error.message, "error"); }
  finally { button.disabled = false; }
});
$("#sharedCancel")?.addEventListener("click", resetSharedForm);
$("#sharedSearch")?.addEventListener("input", () => { sharedLimit = 50; renderSharedRules(); });
$("#sharedMore")?.addEventListener("click", () => { sharedLimit += 50; renderSharedRules(); });
