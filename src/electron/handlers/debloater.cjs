const { execFile } = require("child_process");
const util = require("util");
const execPromise = util.promisify(execFile);
const { getPowerShellPath } = require("./_powershell.cjs");

module.exports = {
  registerDebloaterHandlers: (ipcMain, getScriptPath) => {
    let cachedDebloaterScan = null;
    let lastDebloaterScanTime = 0;
    let inFlightDebloaterScan = null;

    ipcMain.handle("debloater:scan", async (_event, payload = {}) => {
      const force = Boolean(payload?.force);
      const now = Date.now();

      if (!force && cachedDebloaterScan && now - lastDebloaterScanTime < 60_000) {
        return cachedDebloaterScan;
      }
      if (inFlightDebloaterScan) return inFlightDebloaterScan;

      inFlightDebloaterScan = (async () => {
        try {
          const scriptPath = getScriptPath("scan-debloater.ps1");
          const { stdout, stderr } = await execPromise(
            getPowerShellPath(),
            ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", scriptPath],
            { windowsHide: true, maxBuffer: 10 * 1024 * 1024, timeout: 30_000 }
          );

          if (stderr && !stdout) throw new Error(stderr);

          const items = JSON.parse(String(stdout || "[]").trim().replace(/^\uFEFF/, ""));
          if (!Array.isArray(items)) {
            throw new Error("O scan do Debloater retornou um formato inesperado.");
          }
          cachedDebloaterScan = items;
          lastDebloaterScanTime = Date.now();
          return items;
        } catch (error) {
          console.error("[Debloater Scan Error]", error);
          if (cachedDebloaterScan) return cachedDebloaterScan;
          throw error;
        } finally {
          inFlightDebloaterScan = null;
        }
      })();

      return inFlightDebloaterScan;
    });

    ipcMain.handle("debloater:remove", async (_event, appIds) => {
      cachedDebloaterScan = null;
      if (!Array.isArray(appIds) || appIds.length === 0) {
        return { ok: false, success: false, error: "Nenhum aplicativo selecionado para remoção." };
      }

      const cleanIds = appIds
        .map((id) => String(id || "").trim())
        .filter((id) => /^[A-Za-z0-9._-]+$/.test(id));
      if (cleanIds.length === 0) {
        return { ok: false, success: false, error: "Identificadores de aplicativo inválidos." };
      }

      const app = process.versions.electron ? require("electron").app : undefined;
      if (require("./entitlements.cjs").checkEntitlement("debloater.advanced_removal", app)?.allowed !== true) {
        return { ok: false, success: false, vipRequired: true, error: "A remoção avançada requer VIP." };
      }

      try {
        const scriptPath = getScriptPath("uninstall-debloater.ps1");
        if (!scriptPath) {
          return { ok: false, success: false, error: "Script uninstall-debloater.ps1 não encontrado." };
        }

        const { stdout, stderr } = await execPromise(
          getPowerShellPath(),
          ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", scriptPath],
          {
            windowsHide: true,
            maxBuffer: 10 * 1024 * 1024,
            timeout: 180_000,
            env: { ...process.env, RAUL_DEBLOATER_IDS: JSON.stringify(cleanIds) },
          }
        );

        if (stderr && !stdout) throw new Error(stderr);

        const result = JSON.parse(String(stdout || "{}").trim().replace(/^\uFEFF/, ""));
        const failed = Array.isArray(result.failed) ? result.failed : [];
        const removed = Array.isArray(result.appsRemoved) ? result.appsRemoved : [];
        const ok = Boolean(result.ok && failed.length === 0);
        const errors = failed.map((item) => item.error).filter(Boolean).join("; ");

        return {
          ok,
          success: ok,
          removed: result.removed || removed.length,
          appsRemoved: removed,
          failed,
          error: ok ? undefined : (errors || "Erro desconhecido na remoção"),
          message:
            result.ok && failed.length === 0
              ? `Remoção concluída: ${removed.length} aplicativo(s) removido(s) com sucesso.`
              : removed.length > 0
                ? `Removido(s) ${removed.length} app(s). Falha em ${failed.length}: ${errors}`
                : `Falha ao remover: ${errors || "nenhum pacote encontrado."}`,
        };
      } catch (error) {
        console.error("[Debloater Remove Error]", error);
        return { ok: false, success: false, error: error?.message || String(error) };
      }
    });
  },
};
