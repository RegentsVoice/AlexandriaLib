const { spawn, execFileSync } = require("child_process");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const {
  PYTHON_DIR,
  VENV_DIR,
  REQUIREMENTS,
  TTS_SCRIPT,
  SETUP_MARKER,
  isWindows,
  pythonBin,
} = require("./config");
const { log, pythonEnv, run, exists } = require("./utils");
const { consoleUI } = require("./console-ui");

function findSystemPython() {
  const candidates = [
    process.env.ALEXANDRIA_PYTHON,
    ...(isWindows ? ["python", "py", "python3"] : ["python3", "python"]),
  ].filter(Boolean);
  for (const cmd of candidates) {
    try {
      const executable = execFileSync(cmd, ["-c",
        "import sys; sys.exit(1) if sys.version_info < (3, 9) else print(sys.executable)"
      ], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
      if (executable) return executable;
    } catch (_) {}
  }
  throw new Error(
    "Не найден Python 3.9+. Установите Python и убедитесь, что он в PATH " +
      "(на Windows при установке отметьте «Add python.exe to PATH»)."
  );
}

function ensureVenv() {
  if (exists(pythonBin)) {
    log("Окружение Python найдено");
    return;
  }
  log("Создание окружения Python…");
  const sysPython = findSystemPython();
  log("Python  " + sysPython);
  execFileSync(sysPython, ["-m", "venv", VENV_DIR], {
    stdio: "inherit", env: pythonEnv(),
  });
  consoleUI.ok("Окружение Python готово");
}

function installPythonDeps() {
  const pipCmd = '"' + pythonBin + '" -m pip';
  try {
    log("Обновление pip…");
    run(pipCmd + " install -q --upgrade pip");
  } catch (_) {}
  log("Установка пакетов Python и PyTorch…");
  run(pipCmd + ' install -r "' + REQUIREMENTS + '"', { quiet: false });
  consoleUI.ok("Пакеты Python установлены");
}

function predownloadModels() {
  log("Подготовка моделей RUAccent и Silero…");
  const preloadCode = `
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import hf_compat
import torch
from ruaccent import RUAccent
from silero_model import load_silero
print("RUAccent...", flush=True)
a = RUAccent()
a.load(omograph_model_size="turbo3.1", use_dictionary=True, device="CPU")
print("RUAccent ok", flush=True)
print("Silero TTS...", flush=True)
load_silero()
print("Silero ok", flush=True)
`;
  const tmpFile = path.join(PYTHON_DIR, "_preload.py");
  fs.writeFileSync(tmpFile, preloadCode, "utf8");
  try {
    run('"' + pythonBin + '" "' + tmpFile + '"', { quiet: false });
    consoleUI.ok("Модели озвучки готовы");
  } finally {
    if (exists(tmpFile)) fs.unlinkSync(tmpFile);
  }
}

function needsSetup() {
  if (!exists(pythonBin)) return true;
  if (!exists(SETUP_MARKER)) return true;
  try {
    const marker = fs.readFileSync(SETUP_MARKER, "utf8").trim();
    const req = fs.readFileSync(REQUIREMENTS, "utf8");
    const hash = crypto.createHash("sha1").update(req).digest("hex").slice(0, 12);
    return marker !== hash;
  } catch {
    return true;
  }
}

function writeSetupMarker() {
  const req = fs.readFileSync(REQUIREMENTS, "utf8");
  const hash = crypto.createHash("sha1").update(req).digest("hex").slice(0, 12);
  fs.writeFileSync(SETUP_MARKER, hash, "utf8");
}

let pythonProcess = null;
let ttsReady = false;

function startPythonServer() {
  return new Promise((resolve, reject) => {
    if (!exists(pythonBin)) {
      const msg = "Python venv not found. Run: npm run setup";
      log(msg);
      reject(new Error(msg));
      return;
    }
    if (!exists(TTS_SCRIPT)) {
      const msg = "tts_server.py missing";
      log(msg);
      reject(new Error(msg));
      return;
    }

    const task = consoleUI.start("Загрузка локальной озвучки");

    let logBuf = "";
    pythonProcess = spawn(pythonBin, [TTS_SCRIPT], {
      cwd: PYTHON_DIR,
      env: pythonEnv({ HF_HUB_OFFLINE: "1", TRANSFORMERS_OFFLINE: "1", HF_DATASETS_OFFLINE: "1" }),
      stdio: ["ignore", "pipe", "pipe"],
    });

    let ready = false;
    const finish = () => {
      if (ready) return;
      ready = true;
      ttsReady = true;
      clearTimeout(startupTimeout);
      task.ok("готова");
      resolve();
    };

    const onData = (data) => {
      const text = data.toString();
      logBuf += text;
      if (logBuf.length > 12000) logBuf = logBuf.slice(-8000);
      for (const line of text.split(/\r?\n/)) {
        const s = line.trim();
        if (!s) continue;
        if (/RUAccent unavailable/i.test(s)) {
          consoleUI.warn("RUAccent недоступен, ударения расставляет Silero");
        } else if (/error|exception|traceback|modulenotfound|failed/i.test(s)) {
          consoleUI.error(s);
        }
      }
      if (logBuf.includes("Uvicorn running")) {
        finish();
      }
    };

    pythonProcess.stdout.on("data", onData);
    pythonProcess.stderr.on("data", onData);
    pythonProcess.on("error", (err) => {
      clearTimeout(startupTimeout);
      task.fail(err.message);
      consoleUI.error("Не удалось запустить TTS: " + err.message);
      reject(err);
    });
    pythonProcess.on("exit", (code) => {
      clearTimeout(startupTimeout);
      pythonProcess = null;
      ttsReady = false;
      if (!ready) {
        task.fail("код " + code);
        consoleUI.error("Процесс TTS завершился с кодом " + code);
        const tail = logBuf.trim().split(/\r?\n/).slice(-25).join("\n");
        if (tail) consoleUI.line("  Журнал TTS:\n" + tail);
        reject(new Error("TTS exited " + code));
      } else if (code !== 0 && code !== null) consoleUI.warn("Процесс TTS остановлен, код " + code);
    });
    const startupTimeout = setTimeout(() => {
      if (!ready) {
        consoleUI.warn("TTS всё ещё загружается. Библиотека уже доступна.");
        resolve();
      }
    }, 300000);
    startupTimeout.unref();
  });
}

function getTtsReady() {
  return ttsReady;
}

function getPythonProcess() {
  return pythonProcess;
}

module.exports = {
  findSystemPython,
  ensureVenv,
  installPythonDeps,
  predownloadModels,
  needsSetup,
  writeSetupMarker,
  startPythonServer,
  getTtsReady,
  getPythonProcess,
};
