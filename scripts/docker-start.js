// Populate empty model volumes once. Subsequent starts use the local files.
const fs = require("node:fs");
const path = require("node:path");
const { PYTHON_DIR } = require("../lib/config");
const { predownloadModels } = require("../lib/setup");

const model = path.join(PYTHON_DIR, ".torch", "hub",
  "snakers4_silero-models_e382298387332f2bf461fe6eadfde99104611b0c",
  "src", "silero", "model", "v5_5_ru.pt");
if (!fs.existsSync(model)) {
  try {
    predownloadModels();
  } catch (error) {
    console.error("Не удалось загрузить модели TTS:", error.message);
    console.error("Проверьте доступ к интернету для первой загрузки моделей.");
    process.exit(1);
  }
}
require("../server");
