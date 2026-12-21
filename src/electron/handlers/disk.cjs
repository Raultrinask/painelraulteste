const { execFile } = require("child_process");
const util = require("util");
const { runPowerShell } = require("./_runner.cjs");
const { runPersistentPs } = require("./_psWorker.cjs");

const execFilePromise = util.promisify(execFile);

function parseDiskList(raw) {
  const parsed = JSON.parse(raw);
  const list = Array.isArray(parsed) ? parsed : [parsed];
  return list.map(item => ({
    ...item,
    defaultRoute: String(item.DeviceID || "").toUpperCase().startsWith("C:"),
  }));
}

function registerDiskHandlers(ipcMain) {
  let cachedDiskList = null;
  let lastDiskQuery = 0;
  let inFlightDiskList = null;


  ipcMain.handle("disk:list", async (_event, options = {}) => {
    const force = Boolean(options?.force);
    const now = Date.now();
    if (!force && cachedDiskList && now - lastDiskQuery < 45_000) {
      return cachedDiskList;
    }
    if (!force && inFlightDiskList) {
      return inFlightDiskList;
    }

    inFlightDiskList = (async () => {
      try {
        const psCommand =
          "$disks = @(Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' -ErrorAction Stop | " +
          "Select-Object DeviceID, VolumeName, " +
          "@{Name='SizeGB';Expression={[math]::Round($_.Size / 1GB, 1)}}, " +
          "@{Name='FreeGB';Expression={[math]::Round($_.FreeSpace / 1GB, 1)}}); " +
          "ConvertTo-Json -InputObject $disks -Compress";

        let result = null;
        try {
          result = await runPersistentPs(psCommand, 10_000);
        } catch (_) {
          result = await runPowerShell("-Command", [psCommand], { timeoutMs: 10_000 }).promise;
        }
        if (result && result.ok && result.stdout) {
          const raw = String(result.stdout).trim();
          if (raw) {
            cachedDiskList = parseDiskList(raw);
            lastDiskQuery = Date.now();
            return cachedDiskList;
          }
        }
      } catch (err) {
        console.warn("[disk:list] Falha ao consultar discos:", err?.message || err);
      }
      return cachedDiskList || [];
    })();

    try {
      return await inFlightDiskList;
    } finally {
      inFlightDiskList = null;
    }
  });

  ipcMain.handle("disk:defrag", async (_event, args = {}) => {
    const drive = String(args?.drive || "C:").trim().toUpperCase().replace(/\\+$/, "");
    if (!/^[A-Z]:$/.test(drive)) {
      return { ok: false, error: "Unidade inválida. Informe uma letra de unidade, como C:." };
    }

    try {
      const { stdout, stderr } = await execFilePromise("defrag.exe", [drive, "/O"], {
        windowsHide: true,
        timeout: 10 * 60 * 1000,
        maxBuffer: 5 * 1024 * 1024,
      });
      cachedDiskList = null;
      return {
        ok: true,
        message: `Otimização e TRIM/desfragmentação do disco ${drive} concluídos com sucesso!`,
        output: [stdout, stderr].filter(Boolean).join("\n").trim(),
      };
    } catch (error) {
      return {
        ok: false,
        error: error?.message || "Falha ao executar otimização do disco.",
        output: [error?.stdout, error?.stderr].filter(Boolean).join("\n").trim(),
      };
    }
  });

  const reserve = require("./reservedStorage.cjs");
  ipcMain.handle("disk:reservedStorageStatus", () => reserve.status());
  ipcMain.handle("disk:setReservedStorage", (_event, args) => reserve.change(args?.enable));
}

module.exports = { registerDiskHandlers, parseDiskList };
