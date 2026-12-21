const fs = require("node:fs");
const path = require("node:path");

function readVersion() {
  try {
    const version = fs.readFileSync(path.join(__dirname, "..", "version"), "utf8").trim();
    if (/^\d+\.\d+\.\d+$/.test(version)) return version;
  } catch (_) {}
  return require("../package.json").version;
}

module.exports = { readVersion };
