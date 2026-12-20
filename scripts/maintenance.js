const path = require("node:path");
const readline = require("node:readline");
const { Writable } = require("node:stream");
const { acquireInstanceLock } = require("../lib/instance-lock");
const { createSnapshot, restoreSnapshot } = require("../lib/backup");
const root = path.resolve(__dirname, "..");

async function passwordPrompt() {
  if (!process.stdin.isTTY || !process.stdout.isTTY)
    throw new Error("Для смены пароля нужен интерактивный терминал.");
  const silent = new Writable({ write(chunk, encoding, done) { done(); } });
  const rl = readline.createInterface({ input: process.stdin, output: silent, terminal: true });
  const ask = prompt => new Promise(resolve => {
    process.stdout.write(prompt);
    rl.question("", answer => { process.stdout.write("\n"); resolve(answer); });
  });
  try {
    const first = await ask("Новый пароль: ");
    const second = await ask("Повторите пароль: ");
    if (first !== second) throw new Error("Пароли не совпадают.");
    return first;
  } finally { rl.close(); }
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === "restore" && args.length === 2) {
    console.log("Восстановлено в " + await restoreSnapshot(args[0], args[1]));
    return;
  }
  if (command === "create" && args.length <= 1) {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const release = acquireInstanceLock(root);
    try {
      console.log("Копия создана в " + await createSnapshot(root, args[0] || path.join(root, "backups", stamp)));
    } finally { release(); }
    return;
  }
  if (command === "reset" && args.length === 1) {
    const release = acquireInstanceLock(root);
    let db;
    try {
      db = require("../db");
      const auth = require("../auth");
      const user = db.findUserByUsername(args[0]);
      if (!user) throw new Error("Пользователь не найден.");
      const result = auth.resetLocalPassword(user.id, await passwordPrompt());
      if (result.error) throw new Error(result.error);
      console.log("Пароль изменён. Все сессии пользователя завершены.");
    } finally { if (db) db.closeAll(); release(); }
    return;
  }
  throw new Error("Команды: create [папка] | restore <копия> <новая папка> | reset <имя>");
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
