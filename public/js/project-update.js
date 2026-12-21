(() => {
  const check = document.getElementById("checkProjectUpdate");
  const apply = document.getElementById("applyProjectUpdate");
  const status = document.getElementById("projectUpdateStatus");
  if (!check || !apply || !status) return;
  let available = false;
  let updating = false;
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

  check.addEventListener("click", async () => {
    check.disabled = apply.disabled = true;
    available = false;
    status.textContent = "Проверка версии…";
    try {
      const result = await api("/api/admin/update");
      available = result.available && !result.blocked;
      status.textContent = result.blocked || (result.available
        ? "Доступна версия " + result.remote + " (установлена " + result.local + ")."
        : "Установлена актуальная версия " + result.local + ".");
    } catch (error) {
      status.textContent = error.message || "Не удалось проверить обновления.";
    } finally {
      check.disabled = false;
      apply.disabled = !available;
    }
  });

  apply.addEventListener("click", async () => {
    if (!available || updating || !window.confirm("Обновить проект и перезапустить сервер?")) return;
    updating = true;
    check.disabled = apply.disabled = true;
    status.textContent = "Запуск обновления…";
    try {
      await api("/api/admin/update", { method: "POST" });
      status.textContent = "Сервер перезапускается. Ожидаем завершения обновления…";
      for (let i = 0; i < 1440; i++) {
        await sleep(5000);
        let result;
        try { result = await api("/api/admin/update/status"); } catch { continue; }
        if (result.status?.state === "done" || result.status?.state === "error") {
          status.textContent = result.status.message;
          available = false;
          return;
        }
      }
      status.textContent = "Обновление занимает больше времени. Проверьте data/update.log.";
    } catch (error) {
      status.textContent = error.message || "Не удалось запустить обновление.";
    } finally {
      updating = false;
      check.disabled = false;
      apply.disabled = !available;
    }
  });
})();
