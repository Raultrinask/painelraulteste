const { execFile } = require("child_process");
const util = require("util");
const { runPersistentPs } = require("./_psWorker.cjs");

const execFilePromise = util.promisify(execFile);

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
        // DriveInfo em vez de WMI: a consulta não trava quando o serviço WMI do Windows está lento ou parado.
        const psCommand =
          "$disks = @(foreach ($d in [IO.DriveInfo]::GetDrives()) { if ($d.DriveType -ne 'Fixed') { continue }; " +
          "$label = ''; $size = 0; $free = 0; " +
          "try { if ($d.IsReady) { $label = $d.VolumeLabel; $size = $d.TotalSize; $free = $d.TotalFreeSpace } } catch {}; " +
          "[PSCustomObject]@{ DeviceID = $d.Name.TrimEnd('\\'); VolumeName = $label; " +
          "SizeGB = [math]::Round($size / 1GB, 1); FreeGB = [math]::Round($free / 1GB, 1) } }); " +
          "ConvertTo-Json -InputObject $disks -Compress";

        const result = await runPersistentPs(psCommand, 10_000);
        if (result && result.ok && result.stdout) {
          const raw = String(result.stdout).trim();
          if (raw) {
            const parsed = JSON.parse(raw);
            const list = Array.isArray(parsed) ? parsed : [parsed];
            cachedDiskList = list.map((item) => ({
              ...item,
              defaultRoute: String(item.DeviceID || "").toUpperCase().startsWith("C:"),
            }));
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

  require("./diskKinds.cjs").registerDiskKinds(ipcMain);

  const reserve = require("./reservedStorage.cjs");
  ipcMain.handle("disk:reservedStorageStatus", () => reserve.status());
  ipcMain.handle("disk:setReservedStorage", (_event, args) => reserve.change(args?.enable));
}

module.exports = { registerDiskHandlers };
