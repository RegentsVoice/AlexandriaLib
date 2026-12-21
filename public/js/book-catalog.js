const BookCatalog = (() => {
  const sources = { file: "Файл", manual: "Карточка", google: "Google Books", openlibrary: "Open Library", wikidata: "Wikidata" };
  const names = { unknown: "Неизвестно", original: "Оригинал", fanfic: "Фанфик", translation: "Перевод" };
  const dialog = $("#catalogDialog");
  let id = "", options = [], source = "manual", sourceId = "", request = 0, selected = -1;
  let editing = false, draftCatalog = null, pendingCover = null;
  const settingKey = () => "al_catalog_auto_" + (currentUser?.id || "");
  const auto = () => localStorage.getItem(settingKey()) === "1";
  const genres = value => String(value || "").split(/[,;\n]/).map(s => s.trim()).filter(Boolean).slice(0, 20);
  const coverUrl = c => "/api/catalog/cover?" + new URLSearchParams({ source: c.source, ref: c.coverRef });
  function settings() {
    $("#catalogAuto").checked = auto();
    const select = $("#catalogBook"), previous = select.value;
    const available = books.filter(canEditBookLocal);
    select.innerHTML = available.length ? available.map(b => '<option value="' + escapeHtml(b.id) + '">' +
      escapeHtml(b.title) + '</option>').join("") : '<option value="">Нет книг</option>';
    if (available.some(b => b.id === previous)) select.value = previous;
    $("#catalogRecognize").disabled = !available.length;
  }
  function uploadSetting() { $("#uploadRecognize").checked = auto(); }
  function detail(book) {
    draftCatalog = null; pendingCover = null;
    const c = book?.catalog || {};
    $("#detailCatalogType").value = c.type || "unknown";
    $("#detailCatalogGenres").value = (c.genres || []).join(", ");
    const parts = [c.type && c.type !== "unknown" ? names[c.type] : "", ...(c.genres || [])].filter(Boolean);
    $("#detailCatalogText").textContent = parts.join(" · ");
    $("#detailCatalogInfo").classList.toggle("hidden", !parts.length);
    $("#btnDetailRecognize").classList.toggle("hidden", !canEditBookLocal(book));
  }
  function detailValue(book) {
    const c = draftCatalog || book?.catalog || {};
    const type = $("#detailCatalogType").value, gs = genres($("#detailCatalogGenres").value);
    const unchanged = type === (c.type || "unknown") && JSON.stringify(gs) === JSON.stringify(c.genres || []);
    return { type, genres: gs, source: unchanged ? (c.source || "manual") : "manual", sourceId: unchanged ? (c.sourceId || "") : "" };
  }
  function fill(c) {
    if (!c) return;
    const fields = [["#catalogTitleInput", c.title], ["#catalogAuthorInput", c.author],
      ["#catalogGenresInput", (c.genres || []).join(", ")], ["#catalogDescInput", c.description]];
    for (const [sel, value] of fields) if (value) $(sel).value = value;
    if (c.type && c.type !== "unknown") $("#catalogTypeInput").value = c.type;
    source = c.source || "manual"; sourceId = c.sourceId || "";
  }
  function renderOptions() {
    const root = $("#catalogCandidates");
    root.innerHTML = "";
    options.forEach((c, i) => {
      const card = document.createElement("button");
      card.type = "button"; card.className = "catalog-candidate";
      card.setAttribute("aria-pressed", String(i === selected));
      const cover = document.createElement("span");
      cover.className = "catalog-candidate-cover";
      cover.textContent = (c.title || "?").trim().charAt(0).toUpperCase();
      if (c.coverRef) {
        const img = document.createElement("img");
        img.alt = ""; img.loading = "lazy"; img.src = coverUrl(c);
        img.addEventListener("load", () => { c.coverLoaded = true; if (selected === i) updateCoverChoice(); });
        img.addEventListener("error", () => { img.remove(); c.coverLoaded = false; if (selected === i) updateCoverChoice(); });
        cover.append(img);
      }
      const info = document.createElement("span"); info.className = "catalog-candidate-info";
      const label = document.createElement("span"); label.className = "catalog-source";
      label.textContent = [sources[c.source] || c.source, c.year].filter(Boolean).join(" · ");
      const title = document.createElement("strong"); title.textContent = c.title || "Без названия";
      const author = document.createElement("span"); author.className = "catalog-candidate-author";
      author.textContent = c.author || "Автор не указан";
      const tags = document.createElement("span"); tags.className = "catalog-candidate-tags";
      tags.textContent = [c.type && c.type !== "unknown" ? names[c.type] : "", ...(c.genres || [])].filter(Boolean).join(" · ");
      const desc = document.createElement("span"); desc.className = "catalog-candidate-desc";
      desc.textContent = c.description || "";
      info.append(label, title, author, tags, desc); card.append(cover, info);
      card.addEventListener("click", () => {
        selected = i; fill(c);
        $("#catalogReviewJump").classList.remove("hidden");
        root.querySelectorAll("button").forEach((el, n) => el.setAttribute("aria-pressed", String(n === i)));
        $("#catalogUseCover").checked = false; updateCoverChoice();
      });
      root.append(card);
    });
  }
  function updateCoverChoice() {
    const available = selected >= 0 && !!options[selected]?.coverLoaded;
    $("#catalogCoverChoice").classList.toggle("hidden", !available);
    if (!available) $("#catalogUseCover").checked = false;
  }
  async function open(bookId, fromEditor = false) {
    const book = findBookById(bookId);
    if (!book || !canEditBookLocal(book)) return;
    const title = fromEditor ? $("#detailTitle").value.trim() : book.title;
    const author = fromEditor ? $("#detailAuthor").value.trim() : book.author;
    if (!title) { showToast("Укажите название книги", "error"); return; }
    id = bookId; editing = fromEditor; options = []; selected = -1;
    const catalog = fromEditor ? detailValue(book) : book.catalog || {};
    source = catalog.source || "manual"; sourceId = catalog.sourceId || "";
    $("#catalogBookName").textContent = title;
    $("#catalogTitleInput").value = title || "";
    $("#catalogAuthorInput").value = author === "Неизвестный автор" ? "" : author || "";
    $("#catalogTypeInput").value = catalog.type || "unknown";
    $("#catalogGenresInput").value = (catalog.genres || []).join(", ");
    $("#catalogDescInput").value = fromEditor ? $("#detailDesc").value : book.description || "";
    $("#catalogCandidates").replaceChildren();
    $("#catalogReviewJump").classList.add("hidden");
    $("#catalogUseCover").checked = false; updateCoverChoice();
    $("#catalogStatus").textContent = "Проверяем файл и ищем совпадения в каталогах…";
    $("#catalogSave").textContent = fromEditor ? "Перенести в карточку" : "Сохранить карточку";
    $("#catalogSave").disabled = true;
    if (!dialog.open) dialog.showModal();
    $(".catalog-scroll").scrollTop = 0;
    const token = ++request;
    try {
      const result = await api("/api/books/" + encodeURIComponent(id) + "/recognize", {
        method: "POST", body: JSON.stringify({ title, author: author || "" })
      });
      if (typeof Achievements !== "undefined" && (result.candidates?.length || (result.local?.title && result.local?.author)))
        Achievements.check(true);
      if (token !== request || !dialog.open) return;
      const local = result.local;
      if (local && (local.genres?.length || local.type !== "unknown"))
        options.push({ ...local, source: "file", title: local.title || title, author: local.author || "" });
      options.push(...(result.candidates || [])); renderOptions();
      const failed = (result.unavailable || []).map(k => sources[k] || k);
      $("#catalogStatus").textContent = (options.length ? "Выберите подходящий вариант. Текущие поля сохранятся до выбора." : "Совпадений нет. Данные можно заполнить вручную.") +
        (failed.length ? " Недоступны · " + failed.join(", ") + "." : "");
    } catch (error) {
      if (token === request && dialog.open) $("#catalogStatus").textContent = error.message || "Не удалось выполнить поиск.";
    } finally {
      if (token === request && dialog.open) $("#catalogSave").disabled = false;
    }
  }
  function close() { request++; dialog.close(); }
  async function fetchCover(c) {
    const res = await fetch(coverUrl(c), { credentials: "same-origin" });
    if (!res.ok) throw new Error("Не удалось загрузить обложку");
    const blob = await res.blob();
    const ext = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" }[blob.type];
    if (!ext) throw new Error("Неподдерживаемый формат обложки");
    return new File([blob], "cover." + ext, { type: blob.type });
  }
  async function applyPendingCover(bookId) {
    if (!pendingCover || pendingCover.id !== bookId) return;
    const c = pendingCover.candidate;
    const file = await fetchCover(c);
    const form = new FormData(); form.append("cover", file);
    const res = await fetch("/api/books/" + encodeURIComponent(bookId) + "/cover", { method: "POST", body: form, credentials: "same-origin" });
    if (!res.ok) throw new Error("Не удалось сохранить обложку");
    pendingCover = null;
  }
  $("#catalogReviewJump").addEventListener("click", () => $(".catalog-review").scrollIntoView({ block: "start" }));
  $("#catalogClose").addEventListener("click", close);
  $("#catalogCancel").addEventListener("click", close);
  dialog.addEventListener("cancel", () => { request++; });
  for (const sel of ["#catalogTypeInput", "#catalogGenresInput"])
    $(sel).addEventListener("input", () => { source = "manual"; sourceId = ""; });
  $("#catalogSave").addEventListener("click", async () => {
    const title = $("#catalogTitleInput").value.trim();
    if (!title) { $("#catalogTitleInput").focus(); return; }
    const catalog = { type: $("#catalogTypeInput").value, genres: genres($("#catalogGenresInput").value), source, sourceId };
    const author = $("#catalogAuthorInput").value.trim(), description = $("#catalogDescInput").value.trim();
    const chosenCover = $("#catalogUseCover").checked && selected >= 0 ? options[selected] : null;
    if (editing) {
      $("#detailTitle").value = title; $("#detailAuthor").value = author; $("#detailDesc").value = description;
      $("#detailCatalogType").value = catalog.type; $("#detailCatalogGenres").value = catalog.genres.join(", ");
      draftCatalog = catalog;
      if (chosenCover) pendingCover = { id, candidate: chosenCover };
      close(); showToast("Данные перенесены в карточку", "ok"); return;
    }
    const btn = $("#catalogSave"); btn.disabled = true;
    try {
      const updated = await api("/api/books/" + encodeURIComponent(id), { method: "PATCH", body: JSON.stringify({ title, author, description, catalog }) });
      const book = findBookById(id); if (book) Object.assign(book, updated);
      let coverError = "";
      if (chosenCover) {
        pendingCover = { id, candidate: chosenCover };
        try { await applyPendingCover(id); } catch (error) { coverError = error.message || "Не удалось сохранить обложку"; pendingCover = null; }
      }
      await loadBooks();
      if (detailBookId === id) renderBookDetail(bookForCurrentUserView(findBookById(id)));
      close();
      if (coverError) showToast("Карточка сохранена. " + coverError, "error");
      else showToast("Карточка сохранена", "ok");
    } catch (error) { showToast(error.message || "Ошибка сохранения", "error"); }
    finally { btn.disabled = false; }
  });
  $("#catalogAuto").addEventListener("change", e => localStorage.setItem(settingKey(), e.target.checked ? "1" : "0"));
  $("#catalogRecognize").addEventListener("click", () => open($("#catalogBook").value));
  $("#btnDetailRecognize").addEventListener("click", () => open(detailBookId, true));
  return { settings, uploadSetting, detail, detailValue, open, applyPendingCover };
})();
