const { app, BrowserWindow, ipcMain, shell, session } = require("electron");
const path = require("path");
const fs = require("fs");
const os = require("os");
const net = require("net");
const { execFile } = require("child_process");
const util = require("util");
const execFilePromise = util.promisify(execFile);

// ========================================================
// CONTROLE DE INSTÂNCIA ÚNICA (SINGLE INSTANCE LOCK)
// ========================================================
if (process.platform === "win32") {
  const shellPath = require("./handlers/_powershell.cjs").getPowerShellPath();
  const root = path.resolve(path.dirname(shellPath), "../../..");
  process.env.SystemRoot = process.env.WINDIR = root;
  process.env.PSModulePath = path.join(path.dirname(shellPath), "Modules");
}

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  console.log("[Electron] Outra instância do Raul Otimização já está em execução. Encerrando duplicata.");
  app.quit();
  process.exit(0);
}

const uiLoader = require("./interfaceLoader.cjs");
uiLoader.registerScheme(require("electron").protocol);
const registerRendering = require("./handlers/panelRendering.cjs")(app);
app.commandLine.appendSwitch("high-dpi-support", "1");

const { runPowerShell, checkIsAdmin, getScriptPath } = require("./handlers/_runner.cjs");
const { getPowerShellPath } = require("./handlers/_powershell.cjs");

let mainWindow = null;
const isDev = !app.isPackaged && (process.env.ELECTRON_DEV === "1" || process.env.NODE_ENV === "development");

try {
  app.setAsDefaultProtocolClient("rauloptimizer");
} catch (_) {}

let authDesktopModule = null;

app.on("second-instance", (_event, commandLine) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
  if (Array.isArray(commandLine) && authDesktopModule && typeof authDesktopModule.handleDeepLink === "function") {
    const deepLink = commandLine.find((arg) => typeof arg === "string" && arg.startsWith("rauloptimizer://"));
    if (deepLink) {
      authDesktopModule.handleDeepLink(app, getWin, deepLink);
    }
  }
});

const APP_TITLE = "Raul Otimização — Performance System";

function isAllowedExternalUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol === "https:") return true;
    if (isDev && parsed.protocol === "http:" && (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")) {
      return true;
    }
    return false;
  } catch (_) {
    return false;
  }
}

// ========================================================
// JANELA PRINCIPAL ÚNICA (SINGLE BROWSERWINDOW ARCHITECTURE)
// ========================================================
function buildWindow() {
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 820,
    minWidth: 1080,
    minHeight: 700,
    frame: false,
    titleBarStyle: "hidden",
    autoHideMenuBar: true,
    backgroundColor: "#08070D",
    show: false,
    title: APP_TITLE,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: true,
      spellcheck: false,
      devTools: isDev,
    },
  });

  const initialWindow = mainWindow;
  const notifyEconomy = enabled => {
    if (!initialWindow.isDestroyed() && !initialWindow.webContents.isCrashed()) initialWindow.webContents.send("panel:economy", enabled);
  };
  mainWindow.on("minimize", () => notifyEconomy(true));
  mainWindow.on("restore", () => notifyEconomy(false));
  initialWindow.on("show", () => notifyEconomy(initialWindow.isMinimized()));
  // Alguns drivers não entregam o primeiro frame mesmo após o carregamento.
  const showTimer = setTimeout(() => {
    if (!initialWindow.isDestroyed() && !initialWindow.isVisible() && !initialWindow.isMinimized()) {
      initialWindow.show();
    }
  }, 12000);
  initialWindow.once("closed", () => clearTimeout(showTimer));
  mainWindow.once("ready-to-show", () => {
    clearTimeout(showTimer);
    if (mainWindow===initialWindow && !initialWindow.isDestroyed()) {
      initialWindow.show();
      initialWindow.focus();
    }
  });

  // Bloqueia abertura de popups e navegações arbitrárias fora do app
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalUrl(url)) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: "deny" };
  });

  const uiRoot = path.join(__dirname, "../../dist");
  mainWindow.webContents.on("will-navigate", (event, targetUrl) => {
    try {
      const parsed = new URL(String(targetUrl || ""));
      if (isDev) {
        if (parsed.origin !== "http://localhost:5173") event.preventDefault();
        return;
      }
      if (!uiLoader.allowedPage(parsed.href, uiRoot)) event.preventDefault();
    } catch (_) {
      event.preventDefault();
    }
  });

  initialWindow.on("closed", () => {
    if (mainWindow===initialWindow) mainWindow=null;
  });
  return initialWindow;
}

function createWindow() {
  const {file,report}=uiLoader.startupLog(app);
  const root = path.join(__dirname, "../../dist");
  const win=buildWindow();
  const startup = isDev ? win.loadURL("http://localhost:5173") :
    uiLoader.startInterface({win,root,report,replaceWindow:buildWindow});
  startup.catch(error=>{
    const failed=mainWindow;
    if (!failed || failed.isDestroyed()) return;
    const {dialog,clipboard}=require("electron");
    const {title,detail}=uiLoader.explainStartupFailure(error);
    report("falha",error.code||error.name,error.exitCode ?? error.errno ?? "");
    const info = "Raul Otimização "+app.getVersion()+" | Windows "+os.release()+" "+process.arch+
      "\n"+title+"\n"+detail;
    const selection=dialog.showMessageBoxSync({
      type:"error",title:"Raul Otimização",message:title,
      detail:detail+"\n\nRegistro de inicialização\n"+file,
      buttons:["Fechar","Copiar diagnóstico"],defaultId:0,cancelId:0,noLink:true,
    });
    if (selection===1) clipboard.writeText(info);
    if (!failed.isDestroyed()) failed.close();
  });
}

function getWin() {
  return mainWindow;
}

module.exports = { getWin };

// ========================================================
// SISTEMA DE REGISTRO DE CANAIS IPC (DETECÇÃO EXPLÍCITA DE DUPLICATAS)
// ========================================================
const registeredChannels = new Set();
const originalHandle = ipcMain.handle.bind(ipcMain);

ipcMain.handle = (channel, listener) => {
  if (registeredChannels.has(channel)) {
    const msg = `[IPC] Canal duplicado detectado: ${channel}`;
    if (isDev) {
      throw new Error(msg);
    }
    console.error(msg);
    return;
  }
  registeredChannels.add(channel);
  originalHandle(channel, (event, ...args) => {
    const sender = mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents : null;
    if (!uiLoader.trustedSender(event, sender, path.join(__dirname, "../../dist"), isDev)) {
      throw new Error("Origem IPC não autorizada.");
    }
    return listener(event, ...args);
  });
};

function safeHandle(channel, handler) {
  if (!registeredChannels.has(channel)) {
    ipcMain.handle(channel, handler);
  }
}
registerRendering(safeHandle);

// ========================================================
// HANDLERS NATIVOS DE JANELA, HARDWARE E SISTEMA
// ========================================================

safeHandle("window:minimize", () => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.minimize();
});

safeHandle("window:maximize", () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  }
});

safeHandle("window:close", () => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
});

safeHandle("app:openExternal", async (_event, url) => {
  if (isAllowedExternalUrl(url)) {
    await shell.openExternal(url.trim());
    return { ok: true };
  }
  return { ok: false, error: "URL inválida ou protocolo não permitido (apenas HTTPS)." };
});

safeHandle("system:ping", async () => {
  return new Promise((resolve) => {
    const start = Date.now();
    const socket = new net.Socket();
    let settled = false;

    socket.setTimeout(1500);

    const finish = (payload) => {
      if (!settled) {
        settled = true;
        try { socket.destroy(); } catch (_) {}
        resolve(payload);
      }
    };

    socket.once("connect", () => {
      const latencyMs = Math.max(1, Math.round(Date.now() - start));
      finish({ ok: true, latencyMs, offline: false });
    });

    socket.once("timeout", () => {
      finish({ ok: false, latencyMs: null, offline: true });
    });

    socket.once("error", () => {
      finish({ ok: false, latencyMs: null, offline: true });
    });

    try {
      socket.connect(53, "1.1.1.1");
    } catch (_) {
      finish({ ok: false, latencyMs: null, offline: true });
    }
  });
});

safeHandle("system:isAdmin", async () => {
  const isAdmin = await checkIsAdmin();
  return { ok: true, isAdmin };
});

// 2. Hardware Info Rápido e Dinâmico
let cachedHwInfo = null;
let inFlightHwInfo = null;
const getHardwareInfoHandler = async (_event, options = {}) => {
  const force = Boolean(options?.force);
  if (!force && cachedHwInfo) return cachedHwInfo;
  if (!force && inFlightHwInfo) return inFlightHwInfo;

  inFlightHwInfo = (async () => {
    const nodeCpu = os.cpus()[0]?.model?.trim() || "";
    const totalRamBytes = os.totalmem();
    const totalRamGB = Number((totalRamBytes / (1024 * 1024 * 1024)).toFixed(1));

    const script = `
      $ErrorActionPreference = "SilentlyContinue"
      [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
      $regCpu = (Get-ItemProperty "HKLM:\\HARDWARE\\DESCRIPTION\\System\\CentralProcessor\\0" -Name ProcessorNameString -ErrorAction SilentlyContinue).ProcessorNameString
      $gpus = @(Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue)
      $dedicatedGpu = $gpus | Where-Object { $_.Name -match "NVIDIA|GeForce|Radeon|AMD|Intel Arc" } | Select-Object -First 1
      $activeGpu = $gpus | Where-Object { $_.CurrentHorizontalResolution -gt 0 } | Select-Object -First 1
      $selectedGpu = if ($dedicatedGpu) { $dedicatedGpu } elseif ($activeGpu) { $activeGpu } elseif ($gpus.Count -gt 0) { $gpus[0] } else { $null }
      $gpuName = if ($selectedGpu) { [string]$selectedGpu.Name.Trim() } else { "" }

      $genericRegex = '(?i)^(To be filled by O\\.E\\.M\\.|System manufacturer|Default string|Base Board|Base Board Product Name|System Product Name|None|N/A|Unknown)$'
      $mb = Get-CimInstance Win32_BaseBoard -ErrorAction SilentlyContinue | Select-Object -First 1 Manufacturer, Product, Version
      $cs = Get-CimInstance Win32_ComputerSystem -ErrorAction SilentlyContinue | Select-Object -First 1 Manufacturer, Model, SystemFamily
      $reg = Get-ItemProperty 'HKLM:\\HARDWARE\\DESCRIPTION\\System\\BIOS' -ErrorAction SilentlyContinue

      $v = @($mb.Manufacturer, $reg.BaseBoardManufacturer, $cs.Manufacturer, $reg.SystemManufacturer) | Where-Object { $_ -and ($_ -notmatch $genericRegex) }
      $p = @($mb.Product, $reg.BaseBoardProduct, $cs.Model, $reg.SystemProductName, $cs.SystemFamily, $mb.Version) | Where-Object { $_ -and ($_ -notmatch $genericRegex) }
      $vClean = if ($v.Count -gt 0) { [string]$v[0].Trim() } else { "" }
      $pClean = if ($p.Count -gt 0) { [string]$p[0].Trim() } else { "" }
      $mbName = if ($vClean -and $pClean) {
        if ($pClean.ToLower().Contains($vClean.ToLower())) { $pClean } else { "$vClean $pClean" }
      } elseif ($pClean) { $pClean } elseif ($vClean) { $vClean } else { "" }

      [PSCustomObject]@{
        cpu = if ($regCpu) { $regCpu.Trim() } else { "" }
        gpu = $gpuName
        motherboard = $mbName.Trim()
      } | ConvertTo-Json -Compress
    `;

    let psData = {};
    try {
      const { stdout } = await execFilePromise(
        getPowerShellPath(),
        ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
        { windowsHide: true, maxBuffer: 1024 * 1024, timeout: 8000 }
      );
      if (stdout && stdout.trim()) {
        psData = JSON.parse(stdout.trim());
      }
    } catch (err) {
      console.warn("[Hardware Info] Consulta PowerShell falhou:", err?.message || err);
    }

    cachedHwInfo = {
      ok: true,
      cpu: psData.cpu || nodeCpu || "Processador não identificado",
      gpu: psData.gpu || "Placa de Vídeo não identificada",
      motherboard: psData.motherboard || "Placa-Mãe não identificada",
      totalRam: totalRamBytes,
      totalRamGB,
      cores: os.cpus().length,
    };

    return cachedHwInfo;
  })();

  try {
    return await inFlightHwInfo;
  } finally {
    inFlightHwInfo = null;
  }
};
safeHandle("get-hardware-info", getHardwareInfoHandler);
safeHandle("hardware:info", getHardwareInfoHandler);

// 4. Otimização SATA / SSD e Verificação de Hardware
let cachedHardwareStatus = null;
let lastHardwareStatusQuery = 0;
let inFlightHardwareStatus = null;

safeHandle("run-sata-optimization", async () => {
  cachedHardwareStatus = null;
  try {
    const result = await runPowerShell("ssd.ps1", [], { timeoutMs: 120_000 });
    cachedHardwareStatus = null;
    const output = String(result.stdout || "").trim().split(/\r?\n/).filter(Boolean).pop();
    if (output) {
      try { return JSON.parse(output); } catch (_) {}
    }
    return result.ok
      ? { ok: true, message: "Otimização SATA/SSD concluída." }
      : { ok: false, error: result.stderr || "Falha na otimização SATA/SSD." };
  } catch (error) {
    return { ok: false, error: error?.message || "Falha na otimização SATA." };
  }
});

safeHandle("optimization:hardwareStatus", async (_event, options = {}) => {
  const force = Boolean(options?.force);
  const now = Date.now();
  if (!force && cachedHardwareStatus && now - lastHardwareStatusQuery < 60_000) {
    return cachedHardwareStatus;
  }
  if (inFlightHardwareStatus) {
    return inFlightHardwareStatus;
  }

  inFlightHardwareStatus = (async () => {
    const command = `
      $sataStatus = "unknown"
      $sataMessage = $null
      $sataApplied = $null
      try {
        $fileSystem = Get-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\FileSystem" -ErrorAction Stop
        if ($null -ne $fileSystem.NtfsDisableLastAccessUpdate) {
          $lastAccess = [uint32]$fileSystem.NtfsDisableLastAccessUpdate
          $sataApplied = (($lastAccess -band 1) -eq 1)
          $sataStatus = if ($sataApplied) { "applied" } else { "not-applied" }
        }
      } catch {
        $sataMessage = $_.Exception.Message
      }


      [pscustomobject]@{
        ok = $true
        sataStatus = $sataStatus
        sataApplied = $sataApplied
        sataMessage = $sataMessage
      } | ConvertTo-Json -Compress
    `;
    try {
      const result = await runPowerShell("-Command", [command], { timeoutMs: 10_000 });
      const output = String(result.stdout || "").trim().split(/\r?\n/).filter(Boolean).pop();
      const res = output ? JSON.parse(output) : { ok: false, error: "Sem dados de hardware." };
      cachedHardwareStatus = res;
      lastHardwareStatusQuery = Date.now();
      return res;
    } catch (error) {
      return { ok: false, error: error?.message || String(error) };
    } finally {
      inFlightHardwareStatus = null;
    }
  })();

  return inFlightHardwareStatus;
});

// A confirmação usa o GUID ativo, mesmo com vários planos de mesmo nome.
require("./handlers/gpuSettings.cjs").registerGpuSettings(ipcMain, getWin);
require("./handlers/displayMode.cjs").registerDisplay(ipcMain);
require("./handlers/pcAdvisor.cjs").registerAdvisor(ipcMain);
require("./handlers/advancedTools.cjs").registerAdvancedTools(ipcMain);
require("./handlers/networkProof.cjs").registerNetworkProof(ipcMain);
require("./handlers/obsLight.cjs").registerObsLight(ipcMain, getWin);
const powerManager = require("./handlers/powerManager.cjs");
safeHandle("power_manager:createRaulPlan", () => powerManager.activateRaul());
safeHandle("power_manager:getPlans", async () => {
  try {
    const plans = await powerManager.getPlans();
    return { ok: true, plans, data: plans };
  } catch (error) {
    return { ok: false, error: error.message, plans: [] };
  }
});
safeHandle("power_manager:setPlan", (_event, args) => powerManager.setPlan(args?.guid || args));

// 6. Reparo do Sistema (SFC, DISM, CHKDSK online, Defrag, MRT)
let repairInFlight = false;

safeHandle("system:repair", async (_event, args = {}) => {
  if (repairInFlight) {
    return { ok: false, error: "Já existe uma ferramenta de reparo em execução. Aguarde a conclusão." };
  }

  const tool = String(args?.tool || "").toLowerCase();
  const drive = String(args?.drive || "C:").trim().toUpperCase().replace(/\\+$/, "");

  const toolConfig = {
    dism: { bin: "Dism.exe", params: ["/Online", "/Cleanup-Image", "/RestoreHealth"], timeout: 600_000, label: "DISM — Restauração de imagem do Windows" },
    sfc: { bin: "sfc.exe", params: ["/scannow"], timeout: 600_000, label: "SFC — Verificador de arquivos do sistema" },
    chkdsk: { bin: "chkdsk.exe", params: [drive, "/scan"], timeout: 240_000, label: `CHKDSK — Verificação online do disco ${drive}` },
    defrag: { bin: "defrag.exe", params: [drive, "/O"], timeout: 600_000, label: `Desfragmentação e Otimização do disco ${drive}` },
    mrt: { bin: "mrt.exe", params: ["/Q", "/F:Y"], timeout: 600_000, label: "MRT — Ferramenta de Remoção de Software Mal-intencionado (Microsoft)" },
  };

  const cfg = toolConfig[tool];
  if (!cfg) {
    return { ok: false, error: `Ferramenta de reparo inválida: ${tool}` };
  }

  if ((tool === "chkdsk" || tool === "defrag") && !/^[A-Z]:$/.test(drive)) {
    return { ok: false, error: "Unidade inválida. Informe uma letra de unidade, como C:." };
  }

  repairInFlight = true;
  try {
    const { stdout, stderr } = await execFilePromise(cfg.bin, cfg.params, {
      windowsHide: true,
      timeout: cfg.timeout,
      maxBuffer: 10 * 1024 * 1024,
    });
    return { ok: true, tool: cfg.label, output: [stdout, stderr].filter(Boolean).join("\n").trim() };
  } catch (err) {
    return {
      ok: false,
      error: err?.killed ? `Tempo limite excedido ao executar ${cfg.label}.` : (err?.message || String(err)),
      output: [err?.stdout, err?.stderr].filter(Boolean).join("\n").trim(),
    };
  } finally {
    repairInFlight = false;
  }
});

// 7. Smart Scan (usado na Dashboard)
safeHandle("smart_scan", async (_e, opts) => {
  try {
    const ss = safeRequire("./handlers/smartScan.cjs");
    return typeof ss.smart_scan === "function" ? await ss.smart_scan(opts) : {};
  } catch (e) {
    return { error: String(e) };
  }
});

// 8. Backups / Snapshots
safeHandle("backup:create", async (_e, args) => {
  try {
    const bk = safeRequire("./handlers/backup.cjs");
    const file = await bk.createBackup(args?.tweakId || "snapshot", args?.payload || {}, app);
    return { ok: true, file };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
});

safeHandle("backup:restore", async (_e, file) => {
  try {
    const bk = safeRequire("./handlers/backup.cjs");
    const data = await bk.restoreBackup(file, app);
    return { ok: true, data };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
});

// ========================================================
// IMPORTAÇÃO E REGISTRO DE HANDLERS MODULARES
// ========================================================
function safeRequire(modulePath) {
  try {
    return require(modulePath);
  } catch (err) {
    console.warn(`[Aviso] Falha ao carregar handler: ${modulePath}`, err.message);
    return {};
  }
}

const { registerCleanupHandlers } = safeRequire("./handlers/cleanup.cjs");
const { registerOptimizationHandlers } = safeRequire("./handlers/optimization.cjs");
const { registerNetworkMonitor } = safeRequire("./handlers/networkMonitor.cjs");
const { registerRecovery } = safeRequire("./handlers/recovery.cjs");
const { registerDiscovery } = safeRequire("./handlers/gameDiscovery.cjs");
const { registerGraphics } = safeRequire("./handlers/gameGraphics.cjs");
const { registerFortnite } = safeRequire("./handlers/fortnite.cjs");
const { registerFpsReview } = safeRequire("./handlers/fpsReview.cjs");
const { registerDiagnostic } = safeRequire("./handlers/diagnostic.cjs");
const { registerMemoryHandlers } = safeRequire("./handlers/memory.cjs");
const { registerMemoryCompressionHandlers } = safeRequire("./handlers/memoryCompression.cjs");
const { registerServicesHandlers } = safeRequire("./handlers/services.cjs");
const { registerDriversHandlers } = safeRequire("./handlers/drivers.cjs");
const { registerDriverUpdateHandler } = safeRequire("./handlers/driverUpdateHandler.cjs");
const { registerSystemHandlers } = safeRequire("./handlers/system.cjs");
const { registerDiskHandlers } = safeRequire("./handlers/disk.cjs");
const { registerApplyTweak } = safeRequire("./handlers/applyTweak.cjs");
const { registerUndoHandlers } = safeRequire("./handlers/undo.cjs");
const { registerNetworkHandlers } = safeRequire("./handlers/network.cjs");
const { registerSoftwareHandlers } = safeRequire("./handlers/software.cjs");
const { registerDebloaterHandlers } = safeRequire("./handlers/debloater.cjs");
const { registerUninstallerHandlers } = safeRequire("./handlers/uninstaller.cjs");
const { registerRegistryHandlers } = safeRequire("./handlers/registry.cjs");
const biosOptMod = safeRequire("./handlers/BiosOptimization.cjs");
const registerBiosOptimizationHandlers = biosOptMod.registerBiosOptimizationHandlers || safeRequire("./handlers/biosOptimization.cjs").registerBiosOptimizationHandlers;
const { registerBenchmarkHandlers } = safeRequire("./handlers/benchmark.cjs");
const { registerGameProfilesHandlers } = safeRequire("./handlers/gameProfiles.cjs");
const { registerAppsHandlers } = safeRequire("./handlers/apps.cjs");
const smartRoutingModule = safeRequire("./handlers/smartRouting.cjs");
const registerSmartRoutingHandlers = smartRoutingModule?.registerSmartRoutingHandlers;
const { registerWindowsComponentsHandlers } = safeRequire("./handlers/windowsComponents.cjs");
const { registerSystemSecurityHandlers } = safeRequire("./handlers/systemSecurity.cjs");
const { registerTermsHandlers } = safeRequire("./handlers/legalTerms.cjs");
const { registerBackupHandlers } = safeRequire("./handlers/backupManager.cjs");
const { registerTweakCompatibilityHandlers } = safeRequire("./handlers/tweakCompatibility.cjs");
const { registerCommunityUnlockHandlers } = safeRequire("./handlers/communityUnlock.cjs");
const { registerEntitlementsHandlers } = safeRequire("./handlers/entitlements.cjs");
authDesktopModule = safeRequire("./handlers/authDesktop.cjs");
const registerAuthHandlers = authDesktopModule?.registerAuthHandlers;
const { registerPanelUpdateHandlers } = safeRequire("./handlers/panelUpdate.cjs");

[
  { fn: registerCleanupHandlers, arg: getScriptPath },
  { fn: registerOptimizationHandlers, arg: getWin },
  { fn: registerNetworkMonitor, arg: undefined },
  { fn: registerRecovery, arg: undefined },
  { fn: registerDiscovery, arg: app },
  { fn: registerGraphics, arg: app },
  { fn: registerFortnite, arg: app },
  { fn: registerFpsReview, arg: undefined },
  { fn: registerDiagnostic, arg: undefined },
  { fn: registerMemoryHandlers, arg: getScriptPath },
  { fn: registerMemoryCompressionHandlers, arg: undefined },
  { fn: registerServicesHandlers, arg: getWin },
  { fn: registerDriversHandlers, arg: getScriptPath },
  { fn: registerDriverUpdateHandler, arg: undefined },
  { fn: registerSystemHandlers, arg: undefined },
  { fn: registerDiskHandlers, arg: undefined },
  { fn: registerApplyTweak, arg: undefined },
  { fn: registerUndoHandlers, arg: undefined },
  { fn: registerNetworkHandlers, arg: getScriptPath },
  { fn: registerSoftwareHandlers, arg: getScriptPath },
  { fn: registerDebloaterHandlers, arg: getScriptPath },
  { fn: registerUninstallerHandlers, arg: getScriptPath },
  { fn: registerRegistryHandlers, arg: getScriptPath },
  { fn: registerBiosOptimizationHandlers, arg: getScriptPath },
  { fn: registerBenchmarkHandlers, arg: undefined },
  { fn: registerGameProfilesHandlers, arg: undefined },
  { fn: registerAppsHandlers, arg: undefined },
  { fn: registerSmartRoutingHandlers, arg: undefined },
  { fn: registerWindowsComponentsHandlers, arg: undefined },
  { fn: registerSystemSecurityHandlers, arg: undefined },
  { fn: registerTermsHandlers, arg: app },
  { fn: registerBackupHandlers, arg: app },
  { fn: registerTweakCompatibilityHandlers, arg: undefined },
  { fn: registerCommunityUnlockHandlers, arg: app },
  { fn: registerEntitlementsHandlers, arg: app },
  { fn: registerAuthHandlers, arg: app },
  { fn: registerPanelUpdateHandlers, arg: app },
].forEach(({ fn, arg }) => {
  if (typeof fn === "function") {
    try {
      fn(ipcMain, arg, getWin);
    } catch (e) {
      console.error("[Erro ao registrar handler modular]:", e);
    }
  }
});

// ========================================================
// CICLO DE VIDA DO ELECTRON — JANELA ÚNICA E PERMISSÕES RESTRITAS
// ========================================================
app.whenReady().then(() => {
  try {
    session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
      callback(false);
    });
  } catch (_) {}

  require("./handlers/gameBoost.cjs").startup();
  createWindow();

  if (mainWindow) {
    if (isDev && process.env.RUN_ACCEPTANCE_TEST === "1") {
      mainWindow.webContents.once("did-finish-load", () => {
        try {
          const { runAcceptanceSuite } = require("./acceptanceTest.cjs");
          setTimeout(() => {
            runAcceptanceSuite(mainWindow, app);
          }, 800);
        } catch (e) {
          console.error("Falha ao iniciar teste de aceitação:", e);
        }
      });
    }

  }

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
}).catch(error => {
  require("electron").dialog.showErrorBox("Falha na inicialização do painel", String(error?.message || error).slice(0,500));
  app.quit();
});

let waitingForBoost=false, boostStopped=false;
app.on("before-quit", (event) => {
  if (!boostStopped) {
    event.preventDefault();
    if (!waitingForBoost) {
      waitingForBoost=true;
      Promise.resolve().then(()=>require("./handlers/gameBoost.cjs").shutdown())
        .catch(e=>console.warn("Restauração pendente para o próximo início",e.message))
        .finally(()=>{boostStopped=true;app.quit();});
    }
    return;
  }
  if (smartRoutingModule && typeof smartRoutingModule.cleanupActiveRoutingTasks === "function") {
    smartRoutingModule.cleanupActiveRoutingTasks();
  }
  if (authDesktopModule && typeof authDesktopModule.stopEmbeddedBackend === "function") {
    authDesktopModule.stopEmbeddedBackend();
  }
  try {
    require("./handlers/_psWorker.cjs").disposePsWorker();
  } catch (_) {}
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
