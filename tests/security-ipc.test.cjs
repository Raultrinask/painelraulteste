const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { registerDiskHandlers } = require("../src/electron/handlers/disk.cjs");
const { registerServicesHandlers } = require("../src/electron/handlers/services.cjs");
const { registerDebloaterHandlers } = require("../src/electron/handlers/debloater.cjs");
const { registerUninstallerHandlers } = require("../src/electron/handlers/uninstaller.cjs");
const { registerNetworkHandlers } = require("../src/electron/handlers/network.cjs");
const {
  assertInsideBackupRoot,
  restoreBackupItem,
} = require("../src/electron/handlers/backupManager.cjs");
const { getScriptPath } = require("../src/electron/handlers/_runner.cjs");
const { safeCleanTempDir } = require("../src/electron/handlers/smartClean.cjs");
const { parseDiscordMessageLink } = require("../src/electron/handlers/communityUnlock.cjs");
const { TWEAKS: ELECTRON_TWEAKS } = require("../src/electron/handlers/optimization.cjs");
const { withAppsLock, saveAppsState } = require("../src/electron/handlers/apps.cjs");
const { pathToFileURL } = require("node:url");

function createMockIpc() {
  const handlers = new Map();
  return {
    handlers,
    ipcMain: {
      handle: (channel, fn) => handlers.set(channel, fn),
      removeHandler: (channel) => handlers.delete(channel),
    },
  };
}

test("preload.cjs não expõe canais de bypass ou relaunch perigosos e inclui canais ativos", () => {
  const preload = fs.readFileSync(path.join(__dirname, "../src/electron/preload.cjs"), "utf8");
  assert.equal(preload.includes("entitlements:set-plan"), false);
  assert.equal(preload.includes("unlock:admin-action"), false);
  assert.equal(preload.includes("app:relaunch"), false);

  for (const ch of [
    "routing:probe-pops",
    "routing:ping-once",
    "routing:bufferbloat-test",
    "routing:cancel-bufferbloat",
    "routing:bufferbloat-progress",
    "change_log:get",
  ]) {
    assert.ok(preload.includes(`"${ch}"`), `preload.cjs deve liberar canal ${ch}`);
  }
});

test("main.cjs força isolamento de sandbox, navegação/permissões e index.html impõe CSP estrita", () => {
  const main = fs.readFileSync(path.join(__dirname, "../src/electron/main.cjs"), "utf8");
  const indexHtml = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
  assert.ok(main.includes("sandbox: true"));
  assert.ok(main.includes("contextIsolation: true"));
  assert.ok(main.includes("nodeIntegration: false"));
  assert.ok(main.includes("setWindowOpenHandler"));
  assert.ok(main.includes("setPermissionRequestHandler"));
  assert.ok(main.includes("app.requestSingleInstanceLock()"));
  assert.equal(main.includes("enableRemoteModule"), false);
  assert.ok(indexHtml.includes("Content-Security-Policy"));
  assert.ok(indexHtml.includes("script-src 'self'"));
});

test("handlers IPC rejeitam payloads de injeção e traversal sem executar comandos", async () => {
  const { handlers, ipcMain } = createMockIpc();
  registerDiskHandlers(ipcMain);
  registerServicesHandlers(ipcMain, () => null);
  registerDebloaterHandlers(ipcMain, () => "unused");
  registerUninstallerHandlers(ipcMain, () => "unused");
  registerNetworkHandlers(ipcMain, () => "unused");

  const defragRes = await handlers.get("disk:defrag")({}, { drive: "C; calc.exe" });
  assert.equal(defragRes.ok, false);

  const svcBadId = await handlers.get("services:set")({}, { id: "Spooler; whoami", state: "manual" });
  assert.equal(svcBadId.ok, false);

  const svcBadState = await handlers.get("services:set")({}, { id: "DiagTrack", state: "invalid_state" });
  assert.equal(svcBadState.ok, false);

  const debEmpty = await handlers.get("debloater:remove")({}, []);
  assert.equal(debEmpty.ok, false);

  const debInjection = await handlers.get("debloater:remove")({}, ["Microsoft.Xbox; whoami"]);
  assert.equal(debInjection.ok, false);

  const uninstEmpty = await handlers.get("uninstaller:uninstall")({}, "");
  assert.equal(uninstEmpty.ok, false);

  const uninstTooLong = await handlers.get("uninstaller:uninstall")({}, "a".repeat(300));
  assert.equal(uninstTooLong.ok, false);

  const dnsBad = await handlers.get("network:set-dns")({}, { provider: "custom", interfaceIndex: 1, primary: "1.2.3.999" });
  assert.equal(dnsBad.ok, false);

  const ipv6Inject1 = await handlers.get("network:set-dns")({}, {
    provider: "custom",
    interfaceIndex: 1,
    primary: "1.1.1.1",
    primaryIpv6: "::' ; calc.exe #",
  });
  assert.equal(ipv6Inject1.ok, false);

  const ipv6Inject2 = await handlers.get("network:set-dns")({}, {
    provider: "custom",
    interfaceIndex: 1,
    primary: "1.1.1.1",
    secondaryIpv6: "fe80:%a'; whoami",
  });
  assert.equal(ipv6Inject2.ok, false);

  const renewInject = await handlers.get("network:renew-ip")({}, { adapterName: "/release" });
  assert.equal(renewInject.ok, false);

  const renewInject2 = await handlers.get("network:renew-ip")({}, { adapterName: "-all" });
  assert.equal(renewInject2.ok, false);

  assert.throws(() => getScriptPath("../package.json"));
  assert.throws(() => getScriptPath("evil.exe"));

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "raul-backup-guard-"));
  try {
    assert.throws(() => assertInsideBackupRoot("../../Windows/System32", tmpRoot, false));

    // Backup adulterado deve ser bloqueado antes de restaurar
    const backupDir = path.join(tmpRoot, "backup_2026-12-15_tamper");
    fs.mkdirSync(backupDir, { recursive: true });
    const servFile = path.join(backupDir, "services-snapshot.json");
    const validContent = JSON.stringify([{ name: "DiagTrack", startType: "manual" }]);
    const expectedSha = require("crypto").createHash("sha256").update(validContent, "utf8").digest("hex");
    fs.writeFileSync(servFile, validContent + " /* tampered */", "utf8");
    fs.writeFileSync(
      path.join(backupDir, "manifest.json"),
      JSON.stringify({
        timestamp: new Date().toISOString(),
        items: [{ category: "services", file: "services-snapshot.json", sha256: expectedSha }],
      }),
      "utf8"
    );
    const restoreTampered = await restoreBackupItem(backupDir, "services", { customDir: tmpRoot });
    assert.equal(restoreTampered.ok, false);
    assert.match(restoreTampered.error || restoreTampered.message, /SHA-256|assinatura|autentic/i);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("safeCleanTempDir limpa arquivos temporários mas preserva alvo de junction/symlink", async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "raul-smartclean-test-"));
  const tempRoot = path.join(base, "temp");
  const protectedDir = path.join(base, "protected-target");
  const subDir = path.join(tempRoot, "empty-sub");
  fs.mkdirSync(subDir, { recursive: true });
  fs.mkdirSync(protectedDir, { recursive: true });

  const regularFile = path.join(tempRoot, "junk.tmp");
  const protectedFile = path.join(protectedDir, "keep.txt");
  fs.writeFileSync(regularFile, "temp-data", "utf8");
  fs.writeFileSync(protectedFile, "do-not-delete", "utf8");

  const junctionPath = path.join(tempRoot, "link-to-protected");
  fs.symlinkSync(protectedDir, junctionPath, "junction");

  try {
    const res = await safeCleanTempDir(tempRoot);
    assert.equal(res.deletedFiles, 1);
    assert.equal(fs.existsSync(regularFile), false);
    assert.equal(fs.existsSync(subDir), false);
    assert.equal(fs.existsSync(protectedFile), true, "Arquivo dentro do alvo da junction NÃO pode ser apagado");
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test("Block 5: parseDiscordMessageLink, trava de apps/otimização e catálogo único de 37 tweaks", async () => {
  // 1. Parser de links de mensagem Discord
  const parsed = parseDiscordMessageLink("https://discord.com/channels/123456789012345678/234567890123456789/345678901234567890");
  assert.deepEqual(parsed, {
    guildId: "123456789012345678",
    channelId: "234567890123456789",
    messageId: "345678901234567890",
  });
  assert.deepEqual(parseDiscordMessageLink("https://evil.example/1/2/3"), {
    guildId: null,
    channelId: null,
    messageId: null,
  });

  // 2. Paridade 1-para-1 entre tweaksCatalog.js (frontend) e optimization.cjs (backend Electron)
  const catalogUrl = pathToFileURL(path.resolve(__dirname, "../src/config/tweaksCatalog.js")).href;
  const { TWEAKS_CATALOG } = await import(catalogUrl);
  assert.equal(TWEAKS_CATALOG.length, 37);
  assert.equal(ELECTRON_TWEAKS.length, 37);
  const frontIds = new Set(TWEAKS_CATALOG.map((t) => t.id));
  const backIds = new Set(ELECTRON_TWEAKS.map((t) => t.id));
  assert.deepEqual([...frontIds].sort(), [...backIds].sort(), "Catálogo do frontend deve espelhar os 37 IDs do backend");

  // 3. Mutex serializado de apps.cjs e persistência atômica
  const order = [];
  await Promise.all([
    withAppsLock(async () => {
      order.push("start-1");
      await new Promise((r) => setTimeout(r, 25));
      order.push("end-1");
    }),
    withAppsLock(async () => {
      order.push("start-2");
      order.push("end-2");
    }),
  ]);
  assert.deepEqual(order, ["start-1", "end-1", "start-2", "end-2"]);

  const stateTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "raul-apps-state-"));
  const stateTarget = path.join(stateTmpDir, "apps-state.json");
  try {
    saveAppsState({ optimized: { discord: true }, tweaks: {}, backups: {} }, stateTarget);
    const saved = JSON.parse(fs.readFileSync(stateTarget, "utf8"));
    assert.equal(saved.optimized.discord, true);
    assert.equal(fs.readdirSync(stateTmpDir).filter((f) => f.endsWith(".tmp")).length, 0);
  } finally {
    fs.rmSync(stateTmpDir, { recursive: true, force: true });
  }

  // 4. Trava de concorrência em optimization.cjs e system:repair no main.cjs
  const optSrc = fs.readFileSync(path.resolve(__dirname, "../src/electron/handlers/optimization.cjs"), "utf8");
  const mainSrc = fs.readFileSync(path.resolve(__dirname, "../src/electron/main.cjs"), "utf8");
  assert.ok(optSrc.includes("optInFlight"), "optimization.cjs deve bloquear execuções simultâneas");
  assert.ok(mainSrc.includes("repairInFlight"), "main.cjs deve bloquear execuções simultâneas de system:repair");
});

test("a restauração do Registro bloqueia um manifesto legado no perfil", async (t) => {
  const { registerRegistryHandlers } = require("../src/electron/handlers/registry.cjs");
  const handlers = new Map();
  registerRegistryHandlers({ handle: (name, fn) => handlers.set(name, fn) }, () => "unused");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "raul-registry-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const backupFile = path.join(dir, "manifest.json");
  fs.writeFileSync(backupFile, JSON.stringify({ exports: [] }));
  const result = await handlers.get("registry:restore")({}, { backupFile });
  assert.equal(result.ok, false);
  assert.match(result.error, /assinado/i);
});

test("operações privilegiadas não usam scripts de rede temporários nem Winget do PATH", () => {
  const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
  for (const handler of ["network", "networkOptimizer"]) {
    const code = read("src/electron/handlers/" + handler + ".cjs");
    assert.match(code, /runElevatedNetworkScript\(psScript,/);
    assert.doesNotMatch(code, /tmpScript|Start-Process/);
  }
  const winget = read("resources/scripts/scan-software.ps1");
  assert.match(winget, /Microsoft\.DesktopAppInstaller_8wekyb3d8bbwe/);
  assert.match(winget, /Get-AuthenticodeSignature/);
  assert.doesNotMatch(winget, /(?:Get-Command|&) winget\.exe/i);
  // Programas do perfil aparecem na lista, mas o comando deles nunca herda a elevação do painel.
  assert.match(read("resources/scripts/scan-uninstaller.ps1"), /\[Microsoft\.Win32\.Registry\]::CurrentUser/);
  const uninstall = read("resources/scripts/uninstall-program.ps1");
  assert.match(uninstall, /if \(\$isAdmin -and \$fromProfile\) \{\s*\$exitCode = Invoke-WithoutElevation/);
  assert.match(uninstall, /-RunLevel Limited/);
  assert.equal((uninstall.match(/Start-Process @procArgs/g) || []).length, 1);
  assert.doesNotMatch(uninstall, /Get-Command/);
});

test("IPC aceita apenas o quadro principal do painel ativo", () => {
  const { trustedSender, ENTRY } = require("../src/electron/interfaceLoader.cjs");
  const frame = { url: ENTRY + "#/home" };
  const contents = { mainFrame: frame, isDestroyed: () => false };
  const event = { sender: contents, senderFrame: frame };
  assert.equal(trustedSender(event, contents, __dirname), true);
  assert.equal(trustedSender({ ...event, sender: {} }, contents, __dirname), false);
  assert.equal(trustedSender({ ...event, senderFrame: { ...frame } }, contents, __dirname), false);
  frame.url = "https://example.org/";
  assert.equal(trustedSender(event, contents, __dirname), false);
  frame.url = "http://localhost:5173/";
  assert.equal(trustedSender(event, contents, __dirname), false);
  assert.equal(trustedSender(event, contents, __dirname, true), true);
});

test("a correção exige um identificador emitido pelo último diagnóstico do Registro", async () => {
  const { registerRegistryHandlers } = require("../src/electron/handlers/registry.cjs");
  const handlers = new Map();
  let calls = 0;
  registerRegistryHandlers({ handle: (name, fn) => handlers.set(name, fn) }, () => { calls++; throw Error("unexpected"); });
  const issue = { id: "unscanned", category: "startup", action: "disable-startup", fixable: true,
    registryPath: "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run", valueName: "Test", valueData: "test" };
  const result = await handlers.get("registry:fix")({ sender: {} }, { issues: [issue] });
  assert.equal(result.ok, false);
  assert.equal(result.changed, 0);
  assert.equal(calls, 0);
});

test("IPC bloqueia remoção e instalação sem direito VIP antes de executar comandos", async () => {
  const handlers = new Map();
  const ipc = { handle: (name, fn) => handlers.set(name, fn) };
  registerDebloaterHandlers(ipc, () => assert.fail("script não autorizado"));
  require("../src/electron/handlers/windowsComponents.cjs").registerWindowsComponentsHandlers(ipc);
  assert.equal((await handlers.get("debloater:remove")({}, ["Microsoft.Xbox"])).vipRequired, true);
  assert.equal((await handlers.get("components:install")({}, { componentIds: ["openal"] })).vipRequired, true);
});

test("Rede exige confirmação de adaptador, MTU, TCP, NIC e QoS", () => {
  const { confirmNetworkState } = require("../src/electron/handlers/networkOptimizer.cjs");
  const expected = { ifIndex: 3, adapterName: "LAN", mtu: 1500, tcp: { rss: "enabled" },
    nicProperties: [{ key: "eee", supported: true, registryValue: "0" }], qos: ["game.exe"] };
  const status = { ...expected, ok: true, qosSupported: true, qosPolicies: [{ appPath: "game.exe", dscp: 46 }] };
  confirmNetworkState(status, expected);
  for (const patch of [{ ok: false }, { adapterName: "VPN" }, { mtu: 1492 }, { tcp: {} }, { nicProperties: [] }, { qosSupported: false }, { qosPolicies: [] }]) {
    assert.throws(() => confirmNetworkState({ ...status, ...patch }, expected), /preservada/);
  }
});

test("Windows: caminho do PowerShell independe do ambiente herdado", { skip: process.platform !== "win32" }, () => {
  const modulePath = require.resolve("../src/electron/handlers/_powershell.cjs");
  const trusted = require(modulePath).getPowerShellPath();
  const actual = require("node:child_process").execFileSync(process.execPath,
    ["-e", `
      process.env.SystemRoot = process.env.WINDIR = "C:\\\\invalido";
      process.env.PATH = "";
      process.stdout.write(require(process.argv[1]).getPowerShellPath());
    `, modulePath], { encoding: "utf8" });
  assert.equal(actual, trusted);
  assert.ok(require("node:path").isAbsolute(actual));
});

test("API e portal empacotados ignoram o ambiente e o desenvolvimento mantém a configuração local", () => {
  const code = fs.readFileSync(require.resolve("../src/electron/handlers/_serverUrl.cjs"), "utf8");
  const official = "https://raul-otimizacao.raul-otimizacao-cloudflare.workers.dev";
  for (const isPackaged of [true, false]) {
    const env = { RAUL_API_URL: "https://api.invalid/", RAUL_PORTAL_URL: "https://site.invalid/" };
    const context = { module: {}, process: { versions: { electron: "test" }, env },
      require: () => ({ app: { isPackaged } }) };
    require("node:vm").runInNewContext(code, context);
    assert.equal(context.module.exports.API_URL, isPackaged ? official : "https://api.invalid");
    assert.equal(context.module.exports.SITE_URL, isPackaged ? official : "https://site.invalid");
  }
});

test("OpenAL verifica a assinatura do executável extraído antes de iniciar e limpa a pasta", async (t) => {
  const code = fs.readFileSync(require.resolve("../src/electron/handlers/windowsComponents.cjs"), "utf8");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "raul-component-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const handlers = new Map();
  const calls = [];
  const execFile = () => assert.fail("processo real não permitido");
  execFile[require("node:util").promisify.custom] = async (file, args, opts) => {
    assert.equal(file, "mock-shell");
    if (opts.env?.RAUL_EXTRACT_DIR) {
      fs.writeFileSync(path.join(opts.env.RAUL_EXTRACT_DIR, "oalinst.exe"), "fixture");
      calls.push("extract");
    } else if (opts.env?.RAUL_SIG_PATH) {
      assert.equal(path.basename(opts.env.RAUL_SIG_PATH), "oalinst.exe");
      calls.push("verify");
      return { stdout: JSON.stringify({ status: "Valid", signer: "Editor não reconhecido" }) };
    }
    return { stdout: "{}" };
  };
  const mocks = {
    child_process: { execFile },
    "./_powershell.cjs": { getPowerShellPath: () => "mock-shell" },
    "./entitlements.cjs": { checkEntitlement: key => ({ allowed: key === "components.advanced_management" }) },
    "./backupManager.cjs": { createComponentDirectory: async () => dir },
  };
  const context = { module: {}, require: key => mocks[key] || require(key), process, Buffer, AbortSignal,
    fetch: async url => ({ ok: true, url, headers: new Headers(), body: new Response("fixture").body }) };
  require("node:vm").runInNewContext(code, context);
  context.module.exports.registerWindowsComponentsHandlers({ handle: (key, fn) => handlers.set(key, fn) });
  const result = await handlers.get("components:install")({}, { componentIds: ["openal"] });
  assert.equal(result.ok, false);
  assert.match(result.error, /Assinatura da Creative/);
  assert.deepEqual(calls, ["extract", "verify"]);
  assert.equal(fs.existsSync(dir), false);
});
