const ReadingStats = (() => {
  const overlay = $("#statsOverlay"), content = $("#statsContent");
  const yearSelect = $("#statsYear"), bookSelect = $("#statsBook");
  const tabs = [...overlay.querySelectorAll("[data-stats-tab]")];
  const body = overlay.querySelector(".stats-body");
  let tab = "overview", recapIndex = 0;
  let achievementData = null, achievementError = false, achievementRequest = 0;
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const num = n => new Intl.NumberFormat("ru-RU").format(Math.round(n || 0));
  const esc = escapeHtml;
  const dateKey = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const today = dateKey(new Date()), currentYear = today.slice(0, 4);
  const formatDate = d => new Date(d + "T12:00:00").toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
  const time = ms => {
    const m = Math.floor((ms || 0) / 60000);
    return m >= 60 ? num(Math.floor(m / 60)) + " ч " + (m % 60) + " мин" : m + " мин";
  };
  const weekdays = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
  let all = null, data = null, year = currentYear, book = "", chosenDay = "", request = 0, opener = null;
  const query = (y, b, offset = 0) => {
    const q = new URLSearchParams({ timezone: tz, offset: String(offset) });
    if (y) q.set("year", y);
    if (b) q.set("book", b);
    return api("/api/stats?" + q);
  };
  function close() {
    overlay.classList.add("hidden");
    request++;
    opener?.focus();
    StatsTracker.sample();
  }
  async function open(bookId = "", initialTab = "overview") {
    if (!currentUser) return;
    opener = document.activeElement;
    await StatsTracker.flush();
    year = currentYear; book = bookId || ""; chosenDay = "";
    all = null; data = null; achievementData = null; achievementError = false; recapIndex = 0;
    selectTab(initialTab);
    $("#statsTitle").textContent = "Статистика · " + currentUser.username;
    overlay.classList.remove("hidden");
    StatsTracker.sample();
    $("#statsClose").focus();
    await load(true);
  }
  function selectTab(next, focus = false) {
    const active = tabs.find(t => t.dataset.statsTab === next);
    if (!active) return;
    tab = next;
    for (const t of tabs) {
      const selected = t === active;
      t.setAttribute("aria-selected", String(selected));
      t.tabIndex = selected ? 0 : -1;
    }
    content.setAttribute("aria-labelledby", active.id);
    $("#statsExport").classList.toggle("hidden", tab !== "overview" && tab !== "recap");
    $("#statsExport").textContent = tab === "recap" ? "Сохранить карточку" : "Сохранить итоги";
    bookSelect.disabled = tab === "recap";
    if (next === "recap") {
      recapIndex = 0;
      if (book || !year) {
        book = ""; year = year || currentYear;
        if (all) { filters(); load(); }
      }
      if (!achievementData) loadAchievements();
    }
    body.scrollTop = 0;
    if (next === "achievements") loadAchievements();
    if (data) render();
    if (focus) active.focus();
  }
  async function loadAchievements() {
    const token = ++achievementRequest;
    achievementError = false;
    try {
      const result = await api("/api/achievements?timezone=" + encodeURIComponent(tz));
      if (token !== achievementRequest) return;
      achievementData = result;
    } catch {
      if (token !== achievementRequest) return;
      achievementError = true;
    }
    if ((tab === "achievements" || tab === "recap") && data) render();
  }
  function achievementCards() {
    if (achievementError) return '<p class="stats-muted">Не удалось загрузить достижения.</p><button type="button" class="btn-secondary" data-achievements-retry>Повторить</button>';
    if (!achievementData) return '<p class="stats-muted">Загрузка достижений…</p>';
    const medal = a => {
      const url = typeof Achievements !== "undefined" ? Achievements.iconUrl(a.id) : "";
      return '<span class="achievement-medal">' + (url ? '<img src="' + url + '" alt="" width="52" height="52">' : esc(a.icon)) + '</span>';
    };
    const card = a => {
      if (a.hidden && !a.earned) return '<article class="achievement-card is-secret">' + medal(a) + '<div><strong>' + esc(a.title) + '</strong><p>Описание откроется после получения.</p></div></article>';
      const date = a.earnedAt ? new Date(a.earnedAt).toLocaleDateString("ru-RU") : "";
      return '<article class="achievement-card ' + (a.earned ? "is-earned" : "") + '">' + medal(a) +
        '<div class="achievement-card-info"><strong>' + esc(a.title) + '</strong><p>' + esc(a.description) + '</p>' +
        (a.earned ? '<small>Получено · ' + date + '</small>' :
          '<div class="achievement-progress"><i style="width:' + Math.min(100, a.progress / a.target * 100) + '%"></i></div><small>' + num(a.progress) + ' / ' + num(a.target) + '</small>') +
        '</div></article>';
    };
    const group = (title, items) => {
      if (!items.length) return "";
      const earned = items.filter(a => a.earned).sort((a, b) => b.earnedAt - a.earnedAt);
      const locked = items.filter(a => !a.earned);
      return section(title + " · " + earned.length + " / " + items.length,
        '<div class="achievement-grid">' + [...earned, ...locked].map(card).join("") + '</div>');
    };
    return group("Общие достижения", achievementData.filter(a => !a.hidden)) +
      group("Скрытые достижения", achievementData.filter(a => a.hidden));
  }
  function filters() {
    const years = [...new Set([currentYear, ...(all?.years || [])])].sort().reverse();
    yearSelect.innerHTML = years.map(y => '<option value="' + y + '">' + y + '</option>').join("") + '<option value="">За всё время</option>';
    yearSelect.value = year;
    const list = [...(all?.books || [])];
    if (book && !list.some(b => b.id === book)) {
      const b = books.find(b => b.id === book);
      if (b) list.push(b);
    }
    bookSelect.innerHTML = '<option value="">Все книги</option>' + list.map(b =>
      '<option value="' + esc(b.id) + '">' + esc(b.title) + '</option>').join("");
    bookSelect.value = book;
    $("#statsExport").disabled = !!book;
  }
  async function load(refreshAll = false) {
    const token = ++request;
    content.innerHTML = '<p class="stats-muted">Загрузка статистики…</p>';
    try {
      if (refreshAll || !all) {
        const result = await query("", "");
        if (token !== request) return;
        all = result;
      }
      const result = !year && !book ? all : await query(year, book);
      if (token !== request) return;
      data = result; filters(); render();
    } catch (e) {
      if (token === request) content.innerHTML = '<p class="stats-muted">Не удалось загрузить статистику.</p><button type="button" class="btn-secondary" data-retry>Повторить</button>';
    }
  }
  function metric(label, value, sub = "") {
    return '<div class="stats-metric"><span>' + label + '</span><strong>' + value + '</strong><small>' + sub + '</small></div>';
  }
  function section(title, body, extra = "") {
    return '<section class="stats-section"><div class="stats-section-head"><h3>' + title + '</h3>' + extra + '</div>' + body + '</section>';
  }
  function periodSum(days, prefix) {
    return days.filter(d => d.day.startsWith(prefix)).reduce((a, d) => a + d.totalMs, 0);
  }
  function calendar() {
    const y = Number(year || currentYear), map = new Map(data.days.map(d => [d.day, d]));
    const first = new Date(Date.UTC(y, 0, 1));
    const pad = (first.getUTCDay() + 6) % 7;
    const cells = Array.from({ length: pad }, () => '<i></i>');
    for (let d = new Date(first); d.getUTCFullYear() === y; d.setUTCDate(d.getUTCDate() + 1)) {
      const key = d.toISOString().slice(0, 10), entry = map.get(key), minutes = (entry?.totalMs || 0) / 60000;
      const level = minutes >= 90 ? 4 : minutes >= 45 ? 3 : minutes >= 15 ? 2 : minutes > 0 ? 1 : 0;
      cells.push('<button type="button" class="stats-day level-' + level + '" data-day="' + key +
        '" title="' + formatDate(key) + ' · ' + time(entry?.totalMs) + '" aria-label="' + formatDate(key) + '"></button>');
    }
    return '<div class="stats-calendar-scroll"><div class="stats-calendar">' + cells.join("") +
      '</div></div><div class="stats-legend">Меньше <i class="level-0"></i><i class="level-1"></i><i class="level-2"></i><i class="level-3"></i><i class="level-4"></i> Больше</div><div id="statsDayDetail" class="stats-day-detail"></div>';
  }
  function monthChart() {
    const y = year || currentYear;
    const values = Array.from({ length: 12 }, (_, i) => periodSum(data.days, y + "-" + String(i + 1).padStart(2, "0")));
    const max = Math.max(1, ...values);
    return '<div class="stats-months">' + values.map((v, i) => {
      const label = new Date(2020, i, 1).toLocaleDateString("ru-RU", { month: "short" }).replace(".", "");
      return '<div title="' + label + ' · ' + time(v) + '"><div class="stats-bar-track"><i style="height:' + Math.max(v ? 3 : 0, v / max * 100) + '%"></i></div><small>' + label + '</small></div>';
    }).join("") + '</div>';
  }
  function habits() {
    const max = Math.max(1, ...data.heat.flat());
    return '<div class="stats-habits">' + data.heat.map((row, i) =>
      '<div class="stats-habit-row"><small>' + weekdays[i] + '</small>' + row.map((v, h) =>
        '<i style="--strength:' + (v ? Math.max(0.15, v / max) : 0) + '" title="' + weekdays[i] + ' ' + h + ':00 · ' + time(v) + '"></i>').join("") + '</div>').join("") +
      '<div class="stats-hours"><span>0</span><span>6</span><span>12</span><span>18</span><span>23</span></div></div>';
  }
  function goalsForm() {
    const g = data.goals;
    return '<form id="statsGoalsForm" class="stats-goal-form">' +
      [["dailyMinutes", "Минут в день", 1440], ["weeklyDays", "Дней в неделю", 7], ["yearlyBooks", "Книг в год", 10000], ["yearlyWords", "Слов в год", 1000000000]]
      .map(([k, label, max]) => '<label>' + label + '<input type="number" min="1" max="' + max + '" required name="' + k + '" value="' + g[k] + '"></label>').join("") +
      '<button class="btn-primary" type="submit">Сохранить цели</button></form>';
  }
  function progress(label, value, goal, unit) {
    return '<div class="stats-goal"><div><span>' + label + '</span><strong>' + num(value) + ' / ' + num(goal) + ' ' + unit + '</strong></div>' +
      '<div class="stats-progress"><i style="width:' + Math.min(100, value / goal * 100) + '%"></i></div></div>';
  }
  function sessions(list) {
    return list.map(s => '<div class="stats-list-row"><div><strong>' + esc(s.title) + '</strong><small>' +
      new Date(s.start).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) +
      ' · ' + (s.mode === "audio" ? "Озвучка" : "Чтение") + '</small></div><span>' + time(s.totalMs) + '</span></div>').join("");
  }
  function recapSlides() {
    if (!data || !year || book) return [];
    const t = data.totals;
    if (!t.totalMs && !t.completed && !t.words) return [];
    const slides = [{ label: "Ваш год", title: time(t.totalMs),
      detail: num(t.words) + " слов · " + num(t.completed) + " книг завершено",
      text: "Чтение и озвучка за " + year + " год" }];
    const first = data.books[0];
    if (first) slides.push({ label: "Книга года", title: first.title,
      cover: books.find(b => b.id === first.id && b.hasCover)?.id,
      detail: first.author || "", text: time(first.totalMs) + " — больше всего времени за книгой." });
    const authors = new Map();
    for (const b of data.books) {
      const author = (b.author || "").trim();
      if (author) authors.set(author, (authors.get(author) || 0) + b.totalMs);
    }
    const author = [...authors].sort((a, b) => b[1] - a[1])[0];
    if (author) slides.push({ label: "Автор года", title: author[0], detail: time(author[1]), text: "По времени чтения и озвучки." });
    const genres = new Map();
    for (const b of data.books) {
      const tags = books.find(item => item.id === b.id)?.catalog?.genres || [];
      for (const tag of new Set(tags)) {
        const name = String(tag).trim();
        if (name) genres.set(name, (genres.get(name) || 0) + b.totalMs);
      }
    }
    const genre = [...genres].sort((a, b) => b[1] - a[1])[0];
    if (genre) slides.push({ label: "Любимый жанр", title: genre[0], detail: time(genre[1]),
      text: "По времени чтения книг с этим жанром." });
    const best = [...data.days].sort((a, b) => b.totalMs - a.totalMs)[0];
    if (best?.totalMs) slides.push({ label: "Самый насыщенный день", title: formatDate(best.day),
      detail: time(best.totalMs), text: num(best.words) + " слов за день." });
    const hours = Array.from({ length: 24 }, (_, h) => data.heat.reduce((n, row) => n + row[h], 0));
    const hour = hours.indexOf(Math.max(...hours));
    if (hours[hour]) slides.push({ label: "Время чтения", title: String(hour).padStart(2, "0") + ":00",
      detail: "Самый активный час", text: "В этот час вы читали и слушали чаще всего." });
    let run = 0, longest = 0, prev = null;
    for (const d of data.days) {
      if (!d.totalMs) continue;
      const n = Date.parse(d.day + "T00:00:00Z") / 86400000;
      run = prev === n - 1 ? run + 1 : 1; longest = Math.max(longest, run); prev = n;
    }
    if (longest) slides.push({ label: "Серия чтения", title: num(longest) + " дн.",
      detail: "Самая длинная серия за год", text: "Дни с чтением или озвучкой подряд." });
    const earned = (achievementData || []).filter(a => a.earnedAt && dateKey(new Date(a.earnedAt)).startsWith(year + "-"))
      .sort((a, b) => b.earnedAt - a.earnedAt);
    if (earned.length) slides.push({ label: "Достижения", title: num(earned.length),
      medals: earned.slice(0, 3).map(a => a.id),
      detail: "Получено за год", text: earned.slice(0, 3).map(a => a.title).join(" · ") });
    const rhythm = hour < 6 ? "Ночной читатель" : hour < 12 ? "Утренний читатель" :
      hour < 18 ? "Дневной читатель" : "Вечерний читатель";
    slides.push({ label: "Читательский портрет", title: hours[hour] ? rhythm : year,
      detail: num(t.activeDays) + " активных дней",
      text: num(t.chapters) + " глав · " + num(t.words) + " слов" });
    return slides;
  }
  function recap() {
    const slides = recapSlides();
    if (!slides.length) return '<div class="recap-empty"><h3>Пока нет итогов за этот год</h3><p>Выберите другой год или начните читать книгу.</p></div>';
    recapIndex = Math.min(recapIndex, slides.length - 1);
    const s = slides[recapIndex];
    return '<div class="recap-view"><div class="recap-steps" aria-label="Карточка ' + (recapIndex + 1) + ' из ' + slides.length + '">' +
      slides.map((_, i) => '<i class="' + (i <= recapIndex ? "active" : "") + '"></i>').join("") + '</div>' +
      '<article class="recap-card"><div class="recap-art">' +
      (s.cover ? '<img class="recap-cover" alt="" src="/api/books/' + encodeURIComponent(s.cover) + '/cover">' : "") +
      (s.medals && typeof Achievements !== "undefined" ? s.medals.map(id =>
        '<img class="recap-medal" alt="" src="' + esc(Achievements.iconUrl(id)) + '">').join("") : "") +
      '</div><p class="stats-eyebrow">Год в книгах · ' + esc(year) + '</p><p class="recap-label">' + esc(s.label) +
      '</p><h3>' + esc(s.title) + '</h3><strong>' + esc(s.detail) + '</strong><p>' + esc(s.text) + '</p></article>' +
      '<div class="recap-nav"><button type="button" class="btn-secondary" data-recap="-1" ' + (recapIndex === 0 ? "disabled" : "") +
      '>Назад</button><span>' + (recapIndex + 1) + ' / ' + slides.length + '</span><button type="button" class="btn-secondary" data-recap="1" ' +
      (recapIndex === slides.length - 1 ? "disabled" : "") + '>Далее</button></div></div>';
  }
  function render() {
    const t = data.totals, g = data.goals;
    const wordsPerMinute = t.totalMs ? Math.round(t.words / (t.totalMs / 60000)) : 0;
    const weekStart = new Date(); weekStart.setDate(weekStart.getDate() - (weekStart.getDay() + 6) % 7);
    const weekKey = dateKey(weekStart);
    const weekDays = all.days.filter(d => d.day >= weekKey && d.day <= today && d.totalMs > 0).length;
    const todayMs = periodSum(all.days, today);
    const periods = '<div class="stats-metrics">' +
      metric("Сегодня", time(todayMs)) +
      metric("Неделя", time(all.days.filter(d => d.day >= weekKey && d.day <= today).reduce((n, d) => n + d.totalMs, 0))) +
      metric("Месяц", time(periodSum(all.days, today.slice(0, 7)))) +
      metric("Год", time(periodSum(all.days, currentYear))) + '</div>';
    const yearWords = all.days.filter(d => d.day.startsWith(currentYear)).reduce((n, d) => n + d.words, 0);
    const yearCompleted = all.yearCompleted?.[currentYear] || 0;
    const metrics = '<div class="stats-metrics">' +
      metric("Время чтения", time(t.readMs), "Текст") + metric("Озвучка", time(t.audioMs), "Воспроизведение") +
      metric("Слова", num(t.words), "Примерное количество") + metric("Главы", num(t.chapters), "Завершено") +
      metric("Книги", num(t.completed), "Завершено") + metric("Серия", num(all.streak) + " дн.", "Рекорд · " + num(all.bestStreak) + " дн.") + '</div>';
    const nowGoals = progress("Сегодня", Math.floor(todayMs / 60000), g.dailyMinutes, "мин") +
      progress("Эта неделя", weekDays, g.weeklyDays, "дн.") +
      progress("Книги в этом году", yearCompleted, g.yearlyBooks, "кн.") +
      progress("Слова в этом году", yearWords, g.yearlyWords, "сл.");
    const bookRows = data.books.map(b => '<button type="button" class="stats-book-row" data-book="' + esc(b.id) +
      '"><span><strong>' + esc(b.title) + '</strong><small>' + esc(b.author) + '</small></span><span>' + time(b.totalMs) + ' ›</span></button>').join("");
    const voices = data.voices.map(v => '<div class="stats-list-row"><strong>' + esc(v.voice) + '</strong><span>' +
      time(v.ms) + ' · ' + v.speed.toFixed(1) + '×</span></div>').join("");
    const empty = '<p class="stats-muted">Пока нет записей.</p>';
    if (tab === "overview") {
      const month = new Date().getMonth();
      const recapYear = String(month === 0 ? Number(currentYear) - 1 : Number(currentYear));
      const banner = (month === 0 || month === 11) && all.years.includes(recapYear)
        ? '<button type="button" class="recap-banner" data-open-recap="' + recapYear + '"><span><strong>Год в книгах</strong><small>Посмотреть итоги за ' + recapYear + ' год</small></span><span aria-hidden="true">→</span></button>' : "";
      content.innerHTML = banner + metrics + section("Текущее время аккаунта", periods) +
        '<p class="stats-muted">Время чтения учитывается при активности, слова и главы оцениваются по продвижению. Пересекающееся время устройств учитывается один раз.</p>';
    } else if (tab === "recap") {
      content.innerHTML = recap();
    } else if (tab === "goals") {
      content.innerHTML = section("Цели аккаунта", nowGoals + '<details><summary>Изменить цели</summary>' + goalsForm() + '</details>') +
        '<p class="stats-muted">Цели и их выполнение учитываются по всему аккаунту за текущие периоды.</p>';
    } else if (tab === "habits") {
      content.innerHTML = section("Когда вы читаете", habits() + '<p class="stats-muted">Чем насыщеннее цвет, тем больше времени чтения и озвучки. Средняя скорость · ' + num(wordsPerMinute) + ' сл./мин</p>');
    } else if (tab === "calendar") {
      content.innerHTML = section("Календарь чтения · " + (year || currentYear), calendar()) +
        section("По месяцам · " + (year || currentYear), monthChart());
      showDay(!year || year === currentYear ? today : (data.days[0]?.day || year + "-01-01"));
    } else if (tab === "books") {
      content.innerHTML = section("Книги", bookRows || empty) +
        section("Голоса", voices || '<p class="stats-muted">Пока нет записей озвучки.</p>');
    } else if (tab === "achievements") {
      content.innerHTML = achievementCards();
    } else if (tab === "history") {
      content.innerHTML = section("История", '<div id="statsSessions">' + (sessions(data.sessions) || '<p class="stats-muted">Пока нет сеансов.</p>') +
        '</div><button type="button" id="statsMore" class="btn-secondary ' + (data.sessionCount > data.sessions.length ? "" : "hidden") + '">Ещё</button>');
    }
  }
  function showDay(key) {
    chosenDay = key;
    const el = $("#statsDayDetail");
    if (!el) return;
    const d = data.days.find(x => x.day === key);
    el.textContent = formatDate(key) + " · " + time(d?.totalMs) + " · " + num(d?.words) + " слов";
    content.querySelectorAll("[data-day]").forEach(b => b.classList.toggle("selected", b.dataset.day === key));
  }
  function exportImage() {
    if (!data || book) return;
    if (tab === "recap") {
      const slide = recapSlides()[recapIndex];
      if (!slide) return;
      const canvas = document.createElement("canvas");
      canvas.width = 1200; canvas.height = 800;
      const ctx = canvas.getContext("2d");
      const style = getComputedStyle(overlay);
      const color = (key, fallback) => style.getPropertyValue(key).trim() || fallback;
      ctx.fillStyle = color("--ui-panel", "#eee6d8"); ctx.fillRect(0, 0, 1200, 800);
      ctx.fillStyle = color("--ui-soft", "#e2d6c3"); ctx.fillRect(40, 40, 1120, 720);
      ctx.fillStyle = color("--ui-ink", "#342b21");
      ctx.font = "bold 30px Segoe UI, sans-serif"; ctx.fillText("AlexandriaLib · Год в книгах · " + year, 85, 110);
      const wrap = (value, font, y, lineHeight, maxLines) => {
        ctx.font = font;
        const words = String(value).split(/\s+/); let line = "", count = 0;
        for (const word of words) {
          const next = line ? line + " " + word : word;
          if (line && ctx.measureText(next).width > 1020) {
            ctx.fillText(line, 85, y, 1020); y += lineHeight; count++;
            if (count >= maxLines) return;
            line = word;
          } else line = next;
        }
        if (line) ctx.fillText(line, 85, y, 1020);
      };
      wrap(slide.label, "30px Segoe UI, sans-serif", 210, 38, 1);
      wrap(slide.title, "bold 62px Segoe UI, sans-serif", 300, 70, 3);
      wrap(slide.detail, "bold 32px Segoe UI, sans-serif", 550, 40, 2);
      wrap(slide.text, "26px Segoe UI, sans-serif", 660, 32, 2);
      const link = document.createElement("a");
      link.download = "alexandria-year-" + year + "-" + (recapIndex + 1) + ".png";
      link.href = canvas.toDataURL("image/png"); link.click();
      return;
    }
    const c = document.createElement("canvas"); c.width = 1000; c.height = 650;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#242424"; ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = "#fff"; ctx.font = "bold 48px Segoe UI, sans-serif";
    ctx.fillText("AlexandriaLib · " + (year || "Все время"), 55, 85);
    ctx.font = "28px Segoe UI, sans-serif"; ctx.fillStyle = "#ccc";
    ctx.fillText(currentUser.username.slice(0, 32), 55, 133);
    const t = data.totals;
    [["Чтение", time(t.readMs)], ["Озвучка", time(t.audioMs)], ["Слова", num(t.words)],
      ["Главы", num(t.chapters)], ["Книги", num(t.completed)], ["Активные дни", num(t.activeDays)]]
      .forEach(([label, value], i) => {
        const x = 55 + (i % 3) * 315, y = 195 + Math.floor(i / 3) * 175;
        ctx.fillStyle = "#353535"; ctx.fillRect(x, y, 290, 145);
        ctx.fillStyle = "#ccc"; ctx.font = "22px Segoe UI, sans-serif"; ctx.fillText(label, x + 18, y + 38);
        ctx.fillStyle = "#fff"; ctx.font = "bold 30px Segoe UI, sans-serif"; ctx.fillText(value, x + 18, y + 92, 260);
      });
    ctx.fillStyle = "#ccc"; ctx.font = "22px Segoe UI, sans-serif"; ctx.fillText("Итоги чтения", 55, 600);
    const a = document.createElement("a"); a.download = "alexandria-stats-" + (year || "all") + ".png";
    a.href = c.toDataURL("image/png"); a.click();
  }
  $("#userBadge").addEventListener("click", () => open());
  $("#readerUserBadge").addEventListener("click", () => open());
  $("#btnDetailStats").addEventListener("click", () => open(detailBookId));
  $("#statsClose").addEventListener("click", close);
  tabs.forEach((t, i) => {
    t.addEventListener("click", () => selectTab(t.dataset.statsTab));
    t.addEventListener("keydown", e => {
      let n;
      if (e.key === "ArrowRight") n = (i + 1) % tabs.length;
      else if (e.key === "ArrowLeft") n = (i + tabs.length - 1) % tabs.length;
      else if (e.key === "Home") n = 0;
      else if (e.key === "End") n = tabs.length - 1;
      else return;
      e.preventDefault();
      selectTab(tabs[n].dataset.statsTab, true);
    });
  });
  overlay.addEventListener("click", e => { if (e.target === overlay) close(); });
  overlay.addEventListener("keydown", e => {
    if (e.key === "Escape") { e.preventDefault(); close(); }
    if (tab === "recap" && !["SELECT", "INPUT", "BUTTON"].includes(e.target.tagName) &&
        (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      e.preventDefault();
      recapIndex = Math.max(0, Math.min(recapSlides().length - 1, recapIndex + (e.key === "ArrowRight" ? 1 : -1)));
      render();
    }
    e.stopPropagation();
  });
  yearSelect.addEventListener("change", () => {
    year = yearSelect.value || (tab === "recap" ? currentYear : "");
    recapIndex = 0; yearSelect.value = year; load();
  });
  bookSelect.addEventListener("change", () => { book = bookSelect.value; load(); });
  $("#statsExport").addEventListener("click", exportImage);
  content.addEventListener("click", async e => {
    const recapNav = e.target.closest("[data-recap]");
    if (recapNav) {
      recapIndex = Math.max(0, Math.min(recapSlides().length - 1, recapIndex + Number(recapNav.dataset.recap)));
      render();
      content.querySelector('[data-recap="' + recapNav.dataset.recap + '"]:not(:disabled)')?.focus();
    }
    const openRecap = e.target.closest("[data-open-recap]");
    if (openRecap) {
      year = openRecap.dataset.openRecap; book = ""; filters(); selectTab("recap"); load();
    }
    const day = e.target.closest("[data-day]"), b = e.target.closest("[data-book]");
    if (day) showDay(day.dataset.day);
    if (b) { book = b.dataset.book; selectTab("overview"); load(); }
    if (e.target.closest("[data-retry]")) load(true);
    if (e.target.closest("[data-achievements-retry]")) loadAchievements();
    const more = e.target.closest("#statsMore");
    if (more) {
      more.disabled = true;
      try {
        const next = await query(year, book, data.sessions.length);
        $("#statsSessions").insertAdjacentHTML("beforeend", sessions(next.sessions));
        data.sessions.push(...next.sessions);
        more.classList.toggle("hidden", data.sessions.length >= next.sessionCount);
      } catch { showToast("Не удалось загрузить историю."); }
      finally { more.disabled = false; }
    }
  });
  content.addEventListener("submit", async e => {
    if (e.target.id !== "statsGoalsForm") return;
    e.preventDefault();
    const values = Object.fromEntries([...new FormData(e.target)].map(([k, v]) => [k, Number(v)]));
    try {
      const g = await api("/api/stats/goals", { method: "PUT", body: JSON.stringify(values) });
      data.goals = g; all.goals = g; render(); showToast("Цели сохранены.", "success");
    } catch (err) { showToast(err.message); }
  });
  return { open, close };
})();
