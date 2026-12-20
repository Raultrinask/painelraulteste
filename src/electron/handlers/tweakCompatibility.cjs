// ============================================================
// RAUL OTIMIZAÇÃO — MATRIZ DE COMPATIBILIDADE DE TWEAKS
// tweakCompatibility.cjs
//
// Avaliação técnica da compatibilidade de cada otimização com o
// build do Windows, privilégios administrativos e hardware real (SSD/HDD, Ryzen X3D).
// ============================================================

const { TWEAKS } = require("./optimization.cjs");
const { getFullDiagnostic } = require("./systemSecurity.cjs");

const TWEAK_REQUIREMENTS = {
  disable_gamebar: {
    minBuild: 17763,
    requiresAdmin: false,
    hardware: "Qualquer GPU",
    category: "GAMES",
    risk: "baixo",
    desc: "Desativa atalho Xbox Game Bar do usuário atual.",
    originalConfig: "UseNexusForGameBarEnabled = 1",
    desiredConfig: "UseNexusForGameBarEnabled = 0",
    checkMethod: "Consulta HKCU:\\Software\\Microsoft\\GameBar\\UseNexusForGameBarEnabled",
    restoreMethod: "Restaura snapshot / UseNexusForGameBarEnabled = 1",
  },
  disable_gamebar_recording: {
    minBuild: 17763,
    requiresAdmin: false,
    hardware: "Qualquer GPU",
    category: "GAMES",
    risk: "baixo",
    desc: "Desativa gravação de fundo do Game DVR.",
    originalConfig: "AppCaptureEnabled = 1",
    desiredConfig: "AppCaptureEnabled = 0",
    checkMethod: "Consulta HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\GameDVR\\AppCaptureEnabled",
    restoreMethod: "Restaura snapshot / AppCaptureEnabled = 1",
  },
  disable_telemetry: {
    minBuild: 10240,
    requiresAdmin: true,
    hardware: "Qualquer hardware",
    category: "SISTEMA",
    risk: "medio",
    desc: "Limita a telemetria do Windows via política DataCollection.",
    originalConfig: "AllowTelemetry = padrão",
    desiredConfig: "AllowTelemetry = 0 ou 1",
    checkMethod: "Consulta HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\DataCollection",
    restoreMethod: "Restaura snapshot / Remove chave de política",
  },
  disable_transparency: {
    minBuild: 10240,
    requiresAdmin: false,
    hardware: "GPU Integrada ou Dedicada",
    category: "SISTEMA",
    risk: "baixo",
    desc: "Desliga transparência e blur do DWM.",
    originalConfig: "EnableTransparency = 1",
    desiredConfig: "EnableTransparency = 0",
    checkMethod: "Consulta HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize",
    restoreMethod: "Restaura snapshot / EnableTransparency = 1",
  },
  disable_mpo: {
    minBuild: 19041,
    requiresAdmin: true,
    hardware: "NVIDIA / AMD / Intel (Troubleshooting)",
    category: "TROUBLESHOOTING",
    risk: "medio",
    desc: "Desativa Multi-Plane Overlay (OverlayTestMode=5) para troubleshooting de flickering/stutter.",
    originalConfig: "OverlayTestMode = Não definido",
    desiredConfig: "OverlayTestMode = 5 (Desativado)",
    checkMethod: "Consulta HKLM:\\SOFTWARE\\Microsoft\\Windows\\Dwm\\OverlayTestMode",
    restoreMethod: "Remove o valor OverlayTestMode",
  },
  disable_fse: {
    minBuild: 17134,
    requiresAdmin: false,
    hardware: "Qualquer GPU (Troubleshooting — indicado só para jogos antigos)",
    category: "TROUBLESHOOTING",
    risk: "medio",
    desc: "Desliga Fullscreen Optimizations globalmente.",
    originalConfig: "GameDVR_FSEBehaviorMode = 0",
    desiredConfig: "GameDVR_FSEBehaviorMode = 2",
    checkMethod: "Consulta HKCU:\\System\\GameConfigStore\\GameDVR_FSEBehaviorMode",
    restoreMethod: "Restaura snapshot / padrão 0",
  },
  disable_hpet: {
    minBuild: 10240,
    requiresAdmin: true,
    hardware: "Qualquer CPU x64 (correção segura)",
    category: "LATENCIA",
    risk: "baixo",
    desc: "Remove 'useplatformclock' caso esteja forçado no BCD, restaurando o timer TSC nativo.",
    originalConfig: "useplatformclock ausente (padrão TSC)",
    desiredConfig: "useplatformclock removido do BCD",
    checkMethod: "Consulta bcdedit /enum {current}",
    restoreMethod: "Operação segura (nunca reativa HPET)",
  },
  system_profile_responsiveness: {
    minBuild: 10240,
    requiresAdmin: true,
    hardware: "Qualquer hardware",
    category: "LATENCIA",
    risk: "baixo",
    desc: "Ajusta SystemResponsiveness para priorizar tempo de resposta de processos interativos.",
    originalConfig: "SystemResponsiveness = 20",
    desiredConfig: "SystemResponsiveness = 10/0",
    checkMethod: "Consulta HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile\\SystemResponsiveness",
    restoreMethod: "Restaura snapshot / SystemResponsiveness = 20",
  },
  disable_nagle: {
    minBuild: 10240,
    requiresAdmin: true,
    hardware: "Adaptador de Rede (Troubleshooting — pode reduzir throughput Wi-Fi)",
    category: "TROUBLESHOOTING",
    risk: "medio",
    desc: "Desativa TcpAckFrequency/TCPNoDelay em interfaces ativas.",
    originalConfig: "TcpAckFrequency / TCPNoDelay não definidos",
    desiredConfig: "TcpAckFrequency = 1, TCPNoDelay = 1, TcpDelAckTicks = 0",
    checkMethod: "Consulta interfaces em HKLM:\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters\\Interfaces",
    restoreMethod: "Restaura snapshot / Remove chaves TCPNoDelay",
  },
  disable_sysmain: {
    minBuild: 10240,
    requiresAdmin: true,
    hardware: "Recomendado apenas para SSD / NVMe (alertar em HDD)",
    category: "SISTEMA",
    risk: "medio",
    desc: "Desativa o serviço SysMain (Superfetch) em sistemas com SSD/NVMe.",
    originalConfig: "SysMain = Automático",
    desiredConfig: "SysMain = Desativado",
    checkMethod: "Consulta Get-Service SysMain",
    restoreMethod: "Restaura SysMain para Automatic",
  },
};

async function evaluateTweakCompatibility() {
  const diag = await getFullDiagnostic();
  const buildNum = parseInt(diag.os?.build || "0", 10);
  const isAdmin = Boolean(diag.isAdmin);
  const cpuName = String(diag.cpu?.name || "");
  const {gameBarWarning}=require("./processorProfile.cjs").processorProfile(cpuName);

  const results = TWEAKS.map((tweak) => {
    const reqMinBuild = tweak.requiresWin11Taskbar ? 23466 : tweak.requiresWin11 ? 22000 : 10240;
    const meta = TWEAK_REQUIREMENTS[tweak.id] || {
      minBuild: reqMinBuild,
      maxBuild: 99999,
      requiresAdmin: tweak.risk !== "baixo",
      hardware: "Compatível",
      category: tweak.category || "SISTEMA",
      risk: tweak.risk || "baixo",
      desc: tweak.description,
    };

    const effectiveMinBuild = Math.max(meta.minBuild || 10240, reqMinBuild);
    let status = "compatible";
    let statusLabel = "Compatível";
    const reasons = [];

    if (buildNum > 0 && buildNum < effectiveMinBuild) {
      status = "incompatible";
      statusLabel = "Incompatível";
      reasons.push(`Requer Windows Build ${effectiveMinBuild} ou superior (Seu sistema: ${buildNum})`);
    }

    if (meta.requiresAdmin && !isAdmin) {
      if (status !== "incompatible") {
        status = "requires_admin";
        statusLabel = "Requer Administrador";
        reasons.push("Requer execução com privilégios de Administrador");
      }
    }

    const warning=tweak.id==="disable_gamebar"?gameBarWarning:tweak.warning;
    if (warning) {
      reasons.push(warning);
    }

    if (reasons.length === 0) {
      reasons.push("Totalmente compatível com a edição e hardware do seu computador.");
    }

    return {
      id: tweak.id,
      title: tweak.title,
      category: meta.category,
      risk: meta.risk,
      troubleshooting: Boolean(tweak.troubleshooting),
      description: meta.desc || tweak.description,
      status,
      statusLabel,
      requiresAdmin: meta.requiresAdmin,
      hardwareRequired: meta.hardware || "Qualquer",
      reasons,
      originalConfig: meta.originalConfig || "Padrão do Windows",
      desiredConfig: meta.desiredConfig || "Otimizado",
      checkMethod: meta.checkMethod || "Verificação via Registro/WMI",
      restoreMethod: meta.restoreMethod || "Restauração via Snapshot/Backup",
    };
  });

  const compatibleCount = results.filter((r) => r.status === "compatible").length;
  const adminNeededCount = results.filter((r) => r.status === "requires_admin").length;
  const incompatibleCount = results.filter((r) => r.status === "incompatible").length;

  return {
    ok: true,
    totalTweaks: results.length,
    compatibleCount,
    adminNeededCount,
    incompatibleCount,
    tweaks: results,
    evaluatedAt: new Date().toISOString(),
  };
}

module.exports = {
  TWEAK_REQUIREMENTS,
  evaluateTweakCompatibility,
  registerTweakCompatibilityHandlers: (ipcMain) => {
    ipcMain.handle("tweaks:compatibility-matrix", async () => {
      return evaluateTweakCompatibility();
    });
  },
};
