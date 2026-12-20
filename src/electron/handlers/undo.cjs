const { restoreBackup } = require("./backup.cjs");
const { getChangeLog, markReverted } = require("./changeLog.cjs");
const { runPowerShell } = require("./_runner.cjs");
const { getSnapshotDir } = require("./optimization.cjs");

module.exports.registerUndoHandlers = (ipcMain) => {
  let reverting = false;
  ipcMain.handle("undo_change", async (_e, payload = {}) => {
    if (reverting) return { ok: false, error: "Aguarde o término da reversão." };
    reverting = true;
    try {
      return await undo(payload);
    } catch (err) {
      return { ok: false, error: err.message };
    } finally {
      reverting = false;
    }
  });

  async function undo(payload) {
    const id = payload?.id;
    const log = await getChangeLog();
    const entry = log.find((e) => e.id === id);
    if (!entry) return { ok: false, error: "Entrada de alteração não encontrada." };

    if (entry.reverted) return { ok: false, error: "Esta alteração já foi revertida." };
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

    try {
      await markReverted(id);
    } catch (err) {
      return { ok: true, reverted: true, warning: "Alteração revertida, mas o histórico não foi atualizado. " + err.message };
    }
    return { ok: true, reverted: true };
  }

  ipcMain.handle("change_log:get", async () => {
    try {
      return { ok: true, log: await getChangeLog() };
    } catch (err) {
      return { ok: false, log: [], error: err.message };
    }
  });
};
