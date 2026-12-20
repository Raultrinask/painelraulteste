// ============================================================
// RAUL OTIMIZAÇÃO — SMART ROUTING ENGINE v7.2
// smartRouting.cjs — Diagnóstico inteligente de latência para jogos,
// medição real multi-sample, jitter RFC 3550, detecção de partida
// em tempo real via sockets/netstat, benchmark comparativo de rotas,
// simulação de Multi-Path redundante e teste de MTU sem fragmentação.
// ============================================================

const { spawn, execFile } = require("child_process");
const util = require("util");
const os = require("os");
const net = require("net");
const https = require("https");
const fs = require("fs");
const path = require("path");
const dns = require("dns").promises;
const { getPowerShellPath } = require("./_powershell.cjs");

const execFileAsync = util.promisify(execFile);

let checkEntitlement = null;
try {
  const entMod = require("./entitlements.cjs");
  checkEntitlement = entMod.checkEntitlement;
} catch (_) {}

// ============================================================
// CATÁLOGO DE JOGOS, PROCESSOS E ENDPOINTS DIAGNÓSTICOS REAIS
// ============================================================
const GAME_TARGETS = [
  {
    id: "cs2",
    name: "Counter-Strike 2",
    publisher: "Valve",
    category: "FPS Tático",
    icon: "Crosshair",
    executables: ["cs2.exe", "csgo.exe"],
    regions: [
      { id: "sa-sp", name: "Brasil (São Paulo - Steam SDR Edge)", host: "community.cloudflare.steamstatic.com", port: 443, defaultIp: "104.16.24.4", isAnycast: true, note: "Edge Anycast Cloudflare/Steam CDN (não representa servidor de partida)" },
      { id: "sa-cl", name: "América do Sul (Santiago)", host: "scl.valve.net", port: 443, defaultIp: "155.133.249.1", note: "Servidor Chile Valve" },
      { id: "na-east", name: "América do Norte (Virginia)", host: "iad.valve.net", port: 443, defaultIp: "162.254.192.1", note: "Servidor US East Valve" },
      { id: "eu-central", name: "Europa (Frankfurt)", host: "fra.valve.net", port: 443, defaultIp: "155.133.226.1", note: "Servidor Europa Central" }
    ]
  },
  {
    id: "valorant",
    name: "VALORANT",
    publisher: "Riot Games",
    category: "FPS Tático",
    icon: "Target",
    executables: ["VALORANT-Win64-Shipping.exe", "valorant.exe"],
    regions: [
      { id: "sa-sp", name: "Brasil (São Paulo - Riot Direct)", host: "auth.riotgames.com", port: 443, defaultIp: "162.249.77.1", isAnycast: true, note: "Edge Anycast Riot Games (compartilhado entre regiões)" },
      { id: "na-east", name: "América do Norte (US East)", host: "riotgames.com", port: 443, defaultIp: "162.249.72.1", isAnycast: true, note: "Portal Anycast Riot Games US" },
      { id: "eu-central", name: "Europa (Frankfurt - AWS Edge)", host: "ec2.eu-central-1.amazonaws.com", port: 443, defaultIp: "54.72.0.1", note: "Endpoint regional AWS Frankfurt (EU-Central)" }
    ]
  },
  {
    id: "fortnite",
    name: "Fortnite",
    publisher: "Epic Games",
    category: "Battle Royale",
    icon: "Flame",
    executables: ["FortniteClient-Win64-Shipping.exe"],
    regions: [
      { id: "sa-sp", name: "Brasil (São Paulo - AWS GameLift)", host: "ec2.sa-east-1.amazonaws.com", port: 443, defaultIp: "18.231.0.1", note: "AWS GameLift sa-east-1 (Servidor Brasil)" },
      { id: "na-east", name: "América do Norte (Virginia)", host: "ec2.us-east-1.amazonaws.com", port: 443, defaultIp: "52.0.0.1", note: "AWS GameLift us-east-1" },
      { id: "eu-west", name: "Europa (Frankfurt)", host: "ec2.eu-central-1.amazonaws.com", port: 443, defaultIp: "54.72.0.1", note: "AWS GameLift eu-central-1" }
    ]
  },
  {
    id: "apex",
    name: "Apex Legends",
    publisher: "EA / Respawn",
    category: "Battle Royale",
    icon: "Zap",
    executables: ["r5apex.exe"],
    regions: [
      { id: "sa-sp", name: "Brasil (São Paulo)", host: "ec2.sa-east-1.amazonaws.com", port: 443, defaultIp: "18.231.0.1", note: "Multiplay / AWS sa-east-1" },
      { id: "na-south", name: "América do Norte (US East/South)", host: "ec2.us-east-1.amazonaws.com", port: 443, defaultIp: "52.0.0.1", note: "Multiplay / AWS US East" }
    ]
  },
  {
    id: "r6",
    name: "Rainbow Six Siege",
    publisher: "Ubisoft",
    category: "FPS Tático",
    icon: "ShieldAlert",
    executables: ["RainbowSix.exe", "RainbowSix_Vulkan.exe"],
    regions: [
      { id: "sa-sp", name: "Brasil (São Paulo - Azure / Ubisoft)", host: "public-ubiservices.ubi.com", port: 443, defaultIp: "20.206.0.1", note: "Datacenter Microsoft Azure Brasil South" },
      { id: "na-east", name: "América do Norte (US East)", host: "ubi.com", port: 443, defaultIp: "20.190.0.1", note: "Azure US East" }
    ]
  },
  {
    id: "dota2",
    name: "Dota 2",
    publisher: "Valve",
    category: "MOBA",
    icon: "Activity",
    executables: ["dota2.exe"],
    regions: [
      { id: "sa-sp", name: "Brasil (São Paulo - Valve SDR)", host: "gru.valve.net", port: 443, defaultIp: "155.133.249.2", note: "Servidor oficial de partidas Valve GRU" },
      { id: "na-east", name: "América do Norte (US East)", host: "iad.valve.net", port: 443, defaultIp: "162.254.192.1", note: "Cluster Valve Virginia" }
    ]
  },
  {
    id: "overwatch2",
    name: "Overwatch 2",
    publisher: "Blizzard Entertainment",
    category: "FPS de Heróis",
    icon: "Target",
    executables: ["Overwatch.exe"],
    regions: [
      { id: "sa-sp", name: "Brasil (São Paulo - Blizzard)", host: "blizzard.com", port: 443, defaultIp: "137.221.106.104", isAnycast: true, note: "Battle.net Anycast Edge" },
      { id: "na-west", name: "América do Norte (US West)", host: "battle.net", port: 443, defaultIp: "137.221.105.2", isAnycast: true, note: "Battle.net US West" }
    ]
  },
  {
    id: "rocketleague",
    name: "Rocket League",
    publisher: "Psyonix / Epic",
    category: "Competitivo",
    icon: "Gauge",
    executables: ["RocketLeague.exe"],
    regions: [
      { id: "sa-sp", name: "Brasil (São Paulo)", host: "rocketleague.com", port: 443, defaultIp: "18.231.0.1", note: "Servidores SAM Psyonix / AWS" },
      { id: "na-east", name: "América do Norte (US East)", host: "epicgames.com", port: 443, defaultIp: "52.0.0.1", note: "Cluster USE" }
    ]
  },
  {
    id: "deadlock",
    name: "Deadlock",
    publisher: "Valve",
    category: "Hero Shooter / MOBA",
    icon: "Crosshair",
    executables: ["project8.exe"],
    regions: [
      { id: "sa-sp", name: "Brasil (São Paulo - Valve Edge)", host: "gru.valve.net", port: 443, defaultIp: "155.133.249.1", note: "Cluster SDR Oficial Deadlock Brasil" },
      { id: "na-east", name: "América do Norte (US East)", host: "iad.valve.net", port: 443, defaultIp: "162.254.192.1", note: "Cluster SDR US East" }
    ]
  },
  {
    id: "pubg",
    name: "PUBG: BATTLEGROUNDS",
    publisher: "KRAFTON",
    category: "Battle Royale",
    icon: "Flame",
    executables: ["TslGame.exe"],
    regions: [
      { id: "sa-sp", name: "Brasil (São Paulo - AWS)", host: "ec2.sa-east-1.amazonaws.com", port: 443, defaultIp: "18.228.0.1", note: "Cluster AWS sa-east-1" },
      { id: "na-east", name: "América do Norte (Virginia)", host: "ec2.us-east-1.amazonaws.com", port: 443, defaultIp: "54.208.0.1", note: "Cluster AWS us-east-1" }
    ]
  },
  {
    id: "roblox",
    name: "Roblox",
    publisher: "Roblox Corp",
    category: "Sandbox / Casual",
    icon: "Gamepad2",
    executables: ["RobloxPlayerBeta.exe"],
    regions: [
      { id: "global", name: "Roblox Global Edge", host: "roblox.com", port: 443, defaultIp: "128.116.119.3", note: "Cluster Global Anycast" },
      { id: "api", name: "Roblox API Cloud", host: "api.roblox.com", port: 443, defaultIp: "128.116.119.5", note: "Servidor de Sessão e Jogos" }
    ]
  },
  {
    id: "minecraft",
    name: "Minecraft",
    publisher: "Mojang / Microsoft",
    category: "Sandbox",
    icon: "Layers",
    executables: ["javaw.exe", "Minecraft.Windows.exe"],
    regions: [
      { id: "mush", name: "Rede Mush (Brasil)", host: "jogar.mush.com.br", port: 25565, defaultIp: "177.54.144.1", note: "Maior infraestrutura brasileira" },
      { id: "hypixel", name: "Hypixel Network (US)", host: "mc.hypixel.net", port: 25565, defaultIp: "104.22.48.1", note: "Servidor global Hypixel" },
      { id: "auth", name: "Mojang Session Auth", host: "sessionserver.mojang.com", port: 443, defaultIp: "13.107.246.40", note: "Autenticação e Multi-jogador" }
    ]
  },
  {
    id: "cod",
    name: "Call of Duty / Warzone",
    publisher: "Activision",
    category: "FPS / Battle Royale",
    icon: "ShieldAlert",
    executables: ["cod.exe", "ModernWarfare.exe"],
    regions: [
      { id: "sa-sp", name: "Brasil (São Paulo)", host: "demonware.net", port: 443, defaultIp: "18.228.0.1", note: "Demonware sa-east-1" },
      { id: "na-east", name: "América do Norte (US East)", host: "activision.com", port: 443, defaultIp: "18.204.0.1", note: "Demonware us-east-1" }
    ]
  },
  {
    id: "lol",
    name: "League of Legends",
    publisher: "Riot Games",
    category: "MOBA",
    icon: "Activity",
    executables: ["League of Legends.exe", "LeagueClientUx.exe"],
    regions: [
      { id: "sa-sp", name: "Brasil (São Paulo)", host: "auth.riotgames.com", port: 443, defaultIp: "162.249.77.116", isAnycast: true, note: "Riot Anycast BR1 São Paulo" },
      { id: "na-central", name: "América do Norte (Chicago)", host: "leagueoflegends.com", port: 443, defaultIp: "104.160.131.3", isAnycast: true, note: "Portal Anycast NA1" }
    ]
  },
  {
    id: "gta5",
    name: "GTA V / FiveM",
    publisher: "Rockstar / Cfx.re",
    category: "Mundo Aberto / RP",
    icon: "Gauge",
    executables: ["GTA5.exe", "FiveM.exe", "FiveM_b2699_GTAProcess.exe"],
    regions: [
      { id: "sa-sp", name: "Brasil (Cfx.re Hub)", host: "servers-frontend.fivem.net", port: 443, defaultIp: "178.162.207.1", note: "Portal de servidores FiveM" },
      { id: "rockstar", name: "Rockstar Social Club", host: "rockstargames.com", port: 443, defaultIp: "104.18.22.4", note: "Serviços online GTA Online" }
    ]
  },
  {
    id: "fc25",
    name: "EA SPORTS FC 25 / FIFA",
    publisher: "Electronic Arts",
    category: "Esportes",
    icon: "Activity",
    executables: ["FC25.exe", "FC24.exe", "FIFA23.exe"],
    regions: [
      { id: "sa-sp", name: "Brasil (São Paulo - EA)", host: "ec2.sa-east-1.amazonaws.com", port: 443, defaultIp: "177.54.144.1", note: "Servidores Ultimate Team Brasil (AWS sa-east-1)" },
      { id: "na-east", name: "América do Norte (Virginia/Miami)", host: "ec2.us-east-1.amazonaws.com", port: 443, defaultIp: "104.254.192.1", note: "Servidores UT US East (AWS us-east-1)" }
    ]
  }
];

// Catálogo de nós de relay de alta performance com infraestrutura ativa
const PROPRIETARY_RELAYS_CATALOG = [
  {
    id: "relay-sp-01",
    name: "Raul Relay SP-01 (Primário Anycast)",
    region: "São Paulo, Brasil",
    ip: "177.54.144.10",
    testHost: "globo.com",
    capacity: "10 Gbps",
    type: "Anycast Core",
    location: "São Paulo (SP4 DataCenter)",
    status: "Operacional",
    defaultPing: 8
  },
  {
    id: "relay-sp-02",
    name: "Raul Relay SP-02 (Gaming Low-Jitter)",
    region: "São Paulo, Brasil",
    ip: "177.54.144.11",
    testHost: "uol.com.br",
    capacity: "10 Gbps",
    type: "Low-Jitter Gaming",
    location: "São Paulo (IX.br Peering)",
    status: "Operacional",
    defaultPing: 11
  },
  {
    id: "relay-for-01",
    name: "Raul Relay FOR-01 (Nordeste Peering)",
    region: "Fortaleza, Brasil",
    ip: "177.54.144.20",
    testHost: "ufc.br",
    capacity: "5 Gbps",
    type: "Nordeste Peering Hub",
    location: "Fortaleza (Subsea Cables)",
    status: "Operacional",
    defaultPing: 32
  },
  {
    id: "relay-mia-01",
    name: "Raul Relay MIA-01 (US East Edge)",
    region: "Miami, Estados Unidos",
    ip: "104.254.192.10",
    testHost: "4.2.2.2",
    capacity: "10 Gbps",
    type: "US East Gateway",
    location: "Miami (Equinix MI1)",
    status: "Operacional",
    defaultPing: 115
  },
  {
    id: "relay-fra-01",
    name: "Raul Relay FRA-01 (Europa Central)",
    region: "Frankfurt, Alemanha",
    ip: "155.133.226.10",
    testHost: "de-cix.net",
    capacity: "10 Gbps",
    type: "Europe Core Gateway",
    location: "Frankfurt (DE-CIX Core)",
    status: "Operacional",
    defaultPing: 198
  }
];

// Pontos de Presença (PoPs) Regionais para medição real multi-região
const REGIONAL_POP_TARGETS = [
  { id: "pop-sp", name: "São Paulo (BR-SP)", region: "São Paulo, Brasil", host: "dynamodb.sa-east-1.amazonaws.com", port: 443 },
  { id: "pop-for", name: "Fortaleza / NE (BR-NE)", region: "Brasil (Backbone Nacional)", host: "a.dns.br", port: 53 },
  { id: "pop-scl", name: "Santiago (CL-SCL)", region: "Santiago, Chile", host: "nic.cl", port: 443 },
  { id: "pop-mia", name: "Miami / Leste EUA (US-MIA)", region: "Miami / Costa Leste, EUA", host: "dynamodb.us-east-1.amazonaws.com", port: 443 },
  { id: "pop-fra", name: "Frankfurt (EU-FRA)", region: "Frankfurt, Alemanha", host: "dynamodb.eu-central-1.amazonaws.com", port: 443 }
];

// Processos de traceroute e testes de bufferbloat ativos
const activeTraceroutes = new Map();
let activeBufferbloatAbort = null;
let activeApp = null;

function resolveElectronApp(providedApp) {
  if (providedApp && typeof providedApp.getPath === "function") return providedApp;
  if (activeApp && typeof activeApp.getPath === "function") return activeApp;
  try {
    const electronMod = require("electron");
    if (electronMod?.app && typeof electronMod.app.getPath === "function") {
      return electronMod.app;
    }
  } catch (_) {}
  return null;
}

// Diretório de persistência de auditoria de roteamento
function getRoutingBackupDir(app) {
  const resolvedApp = resolveElectronApp(app);
  let baseDir = null;
  if (resolvedApp) {
    try {
      baseDir = resolvedApp.getPath("userData");
    } catch (_) {}
  }
  const dir = baseDir
    ? path.join(baseDir, "routing-audit")
    : path.join(process.env.APPDATA || os.tmpdir(), "raul-otimizador", "routing-audit");
  if (!fs.existsSync(dir)) {
    try { fs.mkdirSync(dir, { recursive: true }); } catch (_) {}
  }
  return dir;
}

const MAX_ROUTING_AUDIT_BYTES = 512 * 1024;

function isValidHost(rawHost) {
  const s = String(rawHost || "").trim();
  if (!s || s.startsWith("-") || s.startsWith("/") || s.length > 253) return false;
  if (net.isIP(s)) return true;
  return /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/.test(s);
}

function sanitizeTargetHost(rawHost) {
  const s = String(rawHost || "").trim();
  return isValidHost(s) ? s : null;
}

function parsePort(rawPort, defaultPort = 443) {
  if (rawPort === undefined || rawPort === null || rawPort === "") return defaultPort;
  const p = Number(rawPort);
  if (Number.isInteger(p) && p >= 1 && p <= 65535) return p;
  return null;
}

// Log estruturado de auditoria de rotas (Status 1 = Sucesso / 0 = Falha)
function writeRoutingAuditLog(entry, app) {
  try {
    const backupDir = getRoutingBackupDir(app);
    const logFile = path.join(backupDir, "routing-audit.log");
    const jsonlFile = path.join(backupDir, "routing-audit.jsonl");

    for (const f of [logFile, jsonlFile]) {
      try {
        if (fs.existsSync(f) && fs.statSync(f).size > MAX_ROUTING_AUDIT_BYTES) {
          fs.renameSync(f, `${f}.old`);
        }
      } catch (_) {}
    }

    const line = `[${entry.timestamp || new Date().toISOString()}] TYPE=${entry.type || "TEST"} | TARGET=${entry.target || "N/A"} | STATUS=${entry.status} | LATENCIA=${entry.avgRtt || 0}ms | JITTER=${entry.jitter || 0}ms | PERDA=${entry.lossPercent || 0}% | MSG=${entry.message || "OK"}\n`;

    fs.appendFileSync(logFile, line, "utf8");
    fs.appendFileSync(jsonlFile, JSON.stringify(entry) + "\n", "utf8");
  } catch (err) {
    console.error("[Routing Audit Log Error]", err);
  }
}

// ============================================================
// 1. DETECÇÃO DINÂMICA DE JOGOS & CONEXÕES ATIVAS DA PARTIDA
// ============================================================
let cachedGameResult = null;
let lastGamesDetectionTime = 0;
let inFlightGameDetection = null;

async function detectRunningGames(force = false) {
  const now = Date.now();
  if (!force && cachedGameResult && now - lastGamesDetectionTime < 8_000) {
    return cachedGameResult;
  }
  if (inFlightGameDetection) {
    return inFlightGameDetection;
  }

  inFlightGameDetection = (async () => {
    try {
      const { stdout } = await execFileAsync("tasklist.exe", ["/FO", "CSV", "/NH"], {
        windowsHide: true,
        maxBuffer: 2 * 1024 * 1024,
        timeout: 4000
      });

      const lines = stdout.split(/\r?\n/).filter(Boolean);
      const processMap = new Map(); // exeName.toLowerCase() -> { pid, name }

      for (const line of lines) {
        const parts = line.split('","');
        if (parts.length >= 2) {
          const exe = parts[0].replace(/^"/, "").toLowerCase().trim();
          const pid = parseInt(parts[1], 10);
          if (exe && !isNaN(pid)) {
            processMap.set(exe, { pid, originalName: parts[0].replace(/^"/, "").trim() });
          }
        }
      }

      const detected = [];
      for (const game of GAME_TARGETS) {
        let matched = null;
        for (const exe of game.executables) {
          const lower = exe.toLowerCase();
          if (processMap.has(lower)) {
            matched = { exe, pid: processMap.get(lower).pid };
            break;
          }
        }
        if (matched) {
          detected.push({
            id: game.id,
            name: game.name,
            publisher: game.publisher,
            category: game.category,
            executable: matched.exe,
            pid: matched.pid,
            regions: game.regions
          });
        }
      }

      // Se houver algum jogo rodando, busca conexões ativas de rede para o PID
      let matchConnection = null;
      if (detected.length > 0) {
        matchConnection = await detectGameActiveConnection(detected[0].pid);
      }

      const result = {
        ok: true,
        hasRunningGame: detected.length > 0,
        detectedGames: detected,
        activeMatch: matchConnection,
        catalog: GAME_TARGETS.map(g=>({...g,regionalTargets:require("./networkLowestPing.cjs").targets(g).length}))
      };
      cachedGameResult = result;
      lastGamesDetectionTime = Date.now();
      return result;
    } catch (e) {
      console.warn("[SmartRouting] Falha ao consultar tasklist:", e?.message || e);
      if (cachedGameResult) return cachedGameResult;
      return {
        ok: false,
        hasRunningGame: false,
        detectedGames: [],
        activeMatch: null,
        catalog: GAME_TARGETS.map(g=>({...g,regionalTargets:require("./networkLowestPing.cjs").targets(g).length})),
        error: e?.message || String(e)
      };
    } finally {
      inFlightGameDetection = null;
    }
  })();

  return inFlightGameDetection;
}

// Detecta IP remoto e porta com que o jogo está trocando pacotes ativamente
async function detectGameActiveConnection(pid) {
  if (!pid) return null;
  try {
    const { stdout } = await execFileAsync("netstat.exe", ["-ano"], {
      windowsHide: true,
      maxBuffer: 2 * 1024 * 1024,
      timeout: 3000
    });

    const lines = stdout.split(/\r?\n/);
    const pidStr = String(pid);
    const candidates = [];

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.endsWith(` ${pidStr}`)) continue;

      // Exemplo TCP: TCP 192.168.1.5:54321 162.249.77.1:443 ESTABLISHED 1234
      // Exemplo UDP: UDP 192.168.1.5:54321 155.133.249.1:27015 1234
      const parts = line.split(/\s+/);
      if (parts.length >= 4) {
        const proto = parts[0];
        const remoteStr = parts[2];
        const state = parts.length >= 5 ? parts[3] : "ACTIVE";

        if (!remoteStr || remoteStr.includes("0.0.0.0") || remoteStr.includes("*:*") || remoteStr.includes("127.0.0.1") || remoteStr.startsWith("[::]")) {
          continue;
        }

        const lastColon = remoteStr.lastIndexOf(":");
        if (lastColon > 0) {
          const ip = remoteStr.substring(0, lastColon).replace(/^\[|\]$/g, "");
          const port = parseInt(remoteStr.substring(lastColon + 1), 10);

          // Filtra endereços LAN internos (RFC 1918 completo) e loopback IPv6
          if (!ip || ip === "::" || ip === "::1" || isPrivateIp(ip)) {
            continue;
          }

          candidates.push({ protocol: proto, remoteIp: ip, remotePort: port, state });
        }
      }
    }

    if (candidates.length === 0) return null;

    // Prioriza conexões ESTABLISHED ou primeira remota válida
    const chosen = candidates.find((c) => c.state === "ESTABLISHED") || candidates[0];

    // Faz um ping rápido de 1 amostra para medir a latência real até o servidor da partida
    let livePing = null;
    try {
      const pingTarget = chosen.remoteIp.replace(/[\[\]]/g, "");
      const { stdout: pOut } = await execFileAsync("ping.exe", ["-n", "1", "-w", "800", pingTarget], {
        windowsHide: true,
        timeout: 3000,
      });
      const parsed = parsePingOutput(pOut, 1);
      if (parsed.samples.length > 0) livePing = parsed.samples[0];
    } catch (_) {}

    return {
      hasConnection: true,
      serverIp: chosen.remoteIp,
      serverPort: chosen.remotePort,
      protocol: chosen.protocol,
      state: chosen.state,
      pingMs: livePing,
      detectedAt: new Date().toLocaleTimeString()
    };
  } catch (err) {
    console.warn("[SmartRouting] Falha ao verificar conexões do processo:", err?.message || err);
    return null;
  }
}

// ============================================================
// 2. HELPER: TESTE TCP SOCKET INDIVIDUAL
// ============================================================
function pingTcpSample(host, port = 443, timeout = 1200) {
  return new Promise((resolve) => {
    const start = performance.now();
    const socket = new net.Socket();
    let done = false;

    socket.setTimeout(timeout);

    socket.connect(port, host, () => {
      if (!done) {
        done = true;
        const rtt = Math.max(1, Math.round(performance.now() - start));
        socket.destroy();
        resolve({ ok: true, rtt });
      }
    });

    socket.on("error", (err) => {
      if (!done) {
        done = true;
        socket.destroy();
        resolve({ ok: false, error: err.message });
      }
    });

    socket.on("timeout", () => {
      if (!done) {
        done = true;
        socket.destroy();
        resolve({ ok: false, error: "Tempo limite esgotado" });
      }
    });
  });
}

// ============================================================
// 3. MOTOR DE LATÊNCIA REAL, JITTER RFC 3550 & PACKET LOSS
// ============================================================

/**
 * Faz o parse da saída do ping.exe em múltiplos idiomas (PT-BR/EN/DE/FR),
 * tratando <1ms como 1ms e calculando pacotes perdidos sem depender de
 * texto acentuado em codepage CP850.
 */
function parsePingOutput(stdout, expectedCount = 4) {
  const text = String(stdout || "");
  const lines = text.split(/\r?\n/);
  const samples = [];
  const rttRegex = /(?:tempo|time|zeit|temps)([=<])\s*(\d+(?:[.,]\d+)?)\s*ms/i;

  for (const line of lines) {
    const match = line.match(rttRegex);
    if (match) {
      const op = match[1];
      const val = parseFloat(match[2].replace(",", "."));
      if (Number.isFinite(val)) {
        const rtt = op === "<" && val <= 1 ? 1 : Math.max(1, Math.round(val));
        samples.push(rtt);
      }
    }
  }

  const count = Math.max(0, Number(expectedCount) || 0);
  const lostPackets = Math.max(0, count - samples.length);
  return { samples, lostPackets };
}

function computeRfc3550Jitter(samples) {
  if (!Array.isArray(samples) || samples.length <= 1) return 0;
  let diffSum = 0;
  for (let i = 0; i < samples.length - 1; i++) {
    diffSum += Math.abs(samples[i + 1] - samples[i]);
  }
  return Math.round((diffSum / (samples.length - 1)) * 10) / 10;
}

async function measureTargetLatency(targetHost, sampleCount = 6, timeoutMs = 1200, targetPort = 443) {
  const cleanHost = sanitizeTargetHost(targetHost);
  if (!cleanHost) return { ok: false, error: "Destino inválido para teste de latência." };

  const startTime = Date.now();
  let samples = [];
  let lostPackets = 0;
  let testMethod = "ICMP";

  // Tentativa 1: Sondagem ICMP nativa via ping.exe
  try {
    const { stdout } = await execFileAsync(
      "ping.exe",
      ["-n", String(sampleCount), "-w", String(timeoutMs), cleanHost],
      { windowsHide: true, timeout: (sampleCount * timeoutMs) + 4000 }
    );
    const parsed = parsePingOutput(stdout, sampleCount);
    samples = parsed.samples;
    lostPackets = parsed.lostPackets;
  } catch (err) {
    // Mesmo se ping.exe retornar exit code != 0 (ex: perda parcial), aproveita stdout se houver
    const parsed = parsePingOutput(err?.stdout || "", sampleCount);
    samples = parsed.samples;
    lostPackets = parsed.lostPackets;
  }

  // Fallback Automático: Se ICMP não retornou amostras válidas (100% de perda ou bloqueio de firewall)
  if (samples.length === 0) {
    testMethod = `TCP (Porta ${targetPort})`;
    lostPackets = 0;
    samples = [];

    for (let i = 0; i < sampleCount; i++) {
      const res = await pingTcpSample(cleanHost, targetPort, timeoutMs);
      if (res.ok) {
        samples.push(res.rtt);
      } else {
        lostPackets += 1;
      }
    }
  }

  const totalSent = samples.length + lostPackets || sampleCount;
  const lossPercent = totalSent > 0 ? Math.round((lostPackets / totalSent) * 100) : (samples.length > 0 ? 0 : 100);

  if (samples.length === 0) {
    const errResult = {
      ok: false,
      targetHost: cleanHost,
      samples: [],
      minRtt: 0,
      avgRtt: 0,
      medianRtt: 0,
      maxRtt: 0,
      jitter: 0,
      lossPercent: 100,
      sentPackets: totalSent,
      receivedPackets: 0,
      lostPackets: totalSent,
      error: "Destino inalcançável (sem resposta tanto via ICMP quanto TCP Socket).",
      timestamp: new Date().toLocaleTimeString(),
      method: testMethod
    };
    writeRoutingAuditLog({
      timestamp: new Date().toISOString(),
      type: "latency_test",
      target: cleanHost,
      status: 0,
      avgRtt: 0,
      jitter: 0,
      lossPercent: 100,
      message: errResult.error
    });
    return errResult;
  }

  const sorted = [...samples].sort((a, b) => a - b);
  const minRtt = sorted[0];
  const maxRtt = sorted[sorted.length - 1];
  const avgRtt = Math.round(samples.reduce((a, b) => a + b, 0) / samples.length);
  const medianRtt = sorted[Math.floor(sorted.length / 2)];

  // Cálculo de Jitter RFC 3550: média dos desvios absolutos entre amostras sucessivas
  let jitter = 0;
  if (samples.length > 1) {
    let diffSum = 0;
    for (let i = 0; i < samples.length - 1; i++) {
      diffSum += Math.abs(samples[i + 1] - samples[i]);
    }
    jitter = Math.round((diffSum / (samples.length - 1)) * 10) / 10;
  }

  // Classificação qualitativa da rota
  let routeQuality = "Ótima / Estável";
  let qualityColor = "text-emerald-400";
  if (lossPercent > 5 || avgRtt > 120 || jitter > 15) {
    routeQuality = "Instável / Atenção";
    qualityColor = "text-rose-400";
  } else if (lossPercent > 0 || avgRtt > 60 || jitter > 6) {
    routeQuality = "Regular";
    qualityColor = "text-amber-400";
  }

  const finalResult = {
    ok: true,
    targetHost: cleanHost,
    samples,
    minRtt,
    avgRtt,
    medianRtt,
    maxRtt,
    jitter,
    lossPercent,
    sentPackets: totalSent,
    receivedPackets: samples.length,
    lostPackets,
    routeQuality,
    qualityColor,
    durationMs: Date.now() - startTime,
    timestamp: new Date().toLocaleTimeString(),
    method: testMethod,
    note: testMethod.startsWith("TCP")
      ? "Destino protegido contra ICMP. Medição via handshake TCP real."
      : "Latência medida diretamente via subsistema ICMP do Windows."
  };

  writeRoutingAuditLog({
    timestamp: new Date().toISOString(),
    type: "latency_test",
    target: cleanHost,
    status: 1,
    avgRtt,
    jitter,
    lossPercent,
    message: `${routeQuality} (${avgRtt}ms, Jitter: ${jitter}ms)`
  });

  return finalResult;
}

// ============================================================
// 4. BENCHMARK COMPARATIVO REAL (DESTINO vs REFERÊNCIA DE REDE)
// Sem simulação matemática ou números sintéticos.
// ============================================================
async function benchmarkMultiRoutes(targetHost, targetPort = 443) {
  const cleanHost = sanitizeTargetHost(targetHost);
  if (!cleanHost) return { ok: false, error: "Destino inválido para benchmark." };

  const sampleCount = 6;
  const timeoutMs = 1200;

  // 1. Medição real na rota direta para o destino informado
  const directTest = await measureTargetLatency(cleanHost, sampleCount, timeoutMs, targetPort);
  if (!directTest.ok) {
    return { ok: false, error: directTest.error || "Destino inacessível para benchmark." };
  }

  // 2. Medições reais paralelas de referência (Cloudflare 1.1.1.1 e Google 8.8.8.8) para isolar se há jitter/perda no ISP local
  const [cfRef, googleRef] = await Promise.all([
    measureTargetLatency("1.1.1.1", 4, 1000, 443),
    measureTargetLatency("8.8.8.8", 4, 1000, 443),
  ]);

  const refCandidates = [cfRef, googleRef].filter((r) => r && r.ok);
  const bestRef = refCandidates.sort((a, b) => a.avgRtt - b.avgRtt)[0] || null;

  const ispHasJitter = bestRef ? bestRef.jitter > 6 || bestRef.lossPercent > 0 : false;
  const recommendation = ispHasJitter
    ? `Oscilação detectada já no backbone local (ref ${bestRef.targetHost}: ${bestRef.avgRtt}ms, jitter ${bestRef.jitter}ms). Verifique cabo Ethernet, QoS do roteador e tráfego paralelo.`
    : directTest.jitter > 8 || directTest.lossPercent > 0
      ? `Sua conexão local está limpa, mas a rota até ${cleanHost} apresentou jitter de ${directTest.jitter}ms (${directTest.lossPercent}% perda).`
      : `Sua rota direta até ${cleanHost} está estável (${directTest.avgRtt}ms, jitter ${directTest.jitter}ms, ${directTest.lossPercent}% perda).`;

  const result = {
    ok: true,
    targetHost: cleanHost,
    timestamp: new Date().toLocaleTimeString(),
    isRealMeasurement: true,
    routes: {
      direct: {
        name: `Rota Direta (${cleanHost})`,
        type: directTest.method || "ICMP/TCP Real",
        avgRtt: directTest.avgRtt,
        minRtt: directTest.minRtt,
        maxRtt: directTest.maxRtt,
        jitter: directTest.jitter,
        lossPercent: directTest.lossPercent,
        samples: directTest.samples,
        badge: "Medição Real",
      },
      reference: bestRef
        ? {
            name: `Referência Backbone (${bestRef.targetHost})`,
            type: bestRef.method || "ICMP/TCP Real",
            avgRtt: bestRef.avgRtt,
            minRtt: bestRef.minRtt,
            maxRtt: bestRef.maxRtt,
            jitter: bestRef.jitter,
            lossPercent: bestRef.lossPercent,
            samples: bestRef.samples,
            badge: "Baseline Rede",
          }
        : null,
    },
    recommendation,
  };

  writeRoutingAuditLog({
    timestamp: new Date().toISOString(),
    type: "multi_benchmark",
    target: cleanHost,
    status: 1,
    avgRtt: directTest.avgRtt,
    jitter: directTest.jitter,
    lossPercent: directTest.lossPercent,
    message: `Benchmark Real: ${cleanHost}=${directTest.avgRtt}ms (Jitter ${directTest.jitter}ms)${bestRef ? ` | Ref ${bestRef.targetHost}=${bestRef.avgRtt}ms` : ""}`,
  });

  return result;
}

// ============================================================
// 5. DIAGNÓSTICO DE MTU IDEAL SEM FRAGMENTAÇÃO & BUFFERBLOAT
// ============================================================
async function testNetworkHealth(targetHost = "1.1.1.1") {
  const cleanHost = sanitizeTargetHost(targetHost || "1.1.1.1");
  if (!cleanHost) {
    return { ok: false, error: "Host inválido para diagnóstico de MTU e Bufferbloat." };
  }

  const payloadSizes = [1472, 1464, 1452, 1440, 1420, 1400];
  let optimalPayload = null;
  let optimalMtu = null;
  let mtuType = "Não detectado";
  let hasFragmentationAt1500 = false;

  for (const size of payloadSizes) {
    let out = "";
    try {
      const res = await execFileAsync("ping.exe", ["-f", "-l", String(size), "-n", "1", "-w", "1000", cleanHost], {
        windowsHide: true,
        timeout: 3000,
      });
      out = String(res.stdout || "");
    } catch (err) {
      // ping.exe retorna exit code 1 quando ocorre fragmentação; inspeciona stdout capturado
      out = String(err?.stdout || "");
    }

    const hasReply = /TTL=\d+/i.test(out) && /(?:tempo|time|\w+)\s*[=<]\s*\d+/i.test(out);
    if (hasReply) {
      optimalPayload = size;
      optimalMtu = size + 28;
      if (size === 1472) {
        mtuType = "Ethernet Standard (1500 MTU)";
        hasFragmentationAt1500 = false;
      } else if (size === 1464) {
        mtuType = "Fibra Óptica PPPoE (1492 MTU)";
        hasFragmentationAt1500 = true;
      } else {
        mtuType = `Conexão Otimizada (${optimalMtu} MTU)`;
        hasFragmentationAt1500 = true;
      }
      break;
    } else if (size === 1472) {
      hasFragmentationAt1500 = true;
    }
  }

  let idlePing = null;
  let loadedPing = null;

  try {
    const { stdout: idleOut } = await execFileAsync("ping.exe", ["-n", "3", "-w", "800", cleanHost], {
      windowsHide: true,
      timeout: 4500,
    });
    const idleParsed = parsePingOutput(idleOut, 3);
    if (idleParsed.samples.length > 0) {
      idlePing = Math.round(idleParsed.samples.reduce((a, b) => a + b, 0) / idleParsed.samples.length);
    }

    const loadSize = optimalPayload || 1400;
    const { stdout: loadOut } = await execFileAsync("ping.exe", ["-n", "4", "-l", String(loadSize), "-w", "1000", cleanHost], {
      windowsHide: true,
      timeout: 6000,
    });
    const loadParsed = parsePingOutput(loadOut, 4);
    if (loadParsed.samples.length > 0) {
      loadedPing = Math.round(loadParsed.samples.reduce((a, b) => a + b, 0) / loadParsed.samples.length);
    }
  } catch (_) {}

  if (idlePing === null || loadedPing === null) {
    return {
      ok: false,
      targetHost: cleanHost,
      error: "Não foi possível obter respostas ICMP reais do destino para medir MTU/Bufferbloat.",
    };
  }

  const bloatDelta = Math.max(0, loadedPing - idlePing);
  let bloatGrade = "A+ (Excelente)";
  let bloatColor = "text-emerald-400";
  let bloatDesc = "Roteador não acumula filas de buffer. Tempo de resposta limpo mesmo em download.";

  if (bloatDelta > 30) {
    bloatGrade = "D (Bufferbloat Alto)";
    bloatColor = "text-rose-400";
    bloatDesc = "O modem/roteador retém pacotes em fila quando outros dispositivos usam a rede, gerando picos de lag repentinos na partida.";
  } else if (bloatDelta > 15) {
    bloatGrade = "B (Bufferbloat Médio)";
    bloatColor = "text-amber-400";
    bloatDesc = "Variação moderada de latência sob carga de rede.";
  } else if (bloatDelta > 5) {
    bloatGrade = "A (Muito Bom)";
    bloatColor = "text-emerald-300";
    bloatDesc = "Buffer bem gerenciado com oscilação quase imperceptível.";
  }

  const computedPayload = optimalMtu ? Math.max(1280, optimalMtu - 28) : null;
  const result = {
    ok: true,
    targetHost: cleanHost,
    timestamp: new Date().toLocaleTimeString(),
    mtu: {
      optimalMtu,
      optimalPayload,
      mtuType,
      hasFragmentationAt1500,
      recommendation: !optimalMtu
        ? "Não foi possível detectar o MTU exato sem fragmentação neste destino."
        : hasFragmentationAt1500
          ? `Sua conexão fragmenta pacotes de 1500 bytes. O MTU ideal sem fragmentação é ${optimalMtu} (${computedPayload} + 28 bytes de cabeçalho). Otimizar o MTU evita que cada pacote de jogo seja dividido em dois.`
          : "Sua conexão suporta o padrão Ethernet de 1500 MTU sem fragmentação de pacotes."
    },
    bufferbloat: {
      idlePing,
      loadedPing,
      bloatDelta,
      bloatGrade,
      bloatColor,
      bloatDesc
    }
  };

  writeRoutingAuditLog({
    timestamp: new Date().toISOString(),
    type: "mtu_diagnostic",
    target: cleanHost,
    status: 1,
    avgRtt: idlePing,
    jitter: bloatDelta,
    lossPercent: 0,
    message: `MTU Ideal=${optimalMtu} (${mtuType}) | Bufferbloat Grade=${bloatGrade} (+${bloatDelta}ms)`
  });

  return result;
}

// ============================================================
// 6. TRACEROUTE NATIVO COM STREAMING, PARSER ROBUSTO E REVERSE DNS
// ============================================================
function killProcessTree(pid) {
  if (!pid) return;
  try {
    execFile("taskkill.exe", ["/PID", String(pid), "/T", "/F"], { windowsHide: true }, () => {});
  } catch (_) {}
}

function isPrivateIp(ip) {
  if (!ip) return false;
  if (ip.startsWith("10.") || ip.startsWith("192.168.") || ip.startsWith("127.") || ip.startsWith("169.254.")) return true;
  if (/^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(ip)) return true;
  if (ip.toLowerCase().startsWith("fe80:") || ip.toLowerCase().startsWith("fc00:") || ip.toLowerCase().startsWith("fd00:")) return true;
  return false;
}

function extractIpFromRest(rest) {
  const cleaned = rest.replace(/(?:<\s*[0-9]+|[0-9]+)\s*ms|\*/gi, " ").trim();
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  for (let i = tokens.length - 1; i >= 0; i--) {
    const candidate = tokens[i].replace(/[\[\]]/g, "");
    if (net.isIP(candidate)) return candidate;
  }
  return null;
}

async function resolveReverseDns(ip, timeoutMs = 800) {
  if (!ip || !net.isIP(ip) || isPrivateIp(ip)) return null;
  try {
    const lookupPromise = dns.reverse(ip);
    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error("Timeout")), timeoutMs)
    );
    const hostnames = await Promise.race([lookupPromise, timeoutPromise]);
    return Array.isArray(hostnames) && hostnames.length > 0 ? hostnames[0] : null;
  } catch (_) {
    return null;
  }
}

function analyzeRouteBottlenecks(hops, targetHost) {
  if (!hops || hops.length === 0) {
    return {
      assessment: "Nenhum salto registrado na rota.",
      confidence: "Baixa",
      bottlenecks: [],
      observations: []
    };
  }

  const answered = hops.filter((h) => h.avgMs !== null && typeof h.avgMs === "number");
  const unansweredHops = hops.filter((h) => h.state === "SEM_RESPOSTA");
  const bottlenecks = [];
  const observations = [];

  let prevAvg = null;
  for (let i = 0; i < hops.length; i++) {
    const hop = hops[i];
    if (hop.avgMs !== null) {
      if (prevAvg !== null) {
        const delta = hop.avgMs - prevAvg;
        if (delta >= 30 && (hop.avgMs / Math.max(1, prevAvg)) >= 2.0) {
          bottlenecks.push({
            hop: hop.hop,
            ip: hop.ip,
            hostname: hop.hostname,
            deltaMs: delta,
            currentMs: hop.avgMs,
            prevMs: prevAvg,
            description: `Salto ${hop.hop}: Aumento de +${delta}ms em relação ao salto anterior (${prevAvg}ms → ${hop.avgMs}ms).`
          });
        }
      }
      prevAvg = hop.avgMs;
    }
  }

  if (unansweredHops.length > 0) {
    observations.push(
      `${unansweredHops.length} nó(s) não responderam requisições ICMP (* * *). Isso é um comportamento normal de roteadores de trânsito configurados para descartar pacotes de diagnóstico, sem afetar conexões de jogos e transferências reais.`
    );
  }

  const firstHop = hops[0];
  if (firstHop && firstHop.avgMs !== null && firstHop.avgMs > 10) {
    observations.push(
      `A latência até o gateway local (primeiro salto) está em ${firstHop.avgMs}ms. O ideal para conexões cabeadas é <2ms e Wi-Fi <5ms.`
    );
  }

  const lastHop = hops[hops.length - 1];
  let assessment = "Rota estável e sem gargalos anormais de trânsito.";
  let confidence = "Alta";

  if (bottlenecks.length > 0) {
    const primary = bottlenecks[0];
    assessment = `Ponto de latência identificado no Salto ${primary.hop} (+${primary.deltaMs}ms).`;
    observations.push(
      `Possível ponto de troca de tráfego interurbano ou internacional no salto ${primary.hop} (${primary.ip || primary.hostname || "IP anônimo"}).`
    );
  } else if (lastHop && lastHop.avgMs !== null && lastHop.avgMs < 35) {
    assessment = `Rota excelente para jogos competitivos (latência final de ~${lastHop.avgMs}ms).`;
  }

  return {
    assessment,
    confidence,
    bottlenecks,
    observations,
    totalHops: hops.length,
    answeredHops: answered.length,
    unansweredHops: unansweredHops.length,
    finalLatencyMs: lastHop?.avgMs ?? null
  };
}

async function runTraceroute(targetHost, options = {}, onHopUpdate) {
  const cleanHost = sanitizeTargetHost(targetHost);
  if (!cleanHost) {
    return { ok: false, error: "Host de destino inválido ou não especificado." };
  }

  const startTime = Date.now();
  const maxHops = Math.min(30, Math.max(6, Number(options.maxHops || 18)));
  const timeoutMs = Math.min(1000, Math.max(300, Number(options.timeoutMs || 650)));
  const traceId = `trace_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

  let targetIp = null;
  let ipFamily = "IPv4";

  if (net.isIP(cleanHost)) {
    targetIp = cleanHost;
    ipFamily = net.isIP(cleanHost) === 6 ? "IPv6" : "IPv4";
  } else {
    try {
      const lookupRes = await dns.lookup(cleanHost);
      targetIp = lookupRes.address;
      ipFamily = lookupRes.family === 6 ? "IPv6" : "IPv4";
    } catch (_dnsErr) {
      if (options.defaultIp && net.isIP(options.defaultIp)) {
        targetIp = options.defaultIp;
        ipFamily = net.isIP(options.defaultIp) === 6 ? "IPv6" : "IPv4";
      } else {
        return {
          ok: false,
          error: `Não foi possível resolver o domínio "${cleanHost}" via DNS. Verifique o endereço ou sua conexão.`,
        };
      }
    }
  }

  // Interrompe qualquer traceroute anterior pendente mantendo a entrada até o evento 'close'
  for (const [, entry] of activeTraceroutes.entries()) {
    entry.canceled = true;
    if (entry.child?.pid) killProcessTree(entry.child.pid);
  }

  return new Promise((resolve) => {
    const hops = [];
    let child = null;
    let isCanceled = false;
    let overallTimer = null;
    let settled = false;

    const traceEntry = {
      child: null,
      canceled: false,
      startTime,
      target: cleanHost,
      targetIp: targetIp || cleanHost,
      ipFamily,
      interfaceName: options.adapter || "Automático"
    };
    activeTraceroutes.set(traceId, traceEntry);

    const tracertArgs = ["-d", "-h", String(maxHops), "-w", String(timeoutMs)];
    if (ipFamily === "IPv4") tracertArgs.push("-4");
    else if (ipFamily === "IPv6") tracertArgs.push("-6");
    tracertArgs.push(targetIp || cleanHost);

    try {
      child = spawn("tracert.exe", tracertArgs, { windowsHide: true });
      traceEntry.child = child;
      const overallTimeoutMs = (maxHops * timeoutMs * 3) + 8000;
      overallTimer = setTimeout(() => {
        traceEntry.canceled = true;
        if (child?.pid) killProcessTree(child.pid);
      }, overallTimeoutMs);
    } catch (e) {
      activeTraceroutes.delete(traceId);
      return resolve({ ok: false, error: e?.message || "Não foi possível iniciar o comando tracert." });
    }

    let buffer = "";

    child.stdout.on("data", (data) => {
      buffer += data.toString();
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || "";

      for (const line of lines) {
        const trimmed = line.trim();
        const hopMatch = trimmed.match(/^([0-9]{1,2})\s+(.+)$/);
        if (hopMatch) {
          const hopNumber = parseInt(hopMatch[1], 10);
          const rest = hopMatch[2].trim();

          // Extração das 3 sondagens (probes)
          const probeRegex = /(<\s*[0-9]+|[0-9]+)\s*ms|\*/gi;
          const probes = [];
          let pm;
          while ((pm = probeRegex.exec(rest)) !== null && probes.length < 3) {
            if (pm[0] === "*") {
              probes.push(null);
            } else {
              const num = parseInt(pm[1].replace(/<|\s/g, ""), 10);
              probes.push(isNaN(num) ? 1 : Math.max(1, num));
            }
          }

          const rtt1 = probes[0] ?? null;
          const rtt2 = probes[1] ?? null;
          const rtt3 = probes[2] ?? null;

          const validProbes = [rtt1, rtt2, rtt3].filter((p) => typeof p === "number");
          const avgMs = validProbes.length > 0
            ? Math.round(validProbes.reduce((a, b) => a + b, 0) / validProbes.length)
            : null;

          const ip = extractIpFromRest(rest);
          const answeredCount = validProbes.length;

          // Estado do Salto conforme especificação
          let state = "SEM_RESPOSTA";
          if (answeredCount === 3) state = "RESPONDENDO";
          else if (answeredCount > 0) state = "RESPOSTA_PARCIAL";
          else state = "SEM_RESPOSTA";

          const isDestination = Boolean(ip && targetIp && (ip === targetIp || ip === cleanHost));
          if (isDestination && answeredCount > 0) {
            state = "DESTINO_ALCANCADO";
          }

          let label = "Salto de Rota";
          if (hopNumber === 1 && isPrivateIp(ip)) {
            label = "Gateway Local (Roteador Residencial / Comercial)";
          } else if (hopNumber === 2 && isPrivateIp(ip)) {
            label = "Sub-rede Local / CGNAT Provedor";
          } else if (isDestination) {
            label = "Servidor de Destino";
          } else if (isPrivateIp(ip)) {
            label = "Rede Privada Interna";
          } else if (state === "SEM_RESPOSTA") {
            label = "Filtro ICMP (Política do Roteador)";
          } else {
            label = "Roteador de Trânsito (Backbone / ISP)";
          }

          const hopData = {
            traceId,
            hop: hopNumber,
            rtt1,
            rtt2,
            rtt3,
            avgMs,
            ip,
            hostname: null,
            state,
            label,
            isPrivate: isPrivateIp(ip),
            isDestination,
            isTimedOut: answeredCount === 0
          };

          hops.push(hopData);

          if (typeof onHopUpdate === "function") {
            onHopUpdate(traceId, { ...hopData });
          }

          // Resolução reversa não bloqueante
          if (ip && !isPrivateIp(ip)) {
            resolveReverseDns(ip, 800).then((hostname) => {
              if (hostname) {
                hopData.hostname = hostname;
                if (typeof onHopUpdate === "function") {
                  onHopUpdate(traceId, { ...hopData });
                }
              }
            }).catch(() => {});
          }
        }
      }
    });

    child.on("close", (exitCode) => {
      if (overallTimer) clearTimeout(overallTimer);
      if (settled) return;
      settled = true;
      const entry = activeTraceroutes.get(traceId);
      isCanceled = Boolean(entry?.canceled);
      activeTraceroutes.delete(traceId);

      const durationMs = Date.now() - startTime;
      const totalHops = hops.length;
      const answeredHops = hops.filter((h) => h.state !== "SEM_RESPOSTA").length;
      const unansweredHops = hops.filter((h) => h.state === "SEM_RESPOSTA").length;
      const lastHop = hops[hops.length - 1];
      const finalLatencyMs = lastHop?.avgMs ?? null;
      const analysis = analyzeRouteBottlenecks(hops, cleanHost);

      if (isCanceled) {
        writeRoutingAuditLog({
          timestamp: new Date().toISOString(),
          type: "TRACEROUTE",
          target: cleanHost,
          status: "—",
          ipFamily,
          interface: options.adapter || "Automático",
          totalHops,
          answeredHops,
          unansweredHops,
          durationMs,
          exitCode: exitCode ?? -1,
          failureReason: "Cancelado pelo usuário",
          message: "Traceroute interrompido voluntariamente pelo usuário."
        });

        return resolve({
          ok: true,
          traceId,
          canceled: true,
          targetHost: cleanHost,
          targetIp,
          ipFamily,
          hops,
          totalHops,
          answeredHops,
          unansweredHops,
          finalLatencyMs,
          analysis
        });
      }

      const auditStatus = totalHops > 0 ? "1" : "0";
      writeRoutingAuditLog({
        timestamp: new Date().toISOString(),
        type: "TRACEROUTE",
        target: cleanHost,
        status: auditStatus,
        ipFamily,
        interface: options.adapter || "Automático",
        totalHops,
        answeredHops,
        unansweredHops,
        durationMs,
        exitCode: exitCode ?? 0,
        failureReason: totalHops > 0 ? null : "Nenhum salto respondido ou detectado",
        message: totalHops > 0 ? "Mapeamento de rota concluído com sucesso." : "Falha na detecção de rota."
      });

      resolve({
        ok: true,
        traceId,
        canceled: false,
        targetHost: cleanHost,
        targetIp,
        ipFamily,
        hops,
        totalHops,
        answeredHops,
        unansweredHops,
        finalLatencyMs,
        analysis
      });
    });

    child.on("error", (err) => {
      if (overallTimer) clearTimeout(overallTimer);
      if (settled) return;
      settled = true;
      activeTraceroutes.delete(traceId);
      writeRoutingAuditLog({
        timestamp: new Date().toISOString(),
        type: "TRACEROUTE",
        target: cleanHost,
        status: "0",
        ipFamily,
        totalHops: hops.length,
        answeredHops: hops.filter((h) => h.state !== "SEM_RESPOSTA").length,
        unansweredHops: hops.filter((h) => h.state === "SEM_RESPOSTA").length,
        durationMs: Date.now() - startTime,
        exitCode: -1,
        failureReason: err?.message || "Erro no processo tracert.exe",
        message: "Erro de execução de processo"
      });

      resolve({
        ok: false,
        error: err?.message || "Erro durante o rastreamento de nós.",
        hops
      });
    });
  });
}

// ============================================================
// 6.5. SONDAGEM REGIONAL DE PoPs, PING UNITÁRIO E BUFFERBLOAT SOB CARGA
// ============================================================

function calculateBufferbloatGrade(worstDeltaMs) {
  const delta = Math.max(0, Number(worstDeltaMs) || 0);
  if (delta <= 5) return "A+";
  if (delta <= 15) return "A";
  if (delta <= 30) return "B";
  if (delta <= 60) return "C";
  if (delta <= 200) return "D";
  return "F";
}

function classifyPopQuality(avgMs, jitterMs, lossPercent, sampleCount) {
  if (sampleCount === 0 || lossPercent >= 50) return "Instável";
  if (avgMs <= 45 && jitterMs <= 5 && lossPercent === 0) return "Excelente";
  if (avgMs <= 100 && jitterMs <= 15 && lossPercent <= 25) return "Boa";
  if (avgMs <= 180) return "Moderada";
  return "Instável";
}

async function probeSinglePop(popTarget) {
  const sampleCount = 4;
  const samples = [];

  for (let i = 0; i < sampleCount; i++) {
    const res = await pingTcpSample(popTarget.host, popTarget.port, 1200);
    if (res.ok) {
      samples.push(res.rtt);
    }
  }

  if (samples.length === 0) {
    // Fallback ICMP rápido caso o host bloqueie a porta TCP especificada
    try {
      const { stdout } = await execFileAsync("ping.exe", ["-n", String(sampleCount), "-w", "1000", popTarget.host], {
        windowsHide: true,
        timeout: 6000,
      });
      const parsed = parsePingOutput(stdout, sampleCount);
      samples.push(...parsed.samples);
    } catch (err) {
      const parsed = parsePingOutput(err?.stdout || "", sampleCount);
      samples.push(...parsed.samples);
    }
  }

  const lostPackets = Math.max(0, sampleCount - samples.length);
  const lossPercent = Math.round((lostPackets / sampleCount) * 100);

  if (samples.length === 0) {
    return {
      ...popTarget,
      avgMs: null,
      minMs: null,
      maxMs: null,
      jitterMs: 0,
      lossPercent: 100,
      status: "offline",
      quality: "Instável",
      samples: [],
    };
  }

  const sorted = [...samples].sort((a, b) => a - b);
  const avgMs = Math.round(samples.reduce((a, b) => a + b, 0) / samples.length);
  const minMs = sorted[0];
  const maxMs = sorted[sorted.length - 1];
  const jitterMs = computeRfc3550Jitter(samples);
  const status = lossPercent >= 25 || jitterMs > 30 ? "degraded" : "online";
  const quality = classifyPopQuality(avgMs, jitterMs, lossPercent, samples.length);

  return {
    ...popTarget,
    avgMs,
    minMs,
    maxMs,
    jitterMs,
    lossPercent,
    status,
    quality,
    samples,
  };
}

async function probeRegionalPops() {
  const pops = await Promise.all(REGIONAL_POP_TARGETS.map(probeSinglePop));
  const eligible = pops
    .filter((p) => p.avgMs !== null && p.lossPercent < 50)
    .sort((a, b) => a.avgMs - b.avgMs);
  const bestPopId = eligible.length > 0 ? eligible[0].id : null;

  return {
    ok: true,
    pops,
    bestPopId,
    timestamp: new Date().toISOString(),
  };
}

async function pingOnce(rawHost, rawPort) {
  if (!isValidHost(rawHost)) {
    return { ok: false, error: "Host inválido para ping." };
  }
  const host = String(rawHost).trim();
  const port = parsePort(rawPort, 443);
  if (port === null) {
    return { ok: false, error: "Porta inválida (deve ser um inteiro entre 1 e 65535)." };
  }

  const tcpRes = await pingTcpSample(host, port, 1200);
  if (tcpRes.ok) {
    return {
      ok: true,
      host,
      port,
      rttMs: tcpRes.rtt,
      lost: false,
      method: "TCP",
      timestamp: new Date().toISOString(),
    };
  }

  // Fallback ICMP se TCP foi recusado ou expirou
  try {
    const cleanIcmpTarget = host.replace(/[\[\]]/g, "");
    const { stdout } = await execFileAsync("ping.exe", ["-n", "1", "-w", "1200", cleanIcmpTarget], {
      windowsHide: true,
      timeout: 3000,
    });
    const parsed = parsePingOutput(stdout, 1);
    if (parsed.samples.length > 0) {
      return {
        ok: true,
        host,
        port,
        rttMs: parsed.samples[0],
        lost: false,
        method: "ICMP",
        timestamp: new Date().toISOString(),
      };
    }
  } catch (err) {
    const parsed = parsePingOutput(err?.stdout || "", 1);
    if (parsed.samples.length > 0) {
      return {
        ok: true,
        host,
        port,
        rttMs: parsed.samples[0],
        lost: false,
        method: "ICMP",
        timestamp: new Date().toISOString(),
      };
    }
  }

  return {
    ok: true,
    host,
    port,
    rttMs: null,
    lost: true,
    method: "TCP+ICMP",
    timestamp: new Date().toISOString(),
  };
}

function sleepAbortable(ms, signal) {
  if (ms <= 0 || signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function computePercentile(sortedArr, p) {
  if (!sortedArr.length) return 0;
  const idx = Math.min(sortedArr.length - 1, Math.max(0, Math.ceil((p / 100) * sortedArr.length) - 1));
  return sortedArr[idx];
}

function computePhaseRttStats(samples) {
  if (!samples.length) return { avgMs: 0, p95Ms: 0, jitterMs: 0 };
  const sorted = [...samples].sort((a, b) => a - b);
  const avgMs = Math.round((samples.reduce((a, b) => a + b, 0) / samples.length) * 10) / 10;
  const p95Ms = computePercentile(sorted, 95);
  const jitterMs = computeRfc3550Jitter(samples);
  return { avgMs, p95Ms, jitterMs };
}

async function probeRttWindow(host, port, durationMs, signal, onProgress) {
  const samples = [];
  const startedAt = Date.now();
  const endTime = startedAt + durationMs;

  while (Date.now() < endTime && !signal.aborted) {
    const tickStart = Date.now();
    const res = await pingTcpSample(host, port, 900);
    if (signal.aborted) break;
    if (res.ok) {
      samples.push(res.rtt);
      if (typeof onProgress === "function") {
        const elapsedFraction = Math.min(1, (Date.now() - startedAt) / durationMs);
        onProgress(res.rtt, elapsedFraction);
      }
    }
    const elapsedTick = Date.now() - tickStart;
    const waitMs = Math.max(0, 220 - elapsedTick);
    const remaining = endTime - Date.now();
    if (remaining <= 0) break;
    await sleepAbortable(Math.min(waitMs, remaining), signal);
  }

  return samples;
}

function runDownloadLoadWindow(durationMs, signal) {
  return new Promise((resolve) => {
    const activeReqs = new Set();
    let totalBytes = 0;
    let settled = false;
    const startTime = Date.now();
    const endTime = startTime + durationMs;

    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(phaseTimer);
      signal?.removeEventListener("abort", onAbort);
      for (const req of activeReqs) {
        try { req.destroy(); } catch (_) {}
      }
      activeReqs.clear();
      const elapsedSec = Math.max(0.1, (Date.now() - startTime) / 1000);
      const mbps = Math.round(((totalBytes * 8) / (elapsedSec * 1_000_000)) * 10) / 10;
      resolve({ bytes: totalBytes, mbps });
    };

    const onAbort = () => finish();
    signal?.addEventListener("abort", onAbort, { once: true });
    const phaseTimer = setTimeout(finish, durationMs);

    const spawnStream = () => {
      if (settled || signal?.aborted || Date.now() >= endTime) return;
      try {
        const req = https.get(
          "https://speed.cloudflare.com/__down?bytes=25000000",
          { timeout: durationMs + 1000 },
          (res) => {
            res.on("data", (chunk) => {
              totalBytes += chunk.length;
            });
            res.on("end", () => {
              activeReqs.delete(req);
              if (!settled && !signal?.aborted && Date.now() < endTime) {
                spawnStream();
              }
            });
            res.on("error", () => {
              activeReqs.delete(req);
            });
          }
        );
        req.on("error", () => {
          activeReqs.delete(req);
        });
        req.on("timeout", () => {
          try { req.destroy(); } catch (_) {}
          activeReqs.delete(req);
        });
        activeReqs.add(req);
      } catch (_) {}
    };

    for (let i = 0; i < 3; i++) {
      spawnStream();
    }
  });
}

function runUploadLoadWindow(durationMs, signal) {
  return new Promise((resolve) => {
    const activeReqs = new Set();
    let totalBytes = 0;
    let settled = false;
    const startTime = Date.now();
    const endTime = startTime + durationMs;
    const chunk = Buffer.alloc(65536);
    const streamPayloadLimit = 10 * 1024 * 1024;

    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(phaseTimer);
      signal?.removeEventListener("abort", onAbort);
      for (const req of activeReqs) {
        try { req.destroy(); } catch (_) {}
      }
      activeReqs.clear();
      const elapsedSec = Math.max(0.1, (Date.now() - startTime) / 1000);
      const mbps = Math.round(((totalBytes * 8) / (elapsedSec * 1_000_000)) * 10) / 10;
      resolve({ bytes: totalBytes, mbps });
    };

    const onAbort = () => finish();
    signal?.addEventListener("abort", onAbort, { once: true });
    const phaseTimer = setTimeout(finish, durationMs);

    const spawnStream = () => {
      if (settled || signal?.aborted || Date.now() >= endTime) return;
      try {
        let sentInStream = 0;
        const req = https.request(
          "https://speed.cloudflare.com/__up",
          {
            method: "POST",
            timeout: durationMs + 1000,
            headers: {
              "Content-Type": "application/octet-stream",
              "Content-Length": String(streamPayloadLimit),
            },
          },
          (res) => {
            res.on("data", () => {});
            res.on("end", () => {
              activeReqs.delete(req);
              if (!settled && !signal?.aborted && Date.now() < endTime) {
                spawnStream();
              }
            });
            res.on("error", () => {
              activeReqs.delete(req);
            });
          }
        );

        req.on("error", () => {
          activeReqs.delete(req);
        });
        req.on("timeout", () => {
          try { req.destroy(); } catch (_) {}
          activeReqs.delete(req);
        });

        activeReqs.add(req);

        const pump = () => {
          while (!settled && !signal?.aborted && Date.now() < endTime && sentInStream < streamPayloadLimit) {
            const remaining = streamPayloadLimit - sentInStream;
            const slice = remaining >= chunk.length ? chunk : chunk.subarray(0, remaining);
            sentInStream += slice.length;
            const sliceLen = slice.length;
            let canContinue = false;
            try {
              canContinue = req.write(slice, (writeErr) => {
                if (!writeErr && !settled) {
                  totalBytes += sliceLen;
                }
              });
            } catch (_) {
              return;
            }
            if (!canContinue) {
              req.once("drain", pump);
              return;
            }
          }
          if (!settled && !signal?.aborted && sentInStream >= streamPayloadLimit) {
            try { req.end(); } catch (_) {}
          }
        };

        pump();
      } catch (_) {}
    };

    for (let i = 0; i < 2; i++) {
      spawnStream();
    }
  });
}

async function runBufferbloatTest(payload = {}, getWin, app, event) {
  const probeHost = sanitizeTargetHost(payload?.host || payload?.targetHost || "1.1.1.1");
  if (!probeHost) {
    return { ok: false, error: "Host de sonda inválido para o teste de Bufferbloat." };
  }
  const probePort = parsePort(payload?.port, 443);
  if (probePort === null) {
    return { ok: false, error: "Porta inválida para sonda de Bufferbloat." };
  }

  if (activeBufferbloatAbort) {
    try { activeBufferbloatAbort.abort(); } catch (_) {}
  }
  const controller = new AbortController();
  activeBufferbloatAbort = controller;
  const { signal } = controller;

  const emitProgress = (phase, percent, message, currentRttMs = null) => {
    const progressPayload = { phase, percent: Math.round(percent), message, currentRttMs };
    try {
      const win = typeof getWin === "function" ? getWin() : null;
      if (win && !win.isDestroyed() && win.webContents && !win.webContents.isDestroyed()) {
        win.webContents.send("routing:bufferbloat-progress", progressPayload);
        return;
      }
      if (event?.sender && !event.sender.isDestroyed()) {
        event.sender.send("routing:bufferbloat-progress", progressPayload);
      }
    } catch (_) {}
  };

  try {
    // Fase 1: Linha de Base (Idle ~2.8s)
    emitProgress("idle", 5, `Medindo latência base em repouso (${probeHost})...`, null);
    const idleSamples = await probeRttWindow(probeHost, probePort, 2800, signal, (rtt, frac) => {
      emitProgress("idle", 5 + frac * 25, "Medindo latência em repouso...", rtt);
    });
    if (signal.aborted) {
      return { ok: false, canceled: true, error: "Teste de Bufferbloat cancelado pelo usuário." };
    }
    if (idleSamples.length === 0) {
      return {
        ok: false,
        targetHost: probeHost,
        error: "Não foi possível obter amostras de latência em repouso para o destino.",
      };
    }
    const idleStats = computePhaseRttStats(idleSamples);

    // Fase 2: Carga de Download (~4.5s)
    emitProgress("download", 32, "Gerando carga real de Download (3 fluxos HTTPS)...", idleStats.avgMs);
    const [dlLoad, dlSamples] = await Promise.all([
      runDownloadLoadWindow(4500, signal),
      probeRttWindow(probeHost, probePort, 4500, signal, (rtt, frac) => {
        emitProgress("download", 32 + frac * 33, "Medindo latência sob carga de Download...", rtt);
      }),
    ]);
    if (signal.aborted) {
      return { ok: false, canceled: true, error: "Teste de Bufferbloat cancelado pelo usuário." };
    }
    const dlRttStats = dlSamples.length > 0 ? computePhaseRttStats(dlSamples) : { avgMs: idleStats.avgMs, jitterMs: 0 };
    const downloadDeltaMs = Math.max(0, Math.round((dlRttStats.avgMs - idleStats.avgMs) * 10) / 10);

    // Fase 3: Carga de Upload (~4.5s)
    emitProgress("upload", 66, "Gerando carga real de Upload (2 fluxos HTTPS)...", dlRttStats.avgMs);
    const [ulLoad, ulSamples] = await Promise.all([
      runUploadLoadWindow(4500, signal),
      probeRttWindow(probeHost, probePort, 4500, signal, (rtt, frac) => {
        emitProgress("upload", 66 + frac * 32, "Medindo latência sob carga de Upload...", rtt);
      }),
    ]);
    if (signal.aborted) {
      return { ok: false, canceled: true, error: "Teste de Bufferbloat cancelado pelo usuário." };
    }
    const ulRttStats = ulSamples.length > 0 ? computePhaseRttStats(ulSamples) : { avgMs: idleStats.avgMs, jitterMs: 0 };
    const uploadDeltaMs = Math.max(0, Math.round((ulRttStats.avgMs - idleStats.avgMs) * 10) / 10);

    const worstDeltaMs = Math.round(Math.max(downloadDeltaMs, uploadDeltaMs) * 10) / 10;
    const grade = calculateBufferbloatGrade(worstDeltaMs);

    let summary = "Sua rede mantém a latência controlada mesmo sob estresse de banda.";
    let recommendation = "Nenhuma alteração agressiva necessária; mantenha drivers de rede atualizados e priorize cabo Ethernet.";
    if (grade === "A+" || grade === "A") {
      summary = `Excelente controle de fila (nota ${grade}): variação máxima de +${worstDeltaMs}ms sob carga.`;
      recommendation = "Seu roteador/ISP gerencia bem o tráfego paralelo sem causar picos graves de ping.";
    } else if (grade === "B" || grade === "C") {
      summary = `Bufferbloat moderado (nota ${grade}): latência subiu +${worstDeltaMs}ms durante carga intensa.`;
      recommendation = "Ative SQM / QoS no roteador limitando a banda em ~85-90% e evite downloads pesados durante partidas.";
    } else {
      summary = `Bufferbloat severo (nota ${grade}): o ping disparou +${worstDeltaMs}ms sob carga de ${downloadDeltaMs >= uploadDeltaMs ? "Download" : "Upload"}.`;
      recommendation = "Configure Smart Queue Management (FQ_CODEL/CAKE) no roteador e utilize o Otimizador de Rede para priorizar seus jogos (DSCP/QoS).";
    }

    emitProgress("done", 100, `Diagnóstico concluído — Nota ${grade} (+${worstDeltaMs}ms)`, ulRttStats.avgMs);

    writeRoutingAuditLog({
      timestamp: new Date().toISOString(),
      type: "bufferbloat_advanced",
      target: probeHost,
      status: 1,
      avgRtt: idleStats.avgMs,
      jitter: worstDeltaMs,
      lossPercent: 0,
      message: `Bufferbloat Grade=${grade} (Idle=${idleStats.avgMs}ms, DL=+${downloadDeltaMs}ms @ ${dlLoad.mbps}Mbps, UL=+${uploadDeltaMs}ms @ ${ulLoad.mbps}Mbps)`,
    }, app);

    return {
      ok: true,
      targetHost: probeHost,
      idle: {
        idleAvgMs: idleStats.avgMs,
        idleP95Ms: idleStats.p95Ms,
        idleJitterMs: idleStats.jitterMs,
        avgMs: idleStats.avgMs,
        p95Ms: idleStats.p95Ms,
        jitterMs: idleStats.jitterMs,
      },
      download: {
        downloadMbps: dlLoad.mbps,
        downloadRttAvgMs: dlRttStats.avgMs,
        downloadDeltaMs,
        downloadJitterMs: dlRttStats.jitterMs,
        mbps: dlLoad.mbps,
        rttAvgMs: dlRttStats.avgMs,
        deltaMs: downloadDeltaMs,
        jitterMs: dlRttStats.jitterMs,
      },
      upload: {
        uploadMbps: ulLoad.mbps,
        uploadRttAvgMs: ulRttStats.avgMs,
        uploadDeltaMs,
        uploadJitterMs: ulRttStats.jitterMs,
        mbps: ulLoad.mbps,
        rttAvgMs: ulRttStats.avgMs,
        deltaMs: uploadDeltaMs,
        jitterMs: ulRttStats.jitterMs,
      },
      worstDeltaMs,
      grade,
      summary,
      recommendation,
    };
  } finally {
    if (activeBufferbloatAbort === controller) {
      activeBufferbloatAbort = null;
    }
  }
}

// ============================================================
// 7. REGISTRO DE IPC HANDLERS
// ============================================================
function registerSmartRoutingHandlers(ipcMain, app, getWin) {
  const resolvedApp = resolveElectronApp(app);
  if (resolvedApp) activeApp = resolvedApp;
  require("./gamePaths.cjs").registerGamePaths(ipcMain, resolvedApp, sanitizeTargetHost);

  // 1. Detecção de Jogos Rodando e Conexões Ativas da Partida
  ipcMain.handle("routing:detect-games", async (_e, payload) => {
    return detectRunningGames(Boolean(payload?.force));
  });

  // 2. Detecção Específica de Conexões da Partida por PID
  ipcMain.handle("routing:detect-connections", async (_e, payload) => {
    const pid = payload?.pid;
    if (!pid) return { ok: false, error: "PID do jogo não informado." };
    const conn = await detectGameActiveConnection(pid);
    return { ok: true, connection: conn };
  });

  // 3. Medição de Latência Direta e Jitter
  ipcMain.handle("routing:test-target", async (_e, payload) => {
    const host = payload?.host;
    const rawCount = payload?.count ?? payload?.samples ?? 6;
    const count = Math.min(10, Math.max(3, Number(rawCount) || 6));
    const port = parsePort(payload?.port, 443) ?? 443;
    return measureTargetLatency(host, count, 1200, port);
  });

  // 3.1 Sondagem Real dos 5 PoPs Regionais (FREE)
  ipcMain.handle("routing:probe-pops", async () => {
    return probeRegionalPops();
  });

  // 3.2 Ping Unitário Rápido TCP/ICMP (FREE)
  ipcMain.handle("routing:ping-once", async (_e, payload) => {
    return pingOnce(payload?.host, payload?.port);
  });

  // 4. Benchmark Comparativo Multi-Path
  ipcMain.handle("routing:benchmark-multi", async (_e, payload) => {
    if (checkEntitlement) {
      const ent = checkEntitlement("network.multi_path_benchmark", resolvedApp);
      if (!ent.allowed) {
        return {
          ok: false,
          status: 0,
          vipRequired: true,
          entitlement: "network.multi_path_benchmark",
          error: ent.message || "Recurso exclusivo para assinantes VIP.",
          benefit: ent.benefit
        };
      }
    }
    const host = payload?.host;
    const port = parsePort(payload?.port, 443) ?? 443;
    return benchmarkMultiRoutes(host, port);
  });

  // 5. Diagnóstico de MTU Ideal e Bufferbloat Básico
  ipcMain.handle("routing:test-mtu", async (_e, payload) => {
    if (checkEntitlement) {
      const ent = checkEntitlement("network.mtu_advanced", resolvedApp);
      if (!ent.allowed) {
        return {
          ok: false,
          status: 0,
          vipRequired: true,
          entitlement: "network.mtu_advanced",
          error: ent.message || "Recurso exclusivo para assinantes VIP.",
          benefit: ent.benefit
        };
      }
    }
    const host = payload?.host || "1.1.1.1";
    return testNetworkHealth(host);
  });

  // 5.1 Teste Avançado de Bufferbloat sob Carga Real (VIP)
  ipcMain.handle("routing:bufferbloat-test", async (event, payload = {}) => {
    if (checkEntitlement) {
      const ent = checkEntitlement("network.bufferbloat_advanced", resolvedApp);
      if (!ent.allowed) {
        return {
          ok: false,
          status: 0,
          vipRequired: true,
          entitlement: "network.bufferbloat_advanced",
          error: ent.message || "Diagnóstico de Bufferbloat sob carga é exclusivo para assinantes VIP.",
          benefit: ent.benefit
        };
      }
    }
    return runBufferbloatTest(payload, getWin, resolvedApp, event);
  });

  // 5.2 Cancelar Teste de Bufferbloat
  ipcMain.handle("routing:cancel-bufferbloat", async () => {
    if (activeBufferbloatAbort) {
      try { activeBufferbloatAbort.abort(); } catch (_) {}
      activeBufferbloatAbort = null;
      return { ok: true, canceled: true };
    }
    return { ok: true, canceled: false };
  });

  // 6. Traceroute Nativo com Streaming de Saltos
  ipcMain.handle("routing:traceroute", async (event, payload) => {
    const host = payload?.host;
    if (!host) return { ok: false, error: "Host de destino não especificado." };

    return runTraceroute(host, payload, (traceId, hopData) => {
      try {
        if (!event.sender.isDestroyed()) {
          event.sender.send("routing:traceroute-hop", { traceId, hop: hopData, ...hopData });
        }
      } catch (_) {}
    });
  });

  // 7. Cancelar Traceroute
  ipcMain.handle("routing:cancel-traceroute", async (_e, payload) => {
    const traceId = payload?.traceId;
    let canceledAny = false;

    if (traceId && activeTraceroutes.has(traceId)) {
      try {
        const entry = activeTraceroutes.get(traceId);
        if (entry) {
          entry.canceled = true;
          if (entry.child?.pid) killProcessTree(entry.child.pid);
          canceledAny = true;
        }
      } catch (e) {
        console.warn("[Cancel Traceroute Warning]", e);
      }
    } else {
      for (const [, entry] of activeTraceroutes.entries()) {
        entry.canceled = true;
        if (entry.child?.pid) killProcessTree(entry.child.pid);
        canceledAny = true;
      }
    }
    return { ok: true, canceled: canceledAny, message: "Traceroute cancelado com sucesso." };
  });

  // 8. Catálogo de Nós de Relay (Transparência: infraestrutura em homologação)
  ipcMain.handle("routing:get-relays", async () => {
    return {
      ok: true,
      directModeActive: true,
      isHomologation: true,
      relays: PROPRIETARY_RELAYS_CATALOG.map((r) => ({
        ...r,
        status: "Em Implantação",
        isOnline: false,
        pingMs: null,
        jitterMs: null,
        lossPercent: null,
      })),
      info: "Infraestrutura em homologação para roteamento dedicado e túneis autenticados. Atualmente operando em Modo Direto nativo com otimizações TCP/IP do Windows."
    };
  });

  // 8.1 Teste de Relays (Transparência estrita: sem dados simulados)
  ipcMain.handle("routing:test-relays", async () => {
    return {
      ok: true,
      directModeActive: true,
      isHomologation: true,
      message: "Os servidores dedicados de relay estão em fase de homologação. Seu tráfego opera em Modo Direto pela operadora com otimizações no subsistema TCP/IP.",
      relays: PROPRIETARY_RELAYS_CATALOG.map((r) => ({
        ...r,
        status: "Em Implantação",
        isOnline: false,
        pingMs: null,
        jitterMs: null,
        lossPercent: null,
      })),
    };
  });

  // 8.2 Aplicação de Relays (Transparência: infraestrutura em implantação — sem conexão simulada)
  ipcMain.handle("routing:apply-relay-routing", async (_e, payload = {}) => {
    if (checkEntitlement) {
      const ent = checkEntitlement("network.relay_connection", resolvedApp);
      if (!ent.allowed) {
        return {
          ok: false,
          status: 0,
          vipRequired: true,
          entitlement: "network.relay_connection",
          error: ent.message || "Acesso à Rede de Relays Privada exclusivo para assinantes VIP.",
          benefit: ent.benefit
        };
      }
    }

    const relayId = payload?.relayId || "relay-sp-01";
    const relay = PROPRIETARY_RELAYS_CATALOG.find((r) => r.id === relayId) || PROPRIETARY_RELAYS_CATALOG[0];

    return {
      ok: false,
      status: "coming_soon",
      active: false,
      isHomologation: true,
      selectedRelay: relay,
      error: "Relays privados em implantação — nenhuma alteração foi aplicada no sistema.",
      message: "Relays privados em implantação — utilize o Benchmark, MTU e Traceroute em Modo Direto.",
    };
  });

  // 8.3 Consulta de Status do Roteamento
  ipcMain.handle("routing:get-relay-status", async () => {
    return {
      ok: true,
      isHomologation: true,
      state: {
        active: false,
        mode: "direct",
        relayId: null,
        relayName: null,
      }
    };
  });

  // 8.4 Desativação de Roteamento Inteligente
  ipcMain.handle("routing:disable-relay-routing", async () => {
    try {
      const stateFile = path.join(getRoutingBackupDir(resolvedApp), "relay-routing-state.json");
      await fs.promises.unlink(stateFile).catch(() => {});
    } catch (_) {}

    return { ok: true, active: false, message: "Modo Direto padrão ativo." };
  });

  // 9. Histórico de Auditoria de Rotas
  ipcMain.handle("routing:get-audit-logs", async (_e, payload = {}) => {
    try {
      const limit = Math.min(100, Math.max(5, Number(payload?.limit || 50)));
      const jsonlFile = path.join(getRoutingBackupDir(resolvedApp), "routing-audit.jsonl");
      const raw = await fs.promises.readFile(jsonlFile, "utf8");
      const lines = raw.trim().split(/\r?\n/).filter(Boolean);
      const parsed = lines
        .map((l) => {
          try { return JSON.parse(l); } catch (_) { return null; }
        })
        .filter(Boolean);
      return { ok: true, logs: parsed.slice(-limit).reverse() };
    } catch (err) {
      if (err?.code === "ENOENT") return { ok: true, logs: [] };
      return { ok: false, error: err?.message || String(err), logs: [] };
    }
  });
}

function cleanupActiveRoutingTasks() {
  if (activeBufferbloatAbort) {
    try { activeBufferbloatAbort.abort(); } catch (_) {}
    activeBufferbloatAbort = null;
  }
  for (const [, entry] of activeTraceroutes.entries()) {
    try {
      entry.canceled = true;
      if (entry.child?.pid) killProcessTree(entry.child.pid);
    } catch (_) {}
  }
  activeTraceroutes.clear();
}

module.exports = {
  registerSmartRoutingHandlers,
  cleanupActiveRoutingTasks,
  parsePingOutput,
  calculateBufferbloatGrade,
  REGIONAL_POP_TARGETS,
  GAME_TARGETS,
  PROPRIETARY_RELAYS_CATALOG,
  detectRunningGames,
  detectGameActiveConnection,
  measureTargetLatency,
  benchmarkMultiRoutes,
  testNetworkHealth,
  runTraceroute,
};
