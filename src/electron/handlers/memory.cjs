const os = require("node:os");
const { getMemoryPressure } = require("./memoryPolicy.cjs");
const { execFile } = require("child_process");
const util = require("util");
const { getPowerShellPath } = require("./_powershell.cjs");


const execFileAsync = util.promisify(execFile);

function registerMemoryHandlers(ipcMain, getScriptPath) {
  ipcMain.handle("memory:usage", () => {
    const total = os.totalmem();
    const available = os.freemem();
    const metrics = require("electron").app?.getAppMetrics?.() || [];
    const panelBytes = metrics.reduce((sum, p) => sum + (p.memory.privateBytes || 0) * 1024, 0);
    return { total, available, panelBytes, pressure: getMemoryPressure(total, available) };
  });

  require("./memorySaver.cjs").registerSaver(ipcMain, getScriptPath);
  ipcMain.handle("memory:open-startup", async () => {
    await require("electron").shell.openExternal("ms-settings:startupapps");
    return { ok: true };
  });

  let cachedStandbyStatus = null;
  let lastStandbyQuery = 0;
  let cachedXmpStatus = null;
  let lastXmpQuery = 0;

  // Handler para Standby List
  ipcMain.handle("memory:standbylist", async (_event, action = "status") => {
    if (!["enable", "disable", "status", "run"].includes(action)) {
      return { ok: false, error: "Ação de memória inválida." };
    }

    const now = Date.now();
    if (action === "status" && cachedStandbyStatus && now - lastStandbyQuery < 30_000) {
      return cachedStandbyStatus;
    }

    try {
      const scriptFile = typeof getScriptPath === "function" ? getScriptPath("memory-standbylist.ps1") : "resources/scripts/memory-standbylist.ps1";
      const { stdout } = await execFileAsync(
        getPowerShellPath(),
        ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", scriptFile, "-Action", action],
        { windowsHide: true, maxBuffer: 1024 * 1024, timeout: 20000 }
      );
      const output = String(stdout || "").trim().split(/\r?\n/).filter(Boolean).pop();
      const res = output ? JSON.parse(output) : { ok: false, error: "O script de memória não retornou um resultado." };
      if (action === "status" && res?.ok) {
        cachedStandbyStatus = res;
        lastStandbyQuery = Date.now();
      } else {
        cachedStandbyStatus = null; // Invalidate on change
      }
      return res;
    } catch (error) {
      const output = String(error?.stdout || "").trim().split(/\r?\n/).filter(Boolean).pop();
      if (output) {
        try {
          return JSON.parse(output);
        } catch (_) {}
      }
      return { ok: false, error: error?.message || String(error) };
    }
  });

  // Handler para XMP/DCOP Detector preciso (cache 5 minutos)
  ipcMain.handle("memory:xmp-status", async (_event, options = {}) => {
    const force = Boolean(options?.force);
    const now = Date.now();
    if (!force && cachedXmpStatus && now - lastXmpQuery < 300_000) {
      return cachedXmpStatus;
    }

    try {
      const script = `
        [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
        $mem = Get-CimInstance Win32_PhysicalMemory | Select-Object -First 1
        if ($null -eq $mem) { throw "Nenhuma memória RAM detectada." }
        
        $currentSpeed = [int]$mem.ConfiguredClockSpeed
        $nominalSpeed = [int]$mem.Speed
        
        # Lógica de detecção precisa de perfil XMP/EXPO:
        # 1. Se a velocidade configurada for superior ao Speed base informado.
        # 2. Em DDR4, perfis >= 2933 MHz configurados indicam XMP/DOCP ativo (JEDEC base costuma ser 2133/2400).
        # 3. Em DDR5, perfis >= 5200 MHz indicam XMP/EXPO ativo (JEDEC base costuma ser 4800).
        # 4. Se a velocidade configurada for inferior à nominal (ex: pente 3200 rodando a 2133), está desativado.
        $xmpActive = $false
        if ($currentSpeed -gt $nominalSpeed) {
          $xmpActive = $true
        } elseif ($currentSpeed -ge 2933 -and $currentSpeed -eq $nominalSpeed) {
          $xmpActive = $true
        } elseif ($currentSpeed -ge 5200) {
          $xmpActive = $true
        }
        
        @{
          ok = $true;
          currentSpeed = $currentSpeed;
          nominalSpeed = $nominalSpeed;
          xmpActive = $xmpActive;
          manufacturer = $mem.Manufacturer;
          partNumber = $mem.PartNumber
        } | ConvertTo-Json -Compress
      `;
      
      const { stdout } = await execFileAsync(
        getPowerShellPath(),
        ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
        { windowsHide: true, maxBuffer: 1024 * 1024, timeout: 8000 }
      );
      
      const output = String(stdout || "").trim().split(/\r?\n/).filter(Boolean).pop();
      const res = output ? JSON.parse(output) : { ok: false, error: "Erro ao ler dados da RAM." };
      if (res?.ok) {
        cachedXmpStatus = res;
        lastXmpQuery = Date.now();
      }
      return res;
    } catch (error) {
      return { ok: false, error: error?.message || "Erro ao detectar XMP." };
    }
  });
}

module.exports = { registerMemoryHandlers };
