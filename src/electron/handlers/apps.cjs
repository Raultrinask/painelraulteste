// ============================================================
// RAUL OTIMIZAÇÃO — MÓDULO DE GERENCIAMENTO E OTIMIZAÇÃO DE APPS
// apps.cjs — Backend de diagnóstico real de programas instalados,
// medição rápida de cache e controle reversível de inicialização.
// ============================================================

const fs = require("fs");
const path = require("path");
const os = require("os");
const { execFile } = require("child_process");
const util = require("util");
const { recordChange } = require("./changeLog.cjs");

const execFileAsync = util.promisify(execFile);
const { createConcurrencyLimiter } = require("./_runner.cjs");
const fsLimit = createConcurrencyLimiter(8);
const REG_EXEC_OPTS = { windowsHide: true, timeout: 10_000 };

const REG_EXE = process.env.SystemRoot ? path.join(process.env.SystemRoot, "System32", "reg.exe") : "reg.exe";

async function regExec(args) {
  return execFileAsync(REG_EXE, args, REG_EXEC_OPTS);
}

// O OBS pode estar em outro disco ou ter vindo pela Steam: o instalador grava a pasta no registro.
async function resolveObsExePath() {
  const exeIn = (dir) => path.join(dir, "bin", "64bit", "obs64.exe");
  const standard = [PROGRAM_FILES, PROGRAM_FILES_X86].map((dir) => exeIn(path.join(dir, "obs-studio")));
  const found = standard.find((p) => fs.existsSync(p));
  if (found) return found;
  const uninstall = "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall";
  const sources = [
    ["HKLM\\SOFTWARE\\OBS Studio", "/ve"],
    ["HKLM\\SOFTWARE\\WOW6432Node\\OBS Studio", "/ve"],
    [`HKLM\\${uninstall}\\Steam App 1905180`, "/v", "InstallLocation"]
  ];
  for (const [key, ...value] of sources) {
    try {
      const { stdout } = await regExec(["query", key, ...value]);
      const dir = stdout.match(/REG_SZ\s+(.+)/)?.[1].trim();
      if (dir && fs.existsSync(exeIn(dir))) return exeIn(dir);
    } catch (_) {}
  }
  return null;
}

const LOCAL_APPDATA = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
const ROAMING_APPDATA = process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
const PROGRAM_FILES = process.env.ProgramFiles || "C:\\Program Files";
const PROGRAM_FILES_X86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
const PROGRAM_DATA = process.env.ProgramData || "C:\\ProgramData";

// Arquivo de estado persistente de otimizações de apps
const APPS_STATE_DIR = path.join(os.homedir(), "RaulNoLimits");
const APPS_STATE_FILE = path.join(APPS_STATE_DIR, "apps-state.json");

function ensureStateDir() {
  if (!fs.existsSync(APPS_STATE_DIR)) {
    try {
      fs.mkdirSync(APPS_STATE_DIR, { recursive: true });
    } catch (_) {}
  }
}

function loadAppsState() {
  ensureStateDir();
  try {
    if (fs.existsSync(APPS_STATE_FILE)) {
      const raw = fs.readFileSync(APPS_STATE_FILE, "utf8");
      const parsed = JSON.parse(raw);
      return {
        optimized: parsed.optimized || {},
        tweaks: parsed.tweaks || {},
        backups: parsed.backups || {}
      };
    }
  } catch (_) {}
  return { optimized: {}, tweaks: {}, backups: {} };
}

let appsMutationQueue = Promise.resolve();
function withAppsLock(fn) {
  const run = appsMutationQueue.then(fn, fn);
  appsMutationQueue = run.catch(() => {});
  return run;
}

function saveAppsState(state, targetFile = APPS_STATE_FILE) {
  const targetDir = path.dirname(targetFile);
  if (!fs.existsSync(targetDir)) {
    try { fs.mkdirSync(targetDir, { recursive: true }); } catch (_) {}
  }
  const serialized = JSON.stringify(state, null, 2);
  const tmpFile = `${targetFile}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmpFile, serialized, "utf8");
    fs.renameSync(tmpFile, targetFile);
  } catch (err) {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch (_) {}
    try {
      fs.writeFileSync(targetFile, serialized, "utf8");
    } catch (fallbackErr) {
      console.error("[Apps] Erro ao salvar estado:", fallbackErr || err);
    }
  }
}

const RUN_KEY = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";

// Arquivo do "reg export": UTF-16, então acentos e aspas chegam intactos.
function parseRunExport(text) {
  const entries = {};
  const plain = (v) => v.replace(/\\(["\\])/g, "$1");
  const line = /^"((?:\\.|[^"\\])*)"=(?:"((?:\\.|[^"\\])*)"|(\w+(?:\(\w+\))?):((?:[^\r\n\\]|\\\r?\n)*))/gm;
  for (const [, name, value, kind, data] of text.matchAll(line)) {
    if (value !== undefined) entries[plain(name)] = { type: "REG_SZ", value: plain(value) };
    else if (kind === "hex(2)") {
      const bytes = Buffer.from(data.replace(/[^0-9a-f]/gi, ""), "hex");
      entries[plain(name)] = { type: "REG_EXPAND_SZ", value: bytes.toString("utf16le").replace(/\0+$/, "") };
    } else entries[plain(name)] = { type: "unknown", value: "" };
  }
  return entries;
}

// Leitura do registro de inicialização (HKCU Run). No modo estrito, falha em vez de supor que está vazio.
async function getStartupRunEntries(strict = false) {
  const file = path.join(os.tmpdir(), `raul-run-${require("crypto").randomUUID()}.reg`);
  try {
    await regExec(["export", RUN_KEY, file, "/y"]);
    return parseRunExport(await fs.promises.readFile(file, "utf16le"));
  } catch (_) {
    if (!strict) return {};
    // Sem a chave Run não há nada iniciando: só é erro se o registro não responder.
    const parent = path.win32.dirname(RUN_KEY);
    const keys = await regExec(["query", parent]).then((r) => r.stdout, () => null);
    if (keys && !keys.split(/\r?\n/).some((l) => /\\Run$/i.test(l.trim()))) return {};
    throw Error("Não foi possível ler as entradas de inicialização do Windows. Tente de novo.");
  } finally {
    await fs.promises.unlink(file).catch(() => {});
  }
}

// Remoção rápida de chave de inicialização
async function removeStartupRunEntry(valueName) {
  try {
    await regExec([
      "delete",
      "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run",
      "/v",
      valueName,
      "/f"
    ]);
    return true;
  } catch (_) {
    return false;
  }
}

// Restauração de chave de inicialização
async function restoreStartupRunEntry(valueName, value, valueType = "REG_SZ") {
  try {
    await regExec([
      "add",
      "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run",
      "/v",
      valueName,
      "/t",
      valueType,
      "/d",
      value,
      "/f"
    ]);
    return true;
  } catch (_) {
    return false;
  }
}

// Leitura rápida de valor DWORD do Registro
async function getRegistryDword(keyPath, valueName) {
  try {
    const { stdout } = await regExec(["query", keyPath, "/v", valueName]);
    const match = stdout.match(new RegExp(`${valueName}\\s+REG_DWORD\\s+(0x[0-9a-fA-F]+)`, "i"));
    if (match) {
      return parseInt(match[1], 16);
    }
  } catch (_) {}
  return null;
}

// Medição assíncrona, limitada por semáforo e segura do tamanho de pastas
async function getFolderSizeBytes(dirPath, maxDepth = 4, curDepth = 0, budget = { count: 0, max: 15000 }) {
  if (curDepth > maxDepth || budget.count >= budget.max) return 0;
  try {
    await fs.promises.access(dirPath);
  } catch (_) {
    return 0;
  }

  let total = 0;
  try {
    const entries = await fsLimit(() => fs.promises.readdir(dirPath, { withFileTypes: true }));
    for (const entry of entries) {
      if (budget.count >= budget.max) break;
      budget.count++;
      if (entry.isSymbolicLink()) continue;
      const full = path.join(dirPath, entry.name);
      try {
        if (entry.isDirectory()) {
          total += await getFolderSizeBytes(full, maxDepth, curDepth + 1, budget);
        } else if (entry.isFile()) {
          const st = await fsLimit(() => fs.promises.lstat(full));
          total += st.size || 0;
        }
      } catch (_) {}
    }
  } catch (_) {}
  return total;
}

// Limpeza segura de arquivos em cache sem deletar pastas raiz ou dados de sessão
async function cleanFolderFiles(dirPath, isTop = true) {
  if (!fs.existsSync(dirPath)) return { cleanedBytes: 0, deletedFiles: 0 };
  let cleanedBytes = 0;
  let deletedFiles = 0;

  try {
    const entries = await fs.promises.readdir(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const full = path.join(dirPath, entry.name);
      try {
        if (entry.isDirectory()) {
          const sub = await cleanFolderFiles(full, false);
          cleanedBytes += sub.cleanedBytes;
          deletedFiles += sub.deletedFiles;
          try {
            await fs.promises.rmdir(full);
          } catch (_) {}
        } else if (entry.isFile()) {
          const st = await fs.promises.lstat(full);
          if (st.isSymbolicLink()) continue;
          await fs.promises.unlink(full);
          cleanedBytes += st.size;
          deletedFiles += 1;
        }
      } catch (_) {
        // Arquivo em uso ou bloqueado
      }
    }
  } catch (_) {}
  return { cleanedBytes, deletedFiles };
}

// Formatação human-readable de bytes
function formatBytes(bytes) {
  if (!bytes || bytes === 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(1)} GB`;
}

// Cache em memória para manter a navegação entre abas instantânea
let appsListCache = null;
let lastAppsScanTime = 0;
const CACHE_TTL_MS = 25000;

// Definição dos Aplicativos Suportados
const startupPolicy = require("./startupPolicy.cjs");
const startupIO = {
  read: () => getStartupRunEntries(true), remove:removeStartupRunEntry, restore:restoreStartupRunEntry,
  save(state) {
    saveAppsState(state);
    if (JSON.stringify(loadAppsState().backups)!==JSON.stringify(state.backups)) throw Error("Backup de inicialização indisponível.");
  }
};

const APP_DEFINITIONS = [
  {
    id: "ea",
    name: "EA App",
    tag: null,
    icon: "ea",
    category: "Games",
    description: "Tira o EA App da inicialização e limpa o cache e os logs.",
    featureTags: ["Inicialização", "Logs", "Cache"],
    detect: () => [
      path.join(LOCAL_APPDATA, "Electronic Arts", "EA Desktop"),
      path.join(PROGRAM_FILES, "Electronic Arts", "EA Desktop"),
      path.join(PROGRAM_FILES_X86, "Electronic Arts", "EA Desktop")
    ].some((p) => fs.existsSync(p)),
    getCachePaths: () => [
      path.join(LOCAL_APPDATA, "Electronic Arts", "EA Desktop", "Cache"),
      path.join(LOCAL_APPDATA, "Electronic Arts", "EA Desktop", "Logs"),
      path.join(PROGRAM_DATA, "Electronic Arts", "EA Services", "Logs")
    ],
    startupPatterns: [/^EADM$/i, /^EADesktop$/i, /^EA App$/i],
    tweaks: [
      {
        id: "startup",
        name: "Desativar inicialização automática",
        description: "Impede o EA Desktop de abrir no boot do Windows, economizando memória e tempo de inicialização.",
        technical: "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run -> EADesktop",
        impact: "Reduz o consumo de RAM em standby em até 300 MB",
        reversible: true
      },
      {
        id: "cache",
        name: "Limpar cache e logs de sessão",
        description: "Remove logs de crash antigos e cache web sem apagar sua conta ou jogos instalados.",
        technical: "AppData\\Local\\Electronic Arts\\EA Desktop\\Cache",
        impact: "Recupera espaço em disco e previne erros de download",
        isAction: true,
        reversible: false
      }
    ]
  },
  {
    id: "nvidia",
    name: "NVIDIA / GPU (HAGS & Cache)",
    tag: "PRO",
    icon: "nvidia",
    category: "Utilitários",
    description: "Ativa o Agendamento de GPU Acelerado por Hardware (HAGS) no Windows e limpa caches DirectX/OpenGL obsoletos.",
    featureTags: ["HAGS", "Latência", "Shader Cache"],
    detect: () => [
      path.join(LOCAL_APPDATA, "NVIDIA Corporation"),
      path.join(PROGRAM_FILES, "NVIDIA Corporation"),
      path.join(LOCAL_APPDATA, "NVIDIA")
    ].some((p) => fs.existsSync(p)),
    getCachePaths: () => [
      path.join(LOCAL_APPDATA, "NVIDIA", "DXCache"),
      path.join(LOCAL_APPDATA, "NVIDIA", "GLCache"),
      path.join(ROAMING_APPDATA, "NVIDIA", "ComputeCache")
    ],
    startupPatterns: [],
    tweaks: [
      {
        id: "hags",
        name: "Hardware-Accelerated GPU Scheduling (HAGS)",
        description: "Permite que a GPU gerencie sua própria VRAM diretamente, reduzindo a latência de renderização.",
        technical: "HKLM\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers -> HwSchMode = 2",
        impact: "Menor latência de quadros e melhora em 1% Low FPS",
        reversible: true
      },
      {
        id: "cache",
        name: "Limpar Shader Cache corrompido",
        description: "Esvazia caches DirectX e OpenGL obsoletos que causam engasgos (stuttering) em jogos.",
        technical: "AppData\\Local\\NVIDIA\\DXCache + GLCache",
        impact: "Elimina travamentos em jogos recém-atualizados",
        isAction: true,
        reversible: false
      }
    ]
  },
  {
    id: "discord",
    name: "Discord",
    tag: null,
    icon: "discord",
    category: "Comunicação",
    description: "Desativa inicialização silenciosa com o Windows e limpa o cache de mídia, vídeos e stickers.",
    featureTags: ["Inicialização", "Mídia", "GPUCache"],
    detect: () => [
      path.join(LOCAL_APPDATA, "Discord"),
      path.join(ROAMING_APPDATA, "discord")
    ].some((p) => fs.existsSync(p)),
    getCachePaths: () => [
      path.join(ROAMING_APPDATA, "discord", "Cache", "Cache_Data"),
      path.join(ROAMING_APPDATA, "discord", "Code Cache"),
      path.join(ROAMING_APPDATA, "discord", "GPUCache")
    ],
    startupPatterns: [/^Discord$/i],
    tweaks: [
      {
        id: "startup",
        name: "Desativar inicialização com o Windows",
        description: "Impede o Discord de iniciar em segundo plano ao ligar o computador.",
        technical: "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run -> Discord",
        impact: "Poupa de 200 MB a 450 MB de RAM no boot",
        reversible: true
      },
      {
        id: "cache",
        name: "Limpar cache de imagens e vídeos",
        description: "Esvazia mídias em cache sem desconectar sua conta ou apagar conversas.",
        technical: "AppData\\Roaming\\discord\\Cache\\Cache_Data",
        impact: "Geralmente libera entre 500 MB e 3 GB em disco",
        isAction: true,
        reversible: false
      }
    ]
  },
  {
    id: "whatsapp",
    name: "WhatsApp",
    tag: null,
    icon: "whatsapp",
    category: "Comunicação",
    description: "Remove a inicialização em segundo plano no login do Windows e limpa o cache de dados temporários.",
    featureTags: ["Inicialização", "Segundo Plano", "Cache"],
    detect: async () => {
      const pkgDir = path.join(LOCAL_APPDATA, "Packages");
      try {
        const pkgs = await fs.promises.readdir(pkgDir);
        if (pkgs.some((p) => p.toLowerCase().includes("whatsapp"))) return true;
      } catch (_) {}
      return [
        path.join(LOCAL_APPDATA, "WhatsApp"),
        path.join(ROAMING_APPDATA, "WhatsApp")
      ].some((p) => fs.existsSync(p));
    },
    getCachePaths: async () => {
      const paths = [path.join(LOCAL_APPDATA, "WhatsApp", "Cache")];
      const pkgDir = path.join(LOCAL_APPDATA, "Packages");
      try {
        const pkgs = await fs.promises.readdir(pkgDir);
        for (const pkg of pkgs) {
          if (pkg.toLowerCase().includes("whatsapp")) {
            paths.push(path.join(pkgDir, pkg, "LocalCache", "Roaming", "WhatsApp", "Cache"));
          }
        }
      } catch (_) {}
      return paths;
    },
    startupPatterns: [/^WhatsApp$/i],
    tweaks: [
      {
        id: "startup",
        name: "Desativar inicialização no boot",
        description: "Remove o processo residente do WhatsApp do boot do Windows.",
        technical: "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run -> WhatsApp",
        impact: "Inicialização do desktop mais rápida",
        reversible: true
      },
      {
        id: "cache",
        name: "Limpeza de dados temporários",
        description: "Remove arquivos temporários de preview de mídia.",
        technical: "AppData\\Local\\WhatsApp\\Cache",
        impact: "Libera centenas de megabytes em disco",
        isAction: true,
        reversible: false
      }
    ]
  },
  {
    id: "chrome",
    name: "Google Chrome",
    tag: null,
    icon: "chrome",
    category: "Navegadores",
    description: "Impede execução de processos em segundo plano após fechar e limpa dados temporários de navegação e shaders.",
    featureTags: ["Segundo Plano", "Boot", "ShaderCache"],
    detect: () => [
      path.join(PROGRAM_FILES, "Google", "Chrome"),
      path.join(PROGRAM_FILES_X86, "Google", "Chrome"),
      path.join(LOCAL_APPDATA, "Google", "Chrome")
    ].some((p) => fs.existsSync(p)),
    getCachePaths: () => [
      path.join(LOCAL_APPDATA, "Google", "Chrome", "User Data", "Default", "Cache", "Cache_Data"),
      path.join(LOCAL_APPDATA, "Google", "Chrome", "User Data", "Default", "Code Cache"),
      path.join(LOCAL_APPDATA, "Google", "Chrome", "User Data", "ShaderCache")
    ],
    startupPatterns: [/^GoogleChromeAutoLaunch_/i],
    tweaks: [
      {
        id: "background",
        name: "Desativar processos em segundo plano",
        description: "Impede que o Chrome continue executando extensões e tarefas ocultas quando todas as abas forem fechadas.",
        technical: "HKCU\\Software\\Policies\\Google\\Chrome -> BackgroundModeEnabled = 0",
        impact: "Economia de até 600 MB de RAM com navegador fechado",
        reversible: true
      },
      {
        id: "startup",
        name: "Remover inicialização automática",
        description: "Remove atalhos de inicialização automática no HKCU Run.",
        technical: "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run -> GoogleChromeAutoLaunch_*",
        impact: "Evita que o Chrome tome a CPU no boot",
        reversible: true
      },
      {
        id: "cache",
        name: "Limpar cache web e shaders",
        description: "Esvazia o cache HTTP e ShaderCache do Chrome preservando senhas e cookies.",
        technical: "Chrome\\User Data\\Default\\Cache_Data",
        impact: "Recupera espaço em disco e resolve travamentos de vídeo",
        isAction: true,
        reversible: false
      }
    ]
  },
  {
    id: "edge",
    name: "Microsoft Edge",
    tag: null,
    icon: "edge",
    category: "Navegadores",
    description: "Desativa o Edge Startup Boost, abas em segundo plano permanentes e limpa o cache web.",
    featureTags: ["Startup Boost", "Segundo Plano", "Cache Web"],
    detect: () => [
      path.join(PROGRAM_FILES, "Microsoft", "Edge"),
      path.join(PROGRAM_FILES_X86, "Microsoft", "Edge"),
      path.join(LOCAL_APPDATA, "Microsoft", "Edge")
    ].some((p) => fs.existsSync(p)),
    getCachePaths: () => [
      path.join(LOCAL_APPDATA, "Microsoft", "Edge", "User Data", "Default", "Cache", "Cache_Data"),
      path.join(LOCAL_APPDATA, "Microsoft", "Edge", "User Data", "Default", "Code Cache"),
      path.join(LOCAL_APPDATA, "Microsoft", "Edge", "User Data", "ShaderCache")
    ],
    startupPatterns: [/^MicrosoftEdgeAutoLaunch_/i],
    tweaks: [
      {
        id: "startup_boost",
        name: "Desativar Edge Startup Boost",
        description: "Impede o Microsoft Edge de carregar processos no boot e ficar pré-alocado na RAM.",
        technical: "HKCU\\Software\\Policies\\Microsoft\\Edge -> StartupBoostEnabled = 0",
        impact: "Libera até 400 MB de RAM permanentemente",
        reversible: true
      },
      {
        id: "background",
        name: "Desativar abas em segundo plano permanentes",
        description: "Fecha completamente o processo do Edge ao fechar a janela.",
        technical: "HKCU\\Software\\Policies\\Microsoft\\Edge -> BackgroundModeEnabled = 0",
        impact: "Garante zero uso de CPU quando fechado",
        reversible: true
      },
      {
        id: "cache",
        name: "Limpar cache e shaders web",
        description: "Esvazia o cache web preservando histórico e dados salvos.",
        technical: "Edge\\User Data\\Default\\Cache_Data",
        impact: "Libera centenas de megabytes em disco",
        isAction: true,
        reversible: false
      }
    ]
  },
  {
    id: "brave",
    name: "Brave Browser",
    tag: null,
    icon: "brave",
    category: "Navegadores",
    description: "Desliga processos em segundo plano após fechamento e esvazia cache de shaders e rendering.",
    featureTags: ["Segundo Plano", "Boot", "Cache"],
    detect: () => [
      path.join(LOCAL_APPDATA, "BraveSoftware", "Brave-Browser"),
      path.join(PROGRAM_FILES, "BraveSoftware", "Brave-Browser"),
      path.join(PROGRAM_FILES_X86, "BraveSoftware", "Brave-Browser")
    ].some((p) => fs.existsSync(p)),
    getCachePaths: () => [
      path.join(LOCAL_APPDATA, "BraveSoftware", "Brave-Browser", "User Data", "Default", "Cache", "Cache_Data"),
      path.join(LOCAL_APPDATA, "BraveSoftware", "Brave-Browser", "User Data", "Default", "Code Cache")
    ],
    startupPatterns: [/^BraveAutoLaunch_/i, /^Brave$/i],
    tweaks: [
      {
        id: "background",
        name: "Desativar processos em segundo plano",
        description: "Fecha os serviços do Brave imediatamente ao fechar o navegador.",
        technical: "HKCU\\Software\\Policies\\BraveSoftware\\Brave -> BackgroundModeEnabled = 0",
        impact: "Elimina consumo de RAM residual",
        reversible: true
      },
      {
        id: "startup",
        name: "Desativar inicialização automática",
        description: "Impede o Brave de carregar com o Windows.",
        technical: "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run -> Brave",
        impact: "Boot mais rápido",
        reversible: true
      },
      {
        id: "cache",
        name: "Limpar cache de rendering",
        description: "Remove cache temporário do Brave preservando suas abas e carteiras.",
        technical: "Brave-Browser\\User Data\\Default\\Cache",
        impact: "Recupera espaço em disco",
        isAction: true,
        reversible: false
      }
    ]
  },
  {
    id: "steam",
    name: "Steam",
    tag: null,
    icon: "steam",
    category: "Games",
    description: "Otimiza a aceleração do Steam WebHelper, remove inicialização automática e limpa o cache de navegação HTML.",
    featureTags: ["Inicialização", "WebHelper", "HTML Cache"],
    detect: () => [
      path.join(PROGRAM_FILES_X86, "Steam"),
      path.join(PROGRAM_FILES, "Steam"),
      path.join(LOCAL_APPDATA, "Steam")
    ].some((p) => fs.existsSync(p)),
    getCachePaths: () => [
      path.join(LOCAL_APPDATA, "Steam", "htmlcache"),
      path.join(LOCAL_APPDATA, "Steam", "appcache", "httpcache")
    ],
    startupPatterns: [/^Steam$/i],
    tweaks: [
      {
        id: "startup",
        name: "Desativar inicialização automática",
        description: "Impede a Steam de iniciar automaticamente no login do Windows.",
        technical: "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run -> Steam",
        impact: "Economia de até 500 MB de RAM no boot",
        reversible: true
      },
      {
        id: "cache",
        name: "Limpar Steam HTML e WebCache",
        description: "Remove cache interno do navegador da Steam sem afetar seus jogos ou downloads.",
        technical: "AppData\\Local\\Steam\\htmlcache",
        impact: "Deixa a interface da Steam mais rápida e leve",
        isAction: true,
        reversible: false
      }
    ]
  },
  {
    id: "epic",
    name: "Epic Games Launcher",
    tag: null,
    icon: "epic",
    category: "Games",
    description: "Impede o Epic Games de iniciar com o Windows e reduz consumo em standby limpando webcache.",
    featureTags: ["Inicialização", "WebCache", "Logs"],
    detect: () => [
      path.join(LOCAL_APPDATA, "EpicGamesLauncher"),
      path.join(PROGRAM_FILES, "Epic Games", "Launcher"),
      path.join(PROGRAM_FILES_X86, "Epic Games", "Launcher")
    ].some((p) => fs.existsSync(p)),
    getCachePaths: () => [
      path.join(LOCAL_APPDATA, "EpicGamesLauncher", "Saved", "webcache"),
      path.join(LOCAL_APPDATA, "EpicGamesLauncher", "Saved", "Logs")
    ],
    startupPatterns: [/^EpicGamesLauncher$/i],
    tweaks: [
      {
        id: "startup",
        name: "Desativar inicialização com o Windows",
        description: "Impede o inicializador da Epic de abrir automaticamente.",
        technical: "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run -> EpicGamesLauncher",
        impact: "Boot mais limpo e economia de RAM",
        reversible: true
      },
      {
        id: "cache",
        name: "Limpar WebCache e logs do launcher",
        description: "Esvazia o cache web do Unreal Engine do launcher da Epic.",
        technical: "EpicGamesLauncher\\Saved\\webcache",
        impact: "Recupera espaço e acelera a abertura da loja",
        isAction: true,
        reversible: false
      }
    ]
  },
  {
    id: "spotify",
    name: "Spotify",
    tag: null,
    icon: "spotify",
    category: "Mídia & Streaming",
    description: "Desativa inicialização oculta no login e limpa arquivos de áudio temporários em cache.",
    featureTags: ["Inicialização", "Web Helper", "Storage"],
    detect: () => [
      path.join(ROAMING_APPDATA, "Spotify"),
      path.join(LOCAL_APPDATA, "Spotify"),
      path.join(LOCAL_APPDATA, "Microsoft", "WindowsApps", "Spotify.exe")
    ].some((p) => fs.existsSync(p)),
    getCachePaths: () => [
      path.join(LOCAL_APPDATA, "Spotify", "Storage"),
      path.join(LOCAL_APPDATA, "Spotify", "Data")
    ],
    startupPatterns: [/^Spotify$/i, /^Spotify Web Helper$/i],
    tweaks: [
      {
        id: "startup",
        name: "Desativar inicialização automática",
        description: "Impede o Spotify de iniciar no login do sistema operacional.",
        technical: "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run -> Spotify",
        impact: "Boot mais rápido e economia de recursos",
        reversible: true
      },
      {
        id: "cache",
        name: "Limpar armazenamento de músicas temporárias",
        description: "Remove faixas cacheadas sem excluir suas playlists ou curtidas.",
        technical: "AppData\\Local\\Spotify\\Storage",
        impact: "Frequentemente libera mais de 2 GB de armazenamento",
        isAction: true,
        reversible: false
      }
    ]
  },
  {
    id: "riot",
    name: "Riot Client",
    tag: null,
    icon: "riot",
    category: "Games",
    description: "Desativa execução do client da Riot em segundo plano e limpa logs de sessões e cache.",
    featureTags: ["Inicialização", "Vanguard", "Logs"],
    detect: () => [
      "C:\\Riot Games\\Riot Client",
      path.join(LOCAL_APPDATA, "Riot Games"),
      path.join(PROGRAM_DATA, "Riot Games")
    ].some((p) => fs.existsSync(p)),
    getCachePaths: () => [
      path.join(LOCAL_APPDATA, "Riot Games", "Riot Client", "Data", "Caches"),
      path.join(LOCAL_APPDATA, "Riot Games", "Riot Client", "Logs")
    ],
    startupPatterns: [/^RiotClient$/i],
    tweaks: [
      {
        id: "startup",
        name: "Desativar Riot Client no boot",
        description: "Impede o carregamento do Riot Client antes de você abrir um jogo.",
        technical: "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run -> RiotClient",
        impact: "Reduz o número de serviços em segundo plano",
        reversible: true
      },
      {
        id: "cache",
        name: "Limpar logs de crash e cache de dados",
        description: "Esvazia logs de sessões antigas de LoL e Valorant.",
        technical: "AppData\\Local\\Riot Games\\Riot Client\\Logs",
        impact: "Recupera espaço em disco e previne erros de login",
        isAction: true,
        reversible: false
      }
    ]
  },
  {
    id: "obs",
    name: "OBS Studio",
    tag: null,
    icon: "obs",
    category: "Mídia & Streaming",
    description: "Prioriza a renderização de streaming/gravação e remove arquivos de log e dumps antigos.",
    featureTags: ["GPU Dedicada", "Logs", "Crash Dumps"],
    detect: resolveObsExePath,
    getCachePaths: () => [
      path.join(ROAMING_APPDATA, "obs-studio", "logs"),
      path.join(ROAMING_APPDATA, "obs-studio", "crashes")
    ],
    startupPatterns: [],
    tweaks: [
      {
        id: "gpu_perf",
        name: "Forçar GPU de alto desempenho para o OBS",
        description: "Configura o OBS Studio para usar sempre a GPU dedicada com prioridade máxima de rendering.",
        technical: "HKCU\\Software\\Microsoft\\DirectX\\UserGpuPreferences -> obs64.exe (GpuPreference=2;)",
        impact: "Elimina perda de quadros (dropped frames) por sobrecarga de renderização",
        reversible: true
      },
      {
        id: "cache",
        name: "Limpar logs e crash dumps",
        description: "Remove relatórios antigos de transmissão e despejos de memória.",
        technical: "AppData\\Roaming\\obs-studio\\logs",
        impact: "Libera espaço em disco sem afetar cenas ou plugins",
        isAction: true,
        reversible: false
      }
    ]
  },
  {
    id: "roblox",
    name: "Roblox",
    tag: null,
    icon: "roblox",
    category: "Games",
    description: "Desativa o inicializador de segundo plano no login e limpa texturas e logs temporários.",
    featureTags: ["Inicialização", "Texturas", "Logs"],
    detect: () => [
      path.join(LOCAL_APPDATA, "Roblox")
    ].some((p) => fs.existsSync(p)),
    getCachePaths: () => [
      path.join(LOCAL_APPDATA, "Roblox", "logs"),
      path.join(LOCAL_APPDATA, "Roblox", "Downloads")
    ],
    startupPatterns: [/^RobloxPlayerBeta$/i],
    tweaks: [
      {
        id: "startup",
        name: "Desativar inicializador de segundo plano",
        description: "Impede que o Roblox instale serviços persistentes no boot.",
        technical: "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run -> RobloxPlayerBeta",
        impact: "Menos processos ociosos consumindo CPU",
        reversible: true
      },
      {
        id: "cache",
        name: "Limpar texturas temporárias e downloads",
        description: "Remove texturas corrompidas de mundos antigos e logs de partidas.",
        technical: "AppData\\Local\\Roblox\\Downloads",
        impact: "Corrige engasgos e erros de carregamento no Roblox",
        isAction: true,
        reversible: false
      }
    ]
  },
  {
    id: "battlenet",
    name: "Battle.net",
    tag: null,
    icon: "battlenet",
    category: "Games",
    description: "Desativa inicialização com o Windows e limpa arquivos temporários do launcher da Blizzard.",
    featureTags: ["Inicialização", "Agent", "Browser Cache"],
    detect: () => [
      path.join(PROGRAM_FILES_X86, "Battle.net"),
      path.join(LOCAL_APPDATA, "Battle.net")
    ].some((p) => fs.existsSync(p)),
    getCachePaths: () => [
      path.join(LOCAL_APPDATA, "Battle.net", "Browser", "Cache"),
      path.join(PROGRAM_DATA, "Battle.net", "Agent", "data", "cache")
    ],
    startupPatterns: [/^Battle.net$/i],
    tweaks: [
      {
        id: "startup",
        name: "Desativar inicialização automática",
        description: "Impede o aplicativo Battle.net da Blizzard de iniciar com o Windows.",
        technical: "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run -> Battle.net",
        impact: "Economia de RAM e tempo de boot",
        reversible: true
      },
      {
        id: "cache",
        name: "Limpar cache do agente e navegador",
        description: "Esvazia o cache web do Battle.net Agent.",
        technical: "Battle.net\\Browser\\Cache",
        impact: "Resolve erros de inicialização de jogos e downloads travados",
        isAction: true,
        reversible: false
      }
    ]
  },
  {
    id: "telegram",
    name: "Telegram Desktop",
    tag: null,
    icon: "telegram",
    category: "Comunicação",
    description: "Desativa execução silenciosa no boot e esvazia cache de mídias e stickers temporários.",
    featureTags: ["Inicialização", "Mídia", "Stickers"],
    detect: () => [
      path.join(ROAMING_APPDATA, "Telegram Desktop"),
      path.join(LOCAL_APPDATA, "Telegram Desktop")
    ].some((p) => fs.existsSync(p)),
    getCachePaths: () => [
      path.join(ROAMING_APPDATA, "Telegram Desktop", "tdata", "user_data", "cache"),
      path.join(ROAMING_APPDATA, "Telegram Desktop", "tdata", "temp")
    ],
    startupPatterns: [/^Telegram$/i, /^Telegram Desktop$/i],
    tweaks: [
      {
        id: "startup",
        name: "Desativar inicialização com o Windows",
        description: "Impede o Telegram de abrir silenciosamente na bandeja do sistema.",
        technical: "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run -> Telegram",
        impact: "Menor consumo de memória em segundo plano",
        reversible: true
      },
      {
        id: "cache",
        name: "Limpeza de cache de mídias",
        description: "Esvazia arquivos temporários e stickers sem apagar mensagens.",
        technical: "Telegram Desktop\\tdata\\temp",
        impact: "Libera centenas de megabytes em disco",
        isAction: true,
        reversible: false
      }
    ]
  },
  {
    id: "ubisoft",
    name: "Ubisoft Connect",
    tag: null,
    icon: "ubisoft",
    category: "Games",
    description: "Impede inicialização em segundo plano da Ubisoft e limpa arquivos de log e cache.",
    featureTags: ["Inicialização", "WebCache", "Logs"],
    detect: () => [
      path.join(PROGRAM_FILES_X86, "Ubisoft", "Ubisoft Game Launcher"),
      path.join(LOCAL_APPDATA, "Ubisoft Game Launcher")
    ].some((p) => fs.existsSync(p)),
    getCachePaths: () => [
      path.join(LOCAL_APPDATA, "Ubisoft Game Launcher", "spool"),
      path.join(LOCAL_APPDATA, "Ubisoft Game Launcher", "logs")
    ],
    startupPatterns: [/^Uplay$/i, /^UbisoftConnect$/i],
    tweaks: [
      {
        id: "startup",
        name: "Desativar inicialização no boot",
        description: "Impede que o Ubisoft Connect seja iniciado automaticamente.",
        technical: "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run -> Uplay",
        impact: "Boot mais ágil e menos serviços em segundo plano",
        reversible: true
      },
      {
        id: "cache",
        name: "Limpar cache e logs de sessão",
        description: "Esvazia arquivos temporários do launcher da Ubisoft.",
        technical: "Ubisoft Game Launcher\\logs",
        impact: "Recupera espaço e previne travamentos de login",
        isAction: true,
        reversible: false
      }
    ]
  }
];

// Monta lista completa de aplicativos com métricas e status
async function buildAppsList(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && appsListCache && now - lastAppsScanTime < CACHE_TTL_MS) {
    return appsListCache;
  }

  const state = loadAppsState();
  const startupEntries = await getStartupRunEntries();

  let totalCacheBytes = 0;
  let installedCount = 0;
  let optimizedCount = 0;
  let pendingCount = 0;

  const appPromises = APP_DEFINITIONS.map(async (def) => {
    const isInstalled = Boolean(await def.detect());
    if (!isInstalled) {
      return {
        id: def.id,
        name: def.name,
        tag: def.tag,
        icon: def.icon,
        category: def.category || "Utilitários",
        description: def.description,
        featureTags: def.featureTags || [],
        installed: false,
        optimized: false,
        pending: false,
        cacheBytes: 0,
        cacheFormatted: "0 B em cache",
        hasStartup: false,
        tweaks: (def.tweaks || []).map((t) => ({ ...t, active: false }))
      };
    }

    installedCount += 1;

    // Mede tamanho do cache das pastas com concorrência limitada
    const cacheDirs = await def.getCachePaths();
    const dirSizes = await Promise.all(cacheDirs.map((d) => getFolderSizeBytes(d, 3)));
    const appCacheBytes = dirSizes.reduce((a, b) => a + b, 0);
    totalCacheBytes += appCacheBytes;

    // Verifica inicialização ativa no Run
    const [startup] = startupPolicy.active(def, startupEntries);
    const hasStartup = Boolean(startup);
    const hasStartupBackup = startupPolicy.saved(def, state).length > 0;

    // Avalia cada tweak individualmente
    const appStateTweaks = state.tweaks[def.id] || {};
    const evaluatedTweaks = (def.tweaks || []).map((tweak) => {
      let isActive = false;
      if (tweak.id === "startup") {
        // Tweak ativo significa que startup foi desativado (não está no Run)
        isActive = !hasStartup;
      } else if (tweak.id === "background" || tweak.id === "startup_boost") {
        isActive = Boolean(appStateTweaks[tweak.id]);
      } else if (tweak.id === "hags") {
        isActive = Boolean(appStateTweaks[tweak.id]);
      } else if (tweak.id === "gpu_perf") {
        isActive = Boolean(appStateTweaks[tweak.id]);
      } else if (tweak.isAction) {
        isActive = false; // Ações não têm estado persistente
      } else {
        isActive = Boolean(appStateTweaks[tweak.id]);
      }

      return {
        ...tweak,
        active: isActive,
        // Nada para pausar nem para devolver: o app já não abre com o Windows.
        locked: tweak.id === "startup" && !hasStartup && !hasStartupBackup
      };
    });

    // Um app é considerado otimizado quando todos os seus tweaks reversíveis estão ativos
    const reversibleTweaks = evaluatedTweaks.filter((t) => t.reversible);
    const allReversibleActive = reversibleTweaks.length > 0
      ? reversibleTweaks.every((t) => t.active)
      : Boolean(state.optimized[def.id]);

    const isOptimized = allReversibleActive;

    if (isOptimized) {
      optimizedCount += 1;
    } else {
      pendingCount += 1;
    }

    return {
      id: def.id,
      name: def.name,
      tag: def.tag,
      icon: def.icon,
      category: def.category || "Utilitários",
      description: def.description,
      featureTags: def.featureTags || [],
      installed: true,
      optimized: isOptimized,
      pending: !isOptimized,
      cacheBytes: appCacheBytes,
      cacheFormatted: `${formatBytes(appCacheBytes)} em cache`,
      hasStartup,
      canRevert: hasStartupBackup || reversibleTweaks.some((t) => t.id !== "startup" && t.active),
      startupKey: startup?.keyName || null,
      startupVal: startup?.value || null,
      tweaks: evaluatedTweaks
    };
  });

  const resolvedApps = await Promise.all(appPromises);

  // Ordena: instalados primeiro, depois por nome
  resolvedApps.sort((a, b) => {
    if (a.installed === b.installed) {
      return a.name.localeCompare(b.name);
    }
    return a.installed ? -1 : 1;
  });

  const response = {
    ok: true,
    stats: {
      installed: installedCount,
      optimized: optimizedCount,
      pending: pendingCount,
      totalApps: resolvedApps.length,
      totalCacheBytes,
      cacheFormatted: formatBytes(totalCacheBytes)
    },
    apps: resolvedApps
  };

  appsListCache = response;
  lastAppsScanTime = Date.now();
  return response;
}

const GRAPHICS_KEY = "HKLM\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers";
const GPU_PREF_KEY = "HKCU\\Software\\Microsoft\\DirectX\\UserGpuPreferences";
const POLICY_KEYS = {
  chrome: "HKCU\\Software\\Policies\\Google\\Chrome",
  edge: "HKCU\\Software\\Policies\\Microsoft\\Edge",
  brave: "HKCU\\Software\\Policies\\BraveSoftware\\Brave"
};
const POLICY_VALUES = { background: "BackgroundModeEnabled", startup_boost: "StartupBoostEnabled" };

async function regSet(key, name, type, value) {
  try {
    await regExec(["add", key, "/v", name, "/t", type, "/d", value, "/f"]);
  } catch (err) {
    console.error("[Apps] reg add:", err?.stderr || err?.message);
    throw Error("O Windows recusou a alteração no registro. Abra o painel como administrador e tente de novo.");
  }
}

// Apagar um valor que já não existe também é sucesso.
async function regUnset(key, name) {
  try {
    await regExec(["delete", key, "/v", name, "/f"]);
  } catch (_) {
    if (await regExec(["query", key, "/v", name]).then(() => true, () => false))
      throw Error("O Windows não deixou desfazer o ajuste no registro. Abra o painel como administrador e tente de novo.");
  }
}

// Aplica ou desfaz um ajuste e atualiza o estado em memória. Lança erro com texto para o usuário.
async function applyTweak(def, state, tweakId, enable) {
  const tweaks = (state.tweaks[def.id] ||= {});
  const backup = (state.backups[def.id] ||= {});
  if (tweakId === "startup") {
    const changed = await startupPolicy.update(def, state, enable, startupIO);
    if (!changed && !enable) throw Error(`O painel não tem uma inicialização do ${def.name} guardada. Ative nas opções do próprio programa.`);
  } else if (POLICY_VALUES[tweakId] && POLICY_KEYS[def.id]) {
    if (enable) await regSet(POLICY_KEYS[def.id], POLICY_VALUES[tweakId], "REG_DWORD", "0");
    else await regUnset(POLICY_KEYS[def.id], POLICY_VALUES[tweakId]);
  } else if (tweakId === "hags") {
    if (enable) {
      // null = o valor não existia e deve sumir de novo ao reverter.
      if (!tweaks.hags && backup.hags === undefined) backup.hags = await getRegistryDword(GRAPHICS_KEY, "HwSchMode");
      await regSet(GRAPHICS_KEY, "HwSchMode", "REG_DWORD", "2");
    } else {
      if (backup.hags == null) await regUnset(GRAPHICS_KEY, "HwSchMode");
      else await regSet(GRAPHICS_KEY, "HwSchMode", "REG_DWORD", String(backup.hags));
      delete backup.hags;
    }
  } else if (tweakId === "gpu_perf") {
    if (enable) {
      const obsPath = await resolveObsExePath();
      if (!obsPath) throw Error("O OBS não foi encontrado neste PC. Atualize a lista de aplicativos.");
      await regSet(GPU_PREF_KEY, obsPath, "REG_SZ", "GpuPreference=2;");
      backup.obsExePath = obsPath;
    } else {
      const obsPath = backup.obsExePath || await resolveObsExePath();
      if (obsPath) await regUnset(GPU_PREF_KEY, obsPath);
      await regUnset(GPU_PREF_KEY, "obs64.exe");
      delete backup.obsExePath;
    }
  } else {
    throw Error("Ajuste não disponível para este aplicativo.");
  }
  tweaks[tweakId] = enable;
}

const reversibleOf = (def) => (def.tweaks || []).filter((t) => t.reversible).map((t) => t.id);

// Um ajuste que falha não impede os outros; o que deu certo fica salvo.
async function applyMany(def, state, ids, enable) {
  const errors = [];
  for (const id of ids) {
    try {
      await applyTweak(def, state, id, enable);
    } catch (err) {
      errors.push(err.message);
    }
  }
  state.optimized[def.id] = reversibleOf(def).every((id) => state.tweaks[def.id]?.[id]);
  saveAppsState(state);
  appsListCache = null;
  return errors.length ? `${def.name}: ${[...new Set(errors)].join(" ")}` : null;
}

// Aplicação de ajuste individual
function toggleAppTweak(appId, tweakId, enable) {
  return withAppsLock(() => toggleAppTweakUnsafe(appId, tweakId, enable));
}

async function toggleAppTweakUnsafe(appId, tweakId, enable) {
  const def = APP_DEFINITIONS.find((a) => a.id === appId);
  if (!def) return { ok: false, error: "Aplicativo não suportado." };
  const error = await applyMany(def, loadAppsState(), [tweakId], enable);
  return error ? { ok: false, error } : { ok: true, message: `Ajuste atualizado para ${def.name}.` };
}

// Otimiza todos os tweaks de um aplicativo
function optimizeApp(appId) {
  return withAppsLock(() => optimizeAppUnsafe(appId));
}

async function optimizeAppUnsafe(appId) {
  const def = APP_DEFINITIONS.find((a) => a.id === appId);
  if (!def) return { ok: false, error: "Aplicativo não suportado." };

  // O Edge não mostra a chave de inicialização, mas a entrada dele também é pausada.
  const ids = new Set([...(def.startupPatterns?.length ? ["startup"] : []), ...reversibleOf(def)]);
  const error = await applyMany(def, loadAppsState(), ids, true);
  if (error) return { ok: false, error };

  try {
    await recordChange({
      id: `app_opt_${def.id}_${Date.now()}`,
      type: "app_optimization",
      appId: def.id,
      appName: def.name,
      description: `Otimização completa aplicada para ${def.name}.`,
      date: new Date().toISOString()
    });
  } catch (_) {}

  appsListCache = null;
  return { ok: true, message: `Ajustes aplicados com sucesso para ${def.name}.` };
}

// Reversão de todos os tweaks de um aplicativo
function revertApp(appId) {
  return withAppsLock(() => revertAppUnsafe(appId));
}

async function revertAppUnsafe(appId) {
  const def = APP_DEFINITIONS.find((a) => a.id === appId);
  if (!def) return { ok: false, error: "Aplicativo não suportado." };

  const state = loadAppsState();
  const applied = reversibleOf(def).filter((id) => id !== "startup" && state.tweaks[appId]?.[id]);
  if (startupPolicy.saved(def, state).length) applied.unshift("startup");
  else if (state.tweaks[appId]) delete state.tweaks[appId].startup;
  const error = await applyMany(def, state, applied, false);
  if (error) return { ok: false, error };

  return { ok: true, message: `Configurações restauradas com sucesso para ${def.name}.` };
}

// Limpeza de cache de um app
function cleanAppCache(appId) {
  return withAppsLock(() => cleanAppCacheUnsafe(appId));
}

async function cleanAppCacheUnsafe(appId) {
  const def = APP_DEFINITIONS.find((a) => a.id === appId);
  if (!def) return { ok: false, error: "Aplicativo não suportado." };

  const cacheDirs = await def.getCachePaths();
  let totalCleanedBytes = 0;
  let totalDeletedFiles = 0;

  for (const dir of cacheDirs) {
    const res = await cleanFolderFiles(dir, true);
    totalCleanedBytes += res.cleanedBytes;
    totalDeletedFiles += res.deletedFiles;
  }

  appsListCache = null;

  return {
    ok: true,
    cleanedBytes: totalCleanedBytes,
    deletedFiles: totalDeletedFiles,
    formatted: formatBytes(totalCleanedBytes),
    message: `Cache do ${def.name} limpo: ${formatBytes(totalCleanedBytes)} liberados.`
  };
}

// Limpeza de cache de todos os apps instalados
function cleanAllAppsCache() {
  return withAppsLock(() => cleanAllAppsCacheUnsafe());
}

async function cleanAllAppsCacheUnsafe() {
  let totalCleanedBytes = 0;
  let totalDeletedFiles = 0;

  for (const def of APP_DEFINITIONS) {
    if (await def.detect()) {
      const cacheDirs = await def.getCachePaths();
      for (const dir of cacheDirs) {
        const res = await cleanFolderFiles(dir, true);
        totalCleanedBytes += res.cleanedBytes;
        totalDeletedFiles += res.deletedFiles;
      }
    }
  }

  appsListCache = null;

  return {
    ok: true,
    cleanedBytes: totalCleanedBytes,
    deletedFiles: totalDeletedFiles,
    formatted: formatBytes(totalCleanedBytes),
    message: `Limpeza geral concluída: ${formatBytes(totalCleanedBytes)} liberados.`
  };
}

// ============================================================
// REGISTRO DE HANDLERS IPC
// ============================================================
function registerAppsHandlers(ipcMain) {
  ipcMain.handle("memory:startup-list",()=>withAppsLock(async()=>{
    const entries=await getStartupRunEntries(true);
    return {ok:true,apps:startupPolicy.list(APP_DEFINITIONS,loadAppsState(),entries)};
  }));
  if (!ipcMain || typeof ipcMain.handle !== "function") {
    throw new TypeError("ipcMain não foi fornecido corretamente.");
  }

  ipcMain.handle("apps:list", async (_event, payload = {}) => {
    return await buildAppsList(Boolean(payload?.force));
  });

  ipcMain.handle("apps:optimize", async (_event, payload = {}) => {
    const appId = String(payload?.appId || "").trim();
    if (!appId) return { ok: false, error: "appId não informado." };
    if (appId === "all") {
      const list = await buildAppsList();
      for (const item of list.apps) {
        if (item.installed && !item.optimized) {
          await optimizeApp(item.id);
        }
      }
      return { ok: true, message: "Todos os aplicativos instalados foram otimizados com sucesso!" };
    }
    return await optimizeApp(appId);
  });

  ipcMain.handle("apps:revert", async (_event, payload = {}) => {
    const appId = String(payload?.appId || "").trim();
    if (!appId) return { ok: false, error: "appId não informado." };
    if (appId === "all") {
      const list = await buildAppsList();
      for (const item of list.apps) {
        if (item.installed && item.optimized) {
          await revertApp(item.id);
        }
      }
      return { ok: true, message: "Todos os ajustes foram revertidos aos padrões!" };
    }
    return await revertApp(appId);
  });

  ipcMain.handle("apps:toggleTweak", async (_event, payload = {}) => {
    const { appId, tweakId, enable } = payload || {};
    if (!appId || !tweakId) return { ok: false, error: "Parâmetros inválidos." };
    return await toggleAppTweak(appId, tweakId, Boolean(enable));
  });

  ipcMain.handle("apps:cleanCache", async (_event, payload = {}) => {
    const appId = String(payload?.appId || "").trim();
    if (!appId) return { ok: false, error: "appId não informado." };
    if (appId === "all") {
      return await cleanAllAppsCache();
    }
    return await cleanAppCache(appId);
  });

  console.log("[Apps] Handlers apps:* registrados com sucesso.");
}

module.exports = {
  registerAppsHandlers,
  buildAppsList,
  optimizeApp,
  revertApp,
  toggleAppTweak,
  cleanAppCache,
  cleanAllAppsCache,
  withAppsLock,
  saveAppsState,
};
