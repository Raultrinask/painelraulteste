const { execFile } = require("child_process");
const util = require("util");
const execPromise = util.promisify(execFile);
const { getPowerShellPath } = require("./_powershell.cjs");

module.exports = {
  registerUninstallerHandlers: (ipcMain, getScriptPath) => {
    let cachedUninstallerScan = null;
    let lastUninstallerScanTime = 0;
    let inFlightUninstallerScan = null;

    ipcMain.handle("uninstaller:scan", async (_event, payload = {}) => {
      const force = Boolean(payload?.force);
      const now = Date.now();

      if (!force && cachedUninstallerScan && now - lastUninstallerScanTime < 60_000) {
        return cachedUninstallerScan;
      }
      if (inFlightUninstallerScan) return inFlightUninstallerScan;

      inFlightUninstallerScan = (async () => {
        try {
          const scriptPath = getScriptPath("scan-uninstaller.ps1");
          const { stdout, stderr } = await execPromise(
            getPowerShellPath(),
            ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", scriptPath],
            { windowsHide: true, maxBuffer: 20 * 1024 * 1024, timeout: 35_000 }
          );

          if (stderr && !stdout) throw new Error(stderr);

          const output = String(stdout || "[]")
            .replace(/^\uFEFF/, "")
            .replace(/[\u0000-\u001F\u007F]/g, " ")
            .trim();
          const items = JSON.parse(output);
          if (!Array.isArray(items)) {
            throw new Error("O scan do desinstalador retornou um formato inesperado.");
          }
          cachedUninstallerScan = items;
          lastUninstallerScanTime = Date.now();
          return items;
        } catch (error) {
          console.error("[Uninstaller Scan Error]", error);
          if (cachedUninstallerScan) return cachedUninstallerScan;
          throw error;
        } finally {
          inFlightUninstallerScan = null;
        }
      })();

      return inFlightUninstallerScan;
    });

    ipcMain.handle("uninstaller:uninstall", async (_event, appId) => {
      cachedUninstallerScan = null;
      const cleanId = String(appId || "").trim();
      if (!cleanId || cleanId.length > 260) {
        return { ok: false, success: false, error: "Identificador do programa inválido." };
      }

      try {
        const scriptPath = getScriptPath("uninstall-program.ps1");
        if (!scriptPath) {
          return { ok: false, success: false, error: "Script uninstall-program.ps1 não encontrado." };
        }

        const { stdout, stderr } = await execPromise(
          getPowerShellPath(),
          ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", scriptPath],
          {
            windowsHide: true,
            maxBuffer: 10 * 1024 * 1024,
            timeout: 180_000,
            env: { ...process.env, RAUL_UNINSTALL_ID: cleanId },
          }
        );

        if (stderr && !stdout) throw new Error(stderr);

        const parsed = JSON.parse(String(stdout || "{}").trim().replace(/^\uFEFF/, ""));
        return { ok: Boolean(parsed.success ?? parsed.ok), ...parsed };
      } catch (error) {
        console.error("[Uninstaller Uninstall Error]", error);
        return {
          ok: false,
          success: false,
          error: error?.killed ? "Desinstalador excedeu o tempo limite (3 min) — verifique se há janela interativa pendente." : (error?.message || String(error)),
        };
      }
    });
  },
};
