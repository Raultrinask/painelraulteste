const fs = require("fs");
const path = require("path");
const os = require("os");

function getLogFile() {
  try {
    const { app } = require("electron");
    if (app && typeof app.getPath === "function") {
      return path.join(app.getPath("userData"), "change-log.json");
    }
  } catch (_) {}
  return path.join(os.homedir(), "RaulNoLimits", "change-log.json");
}

async function readLog(file) {
  try {
    const entries = JSON.parse(await fs.promises.readFile(file, "utf8"));
    if (!Array.isArray(entries)) throw Error("Formato do histórico inválido.");
    return entries;
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }
}

module.exports.getChangeLog = () => readLog(getLogFile());

// O processo principal serializa a leitura, a alteração e a troca do arquivo.
let pending = Promise.resolve();
function updateLog(change) {
  const task = pending.then(async () => {
    const file = getLogFile();
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    const log = await readLog(file);
    change(log);
    const temp = file + "." + process.pid + ".tmp";
    try {
      await fs.promises.writeFile(temp, JSON.stringify(log.slice(0, 50), null, 2), "utf8");
      await fs.promises.rename(temp, file);
    } finally {
      await fs.promises.unlink(temp).catch(() => {});
    }
  });
  pending = task.catch(() => {});
  return task;
}

module.exports.recordChange = (entry) => updateLog(log => log.unshift(entry));

module.exports.markReverted = (id) => updateLog(log => {
  const entry = log.find(item => item.id === id);
  if (!entry) throw Error("Registro não encontrado no histórico atual.");
  entry.reverted = true;
  entry.revertedAt = new Date().toISOString();
});
