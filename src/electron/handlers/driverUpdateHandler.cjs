// src/electron/handlers/driverUpdateHandler.cjs
// Política de Segurança: não baixa nem executa instaladores .exe não assinados/não verificados
// de endpoints não oficiais. Apenas consulta versões locais instaladas e fornece portais oficiais HTTPS.

const { ipcMain } = require("electron");
const { execFile } = require("node:child_process");
const util = require("node:util");

const execFileAsync = util.promisify(execFile);

const OFFICIAL_DRIVER_PORTALS = [
  {
    id: "nvidia-portal",
    name: "NVIDIA GeForce / Studio Drivers (Portal Oficial)",
    url: "https://www.nvidia.com/Download/index.aspx?lang=br",
    type: "portal",
  },
  {
    id: "amd-portal",
    name: "AMD Radeon / Chipset Drivers (Portal Oficial)",
    url: "https://www.amd.com/pt/support",
    type: "portal",
  },
  {
    id: "intel-portal",
    name: "Intel Driver & Support Assistant (Portal Oficial)",
    url: "https://www.intel.com.br/content/www/br/pt/support/detect.html",
    type: "portal",
  },
];

async function getGpuInfo() {
  try {
    const { stdout } = await execFileAsync(
      "reg.exe",
      ["query", "HKLM\\SOFTWARE\\NVIDIA Corporation\\Installer\\CurrentVersion", "/v", "Version"],
      { windowsHide: true, timeout: 4000 }
    );
    const match = stdout.match(/Version\s+REG_SZ\s+([\d.]+)/i);
    return match ? { vendor: "NVIDIA", version: match[1] } : null;
  } catch (_) {
    return null;
  }
}

async function getIntelChipsetInfo() {
  try {
    const { stdout } = await execFileAsync(
      "reg.exe",
      ["query", "HKLM\\SOFTWARE\\Intel\\Intel(R) Chipset Device Software\\Version", "/v", "Version"],
      { windowsHide: true, timeout: 4000 }
    );
    const match = stdout.match(/Version\s+REG_SZ\s+([\d.]+)/i);
    return match ? { vendor: "Intel", version: match[1] } : null;
  } catch (_) {
    return null;
  }
}

function registerDriverUpdateHandler(customIpcMain) {
  const targetIpc = customIpcMain || ipcMain;
  if (!targetIpc || typeof targetIpc.handle !== "function") return;

  targetIpc.handle("list-driver-updates", async () => {
    const [gpuInfo, chipsetInfo] = await Promise.all([getGpuInfo(), getIntelChipsetInfo()]);
    return {
      success: true,
      updates: [],
      installed: { gpu: gpuInfo, chipset: chipsetInfo },
      portals: OFFICIAL_DRIVER_PORTALS,
      message: "Verifique e baixe drivers exclusivamente pelos portais oficiais ou pelo Windows Update.",
    };
  });

  targetIpc.handle("install-driver-updates", async (_event, ids) => {
    if (!Array.isArray(ids) || ids.length === 0) {
      return { success: false, error: "Nenhuma atualização selecionada.", details: [] };
    }
    return {
      success: false,
      requiresOfficialPortal: true,
      portals: OFFICIAL_DRIVER_PORTALS,
      error: "Download automático de executáveis de terceiros desativado por segurança. Utilize o Windows Update ou os portais oficiais dos fabricantes.",
      details: ids.map((id) => ({ id: String(id), success: false, requiresOfficialPortal: true })),
    };
  });
}

module.exports = { registerDriverUpdateHandler, OFFICIAL_DRIVER_PORTALS };
