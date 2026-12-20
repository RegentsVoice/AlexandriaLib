const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const root = path.resolve(__dirname, "..");
const mode = process.argv[2] || "all";
if (!["all", "node", "python"].includes(mode)) throw new Error("Unknown test suite");
function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, stdio: "inherit" });
  if (result.error) console.error(result.error.message);
  return result.status === 0;
}
let ok = true;
if (mode !== "python") {
  const files = fs.readdirSync(path.join(root, "tests")).filter(f => f.endsWith(".test.js"))
    .map(f => path.join("tests", f));
  if (!run(process.execPath, ["--test", ...files])) ok = false;
}
if (mode !== "node") {
  const local = path.join(root, "python", ".venv", ...(process.platform === "win32" ? ["Scripts", "python.exe"] : ["bin", "python"]));
  const python = process.env.PYTHON || (fs.existsSync(local) ? local : process.platform === "win32" ? "python" : "python3");
  if (!run(python, ["-m", "unittest", "discover", "-s", "tests", "-p", "test_*.py"])) ok = false;
}
process.exitCode = ok ? 0 : 1;
