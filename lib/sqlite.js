// Node 22 marks node:sqlite experimental. Silence only its known startup
// notice, leaving other Node warnings and explicit warning tracing intact.
const emitWarning = process.emitWarning;
const traceWarnings = process.execArgv.some(arg => arg.startsWith("--trace-warnings")) ||
  /(?:^|\s)--trace-warnings(?:\s|$)/.test(process.env.NODE_OPTIONS || "");
let sqlite;
try {
  if (!traceWarnings) {
    process.emitWarning = function (warning, type, ...args) {
      if (type === "ExperimentalWarning" &&
          warning === "SQLite is an experimental feature and might change at any time") return;
      return emitWarning.call(this, warning, type, ...args);
    };
  }
  sqlite = require("node:sqlite");
} finally {
  process.emitWarning = emitWarning;
}
module.exports = sqlite;
