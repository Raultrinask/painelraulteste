const { restoreBackup } = require("./backup.cjs");
const { getChangeLog } = require("./changeLog.cjs");
const { runPowerShell } = require("./_runner.cjs");
const { getSnapshotDir } = require("./optimization.cjs");
const fs = require("fs");
const path = require("path");
const os = require("os");

function getLogFilePath() {
  try {
    const { app } = require("electron");
    if (app && typeof app.getPath === "function") {
      return path.join(app.getPath("userData"), "change-log.json");
    }
  } catch (_) {}
  return path.join(os.homedir(), "RaulNoLimits", "change-log.json");
}

module.exports.registerUndoHandlers = (ipcMain) => {
  ipcMain.handle("undo_change", async (_e, payload = {}) => {
    const id = payload?.id;
    const log = await getChangeLog();
    const entry = log.find((e) => e.id === id);
    if (!entry) return { ok: false, error: "Entrada de alteração não encontrada." };

    let backupData = null;
    if (entry.backupFile) {
      try {
        backupData = await restoreBackup(entry.backupFile);
      } catch (e) {
        return { ok: false, error: `Falha ao ler snapshot de backup: ${e?.message || e}` };
      }
    }

    const tweakId = entry.tweakId || backupData?.tweakId;
    if (tweakId) {
      const res = await runPowerShell(
        "optimize.ps1",
        ["-Tweak", tweakId, "-Action", "revert", "-SnapshotDir", getSnapshotDir()],
        { channel: "opt", timeoutMs: 60_000 }
      ).promise;
      if (!res.ok || res.code !== 0) {
        return { ok: false, error: res.stderr || res.stdout || "Falha ao reverter ajuste no sistema." };
      }
    } else if (backupData?.type === "service" && backupData.serviceId && backupData.previousStartupType) {
      const res = await runPowerShell(
        "services.ps1",
        ["-ServiceId", backupData.serviceId, "-State", backupData.previousStartupType],
        { channel: "services", timeoutMs: 30_000 }
      ).promise;
      if (!res.ok || res.code !== 0) {
        return { ok: false, error: res.stderr || res.stdout || "Falha ao reverter serviço." };
      }
    } else {
      return { ok: false, error: "Este registro não possui snapshot reversível automatizado." };
    }

    entry.reverted = true;
    entry.revertedAt = new Date().toISOString();
    const logFile = getLogFilePath();
    await fs.promises.mkdir(path.dirname(logFile), { recursive: true });
    await fs.promises.writeFile(logFile, JSON.stringify(log, null, 2), "utf8");
    return { ok: true, reverted: true };
  });

  ipcMain.handle("change_log:get", async () => ({ ok: true, log: await getChangeLog() }));
};
