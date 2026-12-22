const { execFile } = require("child_process");
const util = require("util");
const execPromise = util.promisify(execFile);
const { getPowerShellPath } = require("./_powershell.cjs");

module.exports = {
  registerSoftwareHandlers: (ipcMain, getScriptPath) => {
    let cachedSoftwareScan = null;
    let lastSoftwareScanTime = 0;
    let inFlightSoftwareScan = null;

    // SCAN: Verifica atualizações de software via Winget (Cache 120s)
    ipcMain.handle("software:scan", async (_event, payload) => {
      const force = Boolean(payload?.force);
      const now = Date.now();

      if (!force && cachedSoftwareScan && now - lastSoftwareScanTime < 120_000) {
        return cachedSoftwareScan;
      }

      if (inFlightSoftwareScan) {
        return inFlightSoftwareScan;
      }

      inFlightSoftwareScan = (async () => {
        try {
          const scriptPath = getScriptPath("scan-software.ps1");

          const { stdout, stderr } = await execPromise(
            getPowerShellPath(),
            ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", scriptPath],
            { windowsHide: true, timeout: 60000, maxBuffer: 20 * 1024 * 1024 }
          );

          const raw = String(stdout || "").trim();
          if (!raw) {
            return {
              ok: false,
              error: String(stderr || "O Winget nao retornou dados."),
              items: [],
            };
          }

          const result = JSON.parse(raw.replace(/^\uFEFF/, ""));
          if (!result || !Array.isArray(result.items)) {
            throw new Error("O scan do Winget retornou um formato inesperado.");
          }
          cachedSoftwareScan = result;
          lastSoftwareScanTime = Date.now();
          return result;
        } catch (error) {
          console.error("[Software Scan Error]", error);
          if (cachedSoftwareScan) return cachedSoftwareScan;
          throw error;
        } finally {
          inFlightSoftwareScan = null;
        }
      })();

      return inFlightSoftwareScan;
    });

    // UPDATE: Instala a atualização do software selecionado
    ipcMain.handle("software:update", async (_event, appId) => {
      cachedSoftwareScan = null; // Invalida o cache
      const id = String(appId || "").trim();
      if (!id || !/^\w[\w.\-]*$/.test(id)) {
        return { success: false, error: "Identificador de aplicativo invalido." };
      }

      try {
        const { stdout } = await execPromise(
          getPowerShellPath(),
          ["-NoLogo", "-NoProfile", "-NonInteractive", "-File", getScriptPath("scan-software.ps1"), "-UpgradeId", id],
          { windowsHide: true, timeout: 15 * 60 * 1000, maxBuffer: 20 * 1024 * 1024 }
        );
        return { success: true, output: stdout };
      } catch (error) {
        const errMsg = String(error?.stderr || error?.message || error);
        let userMessage = "Falha ao atualizar o software. Verifique se ele está fechado ou tente atualizar manualmente.";

        if (errMsg.includes("0x8a150026")) userMessage = "O software já está na versão mais recente ou requer reinício.";
        if (errMsg.includes("no package found")) userMessage = "O pacote não foi encontrado no Winget.";
        if (errMsg.includes("requires interactive")) userMessage = "Este software requer interação do usuário para instalar.";

        return {
          success: false,
          error: userMessage,
          technicalError: errMsg,
          output: String(error?.stdout || ""),
          code: error?.code ?? -1,
        };
      }
    });
  }
};
