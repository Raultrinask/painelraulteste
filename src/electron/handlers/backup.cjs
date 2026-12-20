const fs = require("fs");
const path = require("path");
const os = require("os");

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,80}$/;

function getBackupDir(appInstance) {
  if (appInstance && typeof appInstance.getPath === "function") {
    try {
      return path.join(appInstance.getPath("userData"), "backups", "snapshots");
    } catch (_) {}
  }
  try {
    const { app } = require("electron");
    if (app && typeof app.getPath === "function") {
      return path.join(app.getPath("userData"), "backups", "snapshots");
    }
  } catch (_) {}
  return path.join(process.env.APPDATA || path.join(os.homedir(), ".config"), "painel-otimizador-windows", "backups", "snapshots");
}

function assertSafeBackupFile(file, rootDir) {
  if (typeof file !== "string" || !file.trim()) {
    throw new Error("Caminho de backup inválido.");
  }
  const resolvedRoot = path.resolve(rootDir);
  const resolvedFile = path.resolve(file);
  const normRoot = (process.platform === "win32" ? resolvedRoot.toLowerCase() : resolvedRoot) + path.sep;
  const normFile = process.platform === "win32" ? resolvedFile.toLowerCase() : resolvedFile;
  if (!normFile.startsWith(normRoot)) {
    throw new Error("Acesso negado: arquivo fora do diretório oficial de snapshots.");
  }
  return resolvedFile;
}

module.exports.createBackup = async (tweakId, payload = {}, appInstance = null, customRoot = null) => {
  const safeId = String(tweakId || "snapshot").trim();
  if (!SAFE_ID_REGEX.test(safeId)) {
    throw new Error("Identificador de backup inválido.");
  }
  const dir = customRoot || getBackupDir(appInstance);
  await fs.promises.mkdir(dir, { recursive: true });
  const ts = new Date().toISOString().replace(/[:.]/g, "-");
  const file = path.join(dir, `${safeId}-${ts}.json`);
  await fs.promises.writeFile(file, JSON.stringify(payload, null, 2), "utf8");
  return file;
};

module.exports.restoreBackup = async (file, appInstance = null, customRoot = null) => {
  const dir = customRoot || getBackupDir(appInstance);
  const safeFile = assertSafeBackupFile(file, dir);
  const data = JSON.parse(await fs.promises.readFile(safeFile, "utf8"));
  return data;
};

module.exports.getBackupDir = getBackupDir;
module.exports.BACKUP_DIR = getBackupDir();
