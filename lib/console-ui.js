// Append-only output keeps terminal messages readable even when Node or Python
// writes to stderr during startup.
function createConsoleUI(output = process.stdout, env = process.env) {
  const color = !!output.isTTY && env.TERM !== "dumb" && !Object.hasOwn(env, "NO_COLOR");
  const paint = (code, text) => color ? `\x1b[${code}m${text}\x1b[0m` : text;
  const line = (text = "") => output.write(text + "\n");
  const marks = { info: "·", ok: "+", warn: "!", error: "×" };
  const codes = { info: "36", ok: "32", warn: "33", error: "31" };
  const message = (kind, text) => line(`  ${paint(codes[kind], marks[kind])}  ${text}`);

  function start(label) {
    const started = Date.now();
    let finished = false;
    message("info", label + "…");
    const finish = (kind, detail) => {
      if (finished) return;
      finished = true;
      const seconds = ((Date.now() - started) / 1000).toFixed(1);
      message(kind, `${label}  ·  ${seconds}s${detail ? "  ·  " + detail : ""}`);
    };
    return { ok: detail => finish("ok", detail), fail: detail => finish("error", detail) };
  }
  return {
    header(subtitle) {
      const version = require("../package.json").version;
      line();
      line(paint("1;36", "  ALEXANDRIA / LIB") + paint("90", "  v" + version));
      line(paint("90", "  " + subtitle));
      line();
    },
    info: text => message("info", text),
    ok: text => message("ok", text),
    warn: text => message("warn", text),
    error: text => message("error", text),
    line, start,
  };
}

const consoleUI = createConsoleUI();
module.exports = { createConsoleUI, consoleUI };
