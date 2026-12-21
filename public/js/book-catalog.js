const BookCatalog = (() => {
  const names = { unknown: "Неизвестно", original: "Оригинал", fanfic: "Фанфик", translation: "Перевод" };
  const sources = { file: "Файл", manual: "Карточка", google: "Google Books", openlibrary: "Open Library", wikidata: "Wikidata" };
  const dialog = $("#catalogDialog");
  let id = "", options = [], source = "manual", sourceId = "", request = 0;
  const settingKey = () => "al_catalog_auto_" + (currentUser?.id || "");
  const auto = () => localStorage.getItem(settingKey()) === "1";
  const genres = value => String(value || "").split(/[,;\n]/).map(s => s.trim()).filter(Boolean).slice(0, 20);
  function settings() {
    $("#catalogAuto").checked = auto();
    const select = $("#catalogBook");
    const previous = select.value;
    const available = books.filter(canEditBookLocal);
    select.innerHTML = available.length ? available.map(b => '<option value="' + escapeHtml(b.id) + '">' +
      escapeHtml(b.title) + '</option>').join("") : '<option value="">Нет книг</option>';
    if (available.some(b => b.id === previous)) select.value = previous;
    $("#catalogRecognize").disabled = !available.length;
  }
  function uploadSetting() { $("#uploadRecognize").checked = auto(); }
  function detail(book) {
    const c = book?.catalog || {};
    $("#detailCatalogType").value = c.type || "unknown";
    $("#detailCatalogGenres").value = (c.genres || []).join(", ");
    const parts = [c.type && c.type !== "unknown" ? names[c.type] : "", ...(c.genres || [])].filter(Boolean);
    $("#detailCatalogText").textContent = parts.join(" · ");
    $("#detailCatalogInfo").classList.toggle("hidden", !parts.length);
    $("#btnDetailRecognize").classList.toggle("hidden", !canEditBookLocal(book));
  }
  function detailValue(book) {
    const c = book?.catalog || {}, type = $("#detailCatalogType").value, gs = genres($("#detailCatalogGenres").value);
    const unchanged = type === (c.type || "unknown") && JSON.stringify(gs) === JSON.stringify(c.genres || []);
    return { type, genres: gs, source: unchanged ? (c.source || "manual") : "manual", sourceId: unchanged ? (c.sourceId || "") : "" };
  }
  function fill(c, overwrite) {
    if (!c) return;
    const hadCatalog = $("#catalogTypeInput").value !== "unknown" || !!$("#catalogGenresInput").value.trim();
    const fields = [["#catalogTitleInput", c.title], ["#catalogAuthorInput", c.author],
      ["#catalogGenresInput", (c.genres || []).join(", ")], ["#catalogDescInput", c.description]];
    for (const [sel, value] of fields) {
      const el = $(sel);
      if (value && (overwrite || !el.value.trim())) el.value = value;
    }
    if (c.type && c.type !== "unknown" && (overwrite || $("#catalogTypeInput").value === "unknown"))
      $("#catalogTypeInput").value = c.type;
    if (overwrite || !hadCatalog) { source = c.source || "manual"; sourceId = c.sourceId || ""; }
  }
  async function open(bookId) {
    const book = findBookById(bookId);
    if (!book || !canEditBookLocal(book)) return;
    id = bookId; options = []; source = book.catalog?.source || "manual"; sourceId = book.catalog?.sourceId || "";
    $("#catalogTitleInput").value = book.title || "";
    $("#catalogAuthorInput").value = book.author === "Неизвестный автор" ? "" : book.author || "";
    $("#catalogTypeInput").value = book.catalog?.type || "unknown";
    $("#catalogGenresInput").value = (book.catalog?.genres || []).join(", ");
    $("#catalogDescInput").value = book.description || "";
    $("#catalogCandidate").innerHTML = "";
    $("#catalogStatus").textContent = "Читаем файл и ищем в каталогах…";
    $("#catalogFill").disabled = true;
    $("#catalogSave").disabled = true;
    if (!dialog.open) dialog.showModal();
    const token = ++request;
    try {
      const result = await api("/api/books/" + encodeURIComponent(id) + "/recognize", { method: "POST" });
      if (token !== request || !dialog.open) return;
      const local = result.local;
      if (local && (local.genres?.length || local.type !== "unknown"))
        options.push({ ...local, source: "file", title: local.title || book.title, author: local.author || "" });
      options.push(...(result.candidates || []));
      $("#catalogCandidate").innerHTML = options.length ? options.map((c, i) =>
        '<option value="' + i + '">' + escapeHtml(sources[c.source] || c.source) + " · " +
        escapeHtml(c.title || "Без названия") + (c.author ? " — " + escapeHtml(c.author) : "") + '</option>').join("") :
        '<option value="">Нет совпадений</option>';
      if (options.length) fill(options[0], false);
      const failed = (result.unavailable || []).map(k => sources[k] || k);
      $("#catalogStatus").textContent = (options.length ? "Проверьте предложенные сведения. Заполненные поля сохранены." : "Совпадений нет. Можно заполнить карточку вручную.") +
        (failed.length ? " Недоступны · " + failed.join(", ") + "." : "");
    } catch (error) {
      if (token !== request || !dialog.open) return;
      $("#catalogStatus").textContent = error.message || "Не удалось выполнить поиск.";
    } finally {
      if (token === request && dialog.open) {
        $("#catalogFill").disabled = !options.length;
        $("#catalogSave").disabled = false;
      }
    }
  }
  function close() { request++; dialog.close(); }
  $("#catalogClose").addEventListener("click", close);
  $("#catalogCancel").addEventListener("click", close);
  dialog.addEventListener("cancel", () => { request++; });
  $("#catalogFill").addEventListener("click", () => fill(options[Number($("#catalogCandidate").value)], true));
  for (const sel of ["#catalogTypeInput", "#catalogGenresInput"])
    $(sel).addEventListener("input", () => { source = "manual"; sourceId = ""; });
  $("#catalogSave").addEventListener("click", async () => {
    const title = $("#catalogTitleInput").value.trim();
    if (!title) { $("#catalogTitleInput").focus(); return; }
    const btn = $("#catalogSave"); btn.disabled = true;
    try {
      const updated = await api("/api/books/" + encodeURIComponent(id), { method: "PATCH", body: JSON.stringify({
        title, author: $("#catalogAuthorInput").value.trim(), description: $("#catalogDescInput").value.trim(),
        catalog: { type: $("#catalogTypeInput").value, genres: genres($("#catalogGenresInput").value), source, sourceId }
      }) });
      const book = findBookById(id);
      if (book) Object.assign(book, updated);
      await loadBooks();
      if (detailBookId === id) renderBookDetail(bookForCurrentUserView(findBookById(id)));
      close(); showToast("Карточка сохранена", "ok");
    } catch (error) { showToast(error.message || "Ошибка сохранения"); }
    finally { btn.disabled = false; }
  });
  $("#catalogAuto").addEventListener("change", e => localStorage.setItem(settingKey(), e.target.checked ? "1" : "0"));
  $("#catalogRecognize").addEventListener("click", () => open($("#catalogBook").value));
  $("#btnDetailRecognize").addEventListener("click", () => open(detailBookId));
  return { settings, uploadSetting, detail, detailValue, open };
})();
