// Individual setup stages for the installers. The marker is written only
// after all Python dependencies and models have been installed successfully.
const {
  needsSetup, ensureVenv, installPythonDeps, predownloadModels, writeSetupMarker,
} = require("../lib/setup");

const steps = {
  venv: ensureVenv,
  packages: installPythonDeps,
  models() {
    predownloadModels();
    writeSetupMarker();
  },
};

const step = process.argv[2];
if (!Object.hasOwn(steps, step)) {
  console.error("Usage: node scripts/setup-step.js <venv|packages|models>");
  process.exitCode = 2;
} else if (!needsSetup()) {
  console.log("Setup cached");
} else {
  try {
    steps[step]();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
