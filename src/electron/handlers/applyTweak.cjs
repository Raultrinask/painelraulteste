const { runPowerShell } = require("./_runner.cjs");
const { createBackup } = require("./backup.cjs");
const { TWEAKS, getSnapshotDir } = require("./optimization.cjs");
const { smart_scan, invalidateCache } = require("./smartScan.cjs");
const { recordChange } = require("./changeLog.cjs");

module.exports.registerApplyTweak = (ipcMain) => {
  ipcMain.handle("apply_tweak", async (_e, payload) => {
    const id = payload && payload.id;
    const tweak = TWEAKS.find((t) => t.id === id);
    if (!tweak) return { ok: false, error: "Tweak não encontrado." };

    try {
      const before = await smart_scan();
      const backupFile = await createBackup(id, { type: "tweak", tweakId: id, before });

      const result = await runPowerShell(
        "optimize.ps1",
        ["-Tweak", id, "-Action", "apply", "-SnapshotDir", getSnapshotDir()],
        { channel: "opt", timeoutMs: 60_000 }
      ).promise;

      if (!result.ok || result.code !== 0) {
        return {
          ok: false,
          backupFile,
          result,
          error: (result.stderr || result.stdout || `Falha ao aplicar ${tweak.title}.`).trim(),
        };
      }

      invalidateCache();
      const after = await smart_scan({ force: true });

      await recordChange({
        id: Date.now(),
        timestamp: new Date().toISOString(),
        tweakId: id,
        tweak: tweak.title,
        before,
        after,
        backupFile,
        safe: tweak.risk !== "alto",
      });

      return { ok: true, backupFile, result };
    } catch (e) {
      return { ok: false, error: String(e) };
    }
  });
};
