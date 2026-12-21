const { spawn } = require("node:child_process");

function openBrowser(url) {
  const commands = process.platform === "win32"
    ? [["rundll32.exe", ["url.dll,FileProtocolHandler", url]]]
    : process.platform === "darwin"
      ? [["open", [url]]]
      : [["xdg-open", [url]], ["gio", ["open", url]]];

  function attempt(index) {
    if (index >= commands.length) {
      console.warn("Не удалось открыть браузер. Откройте " + url);
      return;
    }
    const [command, args] = commands[index];
    try {
      const child = spawn(command, args, { detached: true, stdio: "ignore", windowsHide: true });
      child.once("error", () => attempt(index + 1));
      child.unref();
    } catch {
      attempt(index + 1);
    }
  }
  attempt(0);
}

module.exports = { openBrowser };
