const { contextBridge, ipcRenderer } = require("electron");

// Lista restrita e unificada de canais IPC permitidos
const validInvokeChannels = new Set([
  // Limpeza e Manutenção
  "cleanup:list",
  "cleanup:get",
  "get-cleanup-tasks",
  "cleanup:run",
  "cleanup:scan",
  "cleanup:cancel",
  "smart_scan",

  // Jogos e Perfis
  "games:list",
  "games:discover",
  "games:add",
  "games:cancel-discovery",
  "games:graphics",
  "games:configure",
  "network:lowest-ping",
  "network:link-check",
  "network:quality",
  "fps:review",
  "fps:test-change",
  "games:apply",

  // Aplicativos e Inicialização
  "apps:list",
  "apps:optimize",
  "apps:revert",
  "apps:cleanCache",
  "apps:toggleTweak",

  // Otimizações e Tweaks
  "opt:list",
  "opt:apply",
  "opt:revert",
  "opt:resetDefault",
  "opt:enableShortcut",
  "opt:status",
  "opt:get-audit-logs",
  "apply_tweak",
  "undo_change",
  "change_log:get",
  "run-sata-optimization",
  "optimization:hardwareStatus",
  "memory:standbylist",
  "memory:compression",
  "memory:xmp-status",
  "memory:usage",
  "boost:status",
  "boost:save",
  "boost:scan",
  "diagnostic:run",
  "diagnostic:last",
  "memory:top-apps",
  "memory:priorities",
  "memory:settings",
  "memory:close-app",
  "memory:open-startup",
  "routing:paths",
  "routing:pin-path",
  "routing:restore-path",
  "routing:path-status",

  // Serviços e Drivers
  "services:list",
  "services:set",
  "drivers:detect",
  "drivers:scan",
  "drivers:update",
  "list-driver-updates",
  "install-driver-updates",

  // Rede
  "network:scan",
  "panel:render-mode",
  "panel:set-render-mode",
  "network:get-adapters",
  "network:get-details",
  "network:benchmark-dns",
  "network:cancel-dns",
  "network:dns-history",
  "network:set-dns",
  "network:restore-dns",
  "network:get-dns-audit-logs",
  "network:flush-dns",
  "network:renew-ip",
  "network:reset-winsock",
  "network:reset-tcpip",
  "network:fixed-ip-adapters",

  // Smart Routing Engine
  "routing:detect-games",
  "routing:detect-connections",
  "routing:test-target",
  "routing:benchmark-multi",
  "routing:test-mtu",
  "routing:traceroute",
  "routing:cancel-traceroute",
  "routing:probe-pops",
  "routing:ping-once",
  "routing:bufferbloat-test",
  "routing:cancel-bufferbloat",
  "routing:get-relays",
  "routing:test-relays",
  "routing:apply-relay-routing",
  "routing:get-relay-status",
  "routing:disable-relay-routing",
  "routing:get-audit-logs",

  // Software / Debloater / Uninstaller
  "software:scan",
  "software:update",
  "debloater:scan",
  "debloater:remove",
  "uninstaller:scan",
  "uninstaller:uninstall",
  "uninstaller:leftovers",
  "uninstaller:remove-leftovers",
  "uninstaller:backups",
  "uninstaller:restore-registry",
  "uninstaller:disk-usage",
  "uninstaller:cancel-disk-usage",
  "uninstaller:show-in-folder",

  // Reparo do Sistema
  "system:repair",

  // Registro
  "registry:scan",
  "registry:fix",
  "registry:cancel",
  "registry:backup",
  "registry:restore",

  // Janela
  "window:minimize",
  "window:maximize",
  "window:close",

  // Hardware e Sistema
  "hardware:info",
  "get-hardware-info",
  "system:info",
  "system:ping",
  "system:bios-diagnostics",
  "system:health-scan",
  "system:log",
  "system:isAdmin",
  "system:restart-admin",
  "disk:list",
  "disk:kinds",
  "disk:defrag",
  "disk:reservedStorageStatus",
  "disk:setReservedStorage",
  "gpu:info",
  "advisor:pc",
  "advisor:mouse",
  "advanced:driver-latency",
  "advanced:msi-list",
  "advanced:msi-change",
  "advanced:hags-status",
  "advanced:hags-set",
  "display:status",
  "display:set-hz",
  "display:confirm",
  "gpu:select-game",
  "gpu:preference",
  "gpu:open-settings",
  "power_manager:getPlans",
  "power_manager:setPlan",
  "power_manager:createRaulPlan",

  // Benchmarking & Links Externos
  "benchmark:start-presentmon",
  "benchmark:history",
  "recovery:review",
  "recovery:restore",
  "recovery:export",
  "network:monitor-sample",
  "network:monitor-history",
  "fortnite:inspect",
  "fortnite:configure",
  "fortnite:profiles",
  "memory:startup-list",
  "app:openExternal",

  // Backups & Snapshots
  "backup:create",
  "backup:restore",
  "backup:create-full",
  "backup:list",
  "backup:verify-integrity",
  "backup:restore-item",
  "backup:restore-full",
  "backup:delete",
  "backup:create-restore-point",
  "backup:open-folder",

  // Componentes do Windows
  "components:list",
  "components:install",
  "components:verify",

  // Diagnóstico Avançado & Segurança do Sistema
  "system:full-diagnostic",
  "system:security-audit",

  // Termos de Uso & Responsabilidade Jurídica
  "terms:get",
  "terms:record-acceptance",
  "terms:get-history",
  "terms:check-status",

  // Compatibilidade de Tweaks
  "tweaks:compatibility-matrix",

  // Desbloqueio Comunitário — Supremacy x Raul Otimização (somente leitura/submissão, sem moderação admin no cliente)
  "unlock:get-status",
  "unlock:open-discord",
  "unlock:submit-request",
  "unlock:recheck-status",

  // Sistema de Entitlements (somente leitura/consulta no renderer — atualização vem exclusivamente do backend assinado)
  "entitlements:get-all",
  "entitlements:check",
  "entitlements:get-account-summary",

  // Sistema de Autenticação Web SSO & Sessão Segura
  "auth:start-web-login",
  "auth:cancel-web-login",
  "auth:pull-latest-login",
  "auth:get-session",
  "auth:refresh-permissions",
  "auth:logout",

  // Atualização do próprio painel (releases do GitHub)
  "panel-update:check",
  "panel-update:download",
  "panel-update:cancel",
  "panel-update:install",

  // OBS leve (apoiadores)
  "obs:status",
  "obs:usage",
  "obs:install",
  "obs:configure",
  "obs:launch",
  "obs:remove",
  "obs:cancel",
]);

const validEventChannels = new Set([
  "cleanup:run:progress",
  "opt:progress",
  "services:progress",
  "drivers:progress",
  "hardware:info",
  "registry:progress",
  "routing:traceroute-hop",
  "games:discovery-progress",
  "benchmark:progress",
  "network:dns-progress",
  "panel:economy",
  "routing:bufferbloat-progress",
  "components:progress",
  "auth:state-changed",
  "panel-update:progress",
  "obs:progress",
]);

const safeInvoke = (channel, ...args) => {
  if (!validInvokeChannels.has(channel)) {
    console.warn(`[IPC Bloqueado] Canal não autorizado: ${channel}`);
    return Promise.reject(new Error(`Canal não autorizado: ${channel}`));
  }
  return ipcRenderer.invoke(channel, ...args);
};

const safeOn = (channel, listener) => {
  if (!validEventChannels.has(channel)) return () => {};
  if (typeof listener !== "function") return () => {};

  const wrapped = (_e, ...args) => {
    try {
      listener(...args);
    } catch (err) {
      console.error("[Preload Listener Error]", err);
    }
  };

  ipcRenderer.on(channel, wrapped);
  return () => ipcRenderer.removeListener(channel, wrapped);
};

const safeApi = {
  invoke: safeInvoke,
  on: safeOn,

  minimize: () => safeInvoke("window:minimize"),
  maximize: () => safeInvoke("window:maximize"),
  close: () => safeInvoke("window:close"),

  getTweaks: () => safeInvoke("opt:list"),
  getServices: () => safeInvoke("services:list"),
  getCleanupTasks: () => safeInvoke("cleanup:list"),
  getHardwareInfo: () => safeInvoke("get-hardware-info"),
  runSataOptimization: () => safeInvoke("run-sata-optimization"),
  smartScan: () => safeInvoke("smart_scan"),
  openExternal: (url) => safeInvoke("app:openExternal", url),
  log: (level, message) => safeInvoke("system:log", { level, message }),

  auth: {
    startWebLogin: () => safeInvoke("auth:start-web-login"),
    cancelWebLogin: () => safeInvoke("auth:cancel-web-login"),
    pullLatestLogin: () => safeInvoke("auth:pull-latest-login"),
    getSession: () => safeInvoke("auth:get-session"),
    refreshPermissions: () => safeInvoke("auth:refresh-permissions"),
    logout: () => safeInvoke("auth:logout"),
    onAuthStateChanged: (cb) => safeOn("auth:state-changed", cb),
  },
};

contextBridge.exposeInMainWorld("api", safeApi);
contextBridge.exposeInMainWorld("electron", safeApi);
contextBridge.exposeInMainWorld("electronAPI", safeApi);
