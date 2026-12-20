// ============================================================
// RAUL OTIMIZAÇÃO — MÓDULO DE PERFIS DE JOGOS (GAME BOOST)
// gameProfiles.cjs — Política Anti-Cheat Safe:
// Perfis de GPU por executável, com restauração independente do processo do jogo.

const os = require("os");

const GAMES = [
  {
    id: "cs2",
    name: "Counter-Strike 2",
    icon: "Crosshair",
    publisher: "Valve",
    executables: ["cs2.exe"],
    kernelAntiCheat: false,
    category: "FPS Tático",
    description: "Prioridade Acima do Normal (segura para áudio/DWM) e preferência de GPU dedicada.",
  },
  {
    id: "valorant",
    name: "VALORANT",
    icon: "Target",
    publisher: "Riot Games",
    executables: ["VALORANT-Win64-Shipping.exe"],
    kernelAntiCheat: true,
    category: "FPS Tático",
    description: "Compatível com Riot Vanguard: configura apenas GPU dedicada e otimização de tela sem alterar IFEO protegido.",
  },
  {
    id: "fortnite",
    name: "Fortnite",
    icon: "Flame",
    publisher: "Epic Games",
    executables: ["FortniteClient-Win64-Shipping.exe"],
    kernelAntiCheat: true,
    category: "Battle Royale",
    description: "Compatível com EAC/BattlEye: preferência de GPU de alto desempenho sem alterações invasivas de IFEO.",
  },
  {
    id: "apex",
    name: "Apex Legends",
    icon: "Zap",
    publisher: "EA / Respawn",
    executables: ["r5apex.exe"],
    kernelAntiCheat: true,
    category: "Battle Royale",
    description: "Compatível com Easy Anti-Cheat: otimização de GPU dedicada e janela DirectX.",
  },
  {
    id: "cod",
    name: "Call of Duty / Warzone",
    icon: "ShieldAlert",
    publisher: "Activision",
    executables: ["cod.exe", "ModernWarfare.exe"],
    kernelAntiCheat: true,
    category: "Battle Royale",
    description: "Compatível com RICOCHET: preferência de GPU dedicada e estabilidade em DirectX 12.",
  },
  {
    id: "overwatch",
    name: "Overwatch 2",
    icon: "Tv",
    publisher: "Blizzard",
    executables: ["Overwatch.exe"],
    kernelAntiCheat: false,
    category: "Hero Shooter",
    description: "Prioridade Acima do Normal segura e GPU dedicada para menor atraso de quadros.",
  },
  {
    id: "roblox",
    name: "Roblox",
    icon: "Gamepad2",
    publisher: "Roblox Corp",
    executables: ["RobloxPlayerBeta.exe"],
    kernelAntiCheat: true,
    category: "Sandbox",
    description: "Compatível com Hyperion: força renderização na GPU dedicada sem conflitar com anti-tamper.",
  },
  {
    id: "minecraft",
    name: "Minecraft",
    icon: "Layers",
    publisher: "Mojang / Microsoft",
    executables: ["javaw.exe", "Minecraft.Windows.exe"],
    kernelAntiCheat: false,
    category: "Sandbox",
    description: "Força o Java/Bedrock na GPU dedicada e aplica prioridade Acima do Normal segura.",
  },
  {
    id: "lol",
    name: "League of Legends",
    icon: "Activity",
    publisher: "Riot Games",
    executables: ["League of Legends.exe", "LeagueClientUx.exe"],
    kernelAntiCheat: true,
    category: "MOBA",
    description: "Compatível com Vanguard: preferência de GPU de alto desempenho em teamfights.",
  },
  {
    id: "gta5",
    name: "GTA V / FiveM",
    icon: "Gauge",
    publisher: "Rockstar Games / Cfx.re",
    executables: ["GTA5.exe", "FiveM.exe"],
    kernelAntiCheat: false,
    category: "Mundo Aberto",
    description: "Prioridade Acima do Normal segura e GPU dedicada para reduzir engasgos de streaming.",
  },
  {
    id: "r6",
    name: "Rainbow Six Siege",
    icon: "Crosshair",
    publisher: "Ubisoft",
    executables: ["RainbowSix.exe", "RainbowSix_Vulkan.exe"],
    kernelAntiCheat: true,
    category: "FPS Tático",
    description: "Compatível com BattlEye: preferência de GPU dedicada no DX11/Vulkan.",
  },
  {
    id: "rocketleague",
    name: "Rocket League",
    icon: "Zap",
    publisher: "Psyonix / Epic",
    executables: ["RocketLeague.exe"],
    kernelAntiCheat: false,
    category: "Competitivo",
    description: "Prioridade Acima do Normal segura e GPU dedicada para resposta mecânica imediata.",
  },
  {
    id: "rust",
    name: "Rust",
    icon: "Flame",
    publisher: "Facepunch Studios",
    executables: ["RustClient.exe"],
    kernelAntiCheat: true,
    category: "Sobrevivência",
    description: "Compatível com Easy Anti-Cheat: preferência de GPU dedicada sem tocar no IFEO protegido.",
  },
  {
    id: "pubg",
    name: "PUBG: BATTLEGROUNDS",
    icon: "Target",
    publisher: "KRAFTON",
    executables: ["TslGame.exe"],
    kernelAntiCheat: true,
    category: "Battle Royale",
    description: "Compatível com BattlEye: preferência de GPU dedicada para estabilizar frametime.",
  },
];

const ALLOWED_ACTIONS = new Set(["apply", "revert"]);

function registerGameProfilesHandlers(ipcMain) {
  const profiles = require("./gamePreferences.cjs").createProfiles();
  let cachedGamesList = null;
  let lastGamesListQuery = 0;
  let inFlightGamesList = null;

  ipcMain.handle("games:list", async (_event, payload = {}) => {
    const force = Boolean(payload?.force);
    const now = Date.now();

    if (!force && cachedGamesList && now - lastGamesListQuery < 60_000) {
      return cachedGamesList;
    }
    if (inFlightGamesList) return inFlightGamesList;

    inFlightGamesList = (async () => {
      try {
        const gamesJsonStr = JSON.stringify(
          GAMES.map((g) => ({ id: g.id, executables: g.executables, kernelAntiCheat: g.kernelAntiCheat }))
        );
        const psScript = `
          $ErrorActionPreference = 'SilentlyContinue'
          $ifeo = "HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options"
          $stateKey = "HKCU:\\Software\\RaulOtimizacao\\GameProfiles"

          $statuses = @{}
          $gamesJson = $env:RAUL_GAMES_JSON | ConvertFrom-Json

          foreach ($g in $gamesJson) {
            $saved = (Get-ItemProperty -Path $stateKey -Name $g.id -ErrorAction SilentlyContinue).($g.id)
            $legacy = ($saved -eq 1)
            foreach ($exe in $g.executables) {
              $perf = Join-Path (Join-Path $ifeo $exe) "PerfOptions"
              $priority = (Get-ItemProperty -LiteralPath $perf -Name CpuPriorityClass -ErrorAction SilentlyContinue).CpuPriorityClass
              if ($priority -in @(3,6)) { $legacy = $true }
            }
            $statuses[$g.id] = $legacy
          }

          $cpu = (Get-ItemProperty 'HKLM:\\HARDWARE\\DESCRIPTION\\System\\CentralProcessor\\0' -Name ProcessorNameString -ErrorAction SilentlyContinue).ProcessorNameString
          $isX3D = [bool]($cpu -match '(?i)\\b(Ryzen\\s+[579]\\s+\\d{4}X3D|\\d{4}X3D)\\b')
          $isDualCCD = [bool]($cpu -match '(?i)(7900X3D|7950X3D|9900X3D|9950X3D)')
          $isIntel = [bool]($cpu -match '(?i)Intel')
          $isRyzen = [bool]($cpu -match '(?i)(Ryzen|AMD)')

          [pscustomobject]@{
            statuses = $statuses
            cpu = [pscustomobject]@{
              name = $cpu
              isX3D = $isX3D
              isDualCCD = $isDualCCD
              isIntel = $isIntel
              isRyzen = $isRyzen
            }
          } | ConvertTo-Json -Depth 4 -Compress
        `;

        const nodeCpu = os.cpus()[0]?.model?.trim() || "";
        const { execFile } = require("child_process");
        const util = require("util");
        const execFileAsync = util.promisify(execFile);
        const { getPowerShellPath } = require("./_powershell.cjs");

        const { stdout } = await execFileAsync(
          getPowerShellPath(),
          ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", psScript],
          {
            windowsHide: true,
            timeout: 15_000,
            env: { ...process.env, RAUL_GAMES_JSON: gamesJsonStr },
          }
        );

        if (stdout && stdout.trim()) {
          const data = JSON.parse(stdout.trim());
          const mapped = GAMES.map((g) => ({
            ...g,
            optimized: profiles.saved(g),
            legacy: Boolean(data.statuses && data.statuses[g.id]),
          }));

          const finalCpuName =
            data.cpu?.name && data.cpu.name !== "Processador Desconhecido"
              ? data.cpu.name
              : nodeCpu || "Processador do Sistema";

          const res = {
            ok: true,
            games: mapped,
            cpu: {
              name: finalCpuName,
              ...require("./processorProfile.cjs").processorProfile(finalCpuName),
              isIntel: Boolean(data.cpu?.isIntel || /Intel/i.test(finalCpuName)),
              isRyzen: Boolean(data.cpu?.isRyzen || /(Ryzen|AMD)/i.test(finalCpuName)),
            },
          };
          cachedGamesList = res;
          lastGamesListQuery = Date.now();
          return res;
        }
      } catch (e) {
        console.error("[Games List Error]", e);
      } finally {
        inFlightGamesList = null;
      }

      const fallbackCpu = os.cpus()[0]?.model?.trim() || "Processador do Sistema";
      return {
        ok: true,
        games: GAMES.map((g) => ({ ...g, optimized: profiles.saved(g) })),
        cpu: {
          name: fallbackCpu,
          ...require("./processorProfile.cjs").processorProfile(fallbackCpu),
          isIntel: /Intel/i.test(fallbackCpu),
          isRyzen: /(Ryzen|AMD)/i.test(fallbackCpu),
        },
      };
    })();

    return inFlightGamesList;
  });

  ipcMain.handle("games:apply", async (_e, payload = {}) => {
    const gameId = String(payload?.gameId || "").trim();
    const action = String(payload?.action || "apply").trim().toLowerCase();

    if (!ALLOWED_ACTIONS.has(action)) {
      return { ok: false, error: "Ação inválida. Use 'apply' ou 'revert'." };
    }

    const game=GAMES.find(g=>g.id===gameId);
    if (!game) return {ok:false,error:"Selecione um jogo por vez para comparar o desempenho."};
    try {
      const file=payload.installId && action==="apply" ? require("./gameDiscovery.cjs").resolveInstall(gameId,payload.installId):null;
      if(action==="apply" && payload.installId && !file)throw Error("Instalação desatualizada. Busque os jogos novamente.");
      return await profiles.change(game,action,file);
    } catch(e) {
      return {ok:false,error:e.message};
    } finally {
      cachedGamesList=null;
    }
  });
}

module.exports = { registerGameProfilesHandlers, GAMES };
