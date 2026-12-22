const { execFile } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { getPowerShellPath } = require("./_powershell.cjs");
const rules = require("./leftoverRules.cjs");
const { measureFolder, forEachLimited, registerDiskUsageHandlers } = require("./diskUsage.cjs");

const win = path.win32;
const LEFTOVERS_ENTITLEMENT = "uninstaller.leftover_cleanup";
const SCAN_TTL_MS = 30 * 60_000;
const BACKUP_ID = /^\d{8}-\d{6}-[a-f0-9]{6}$/;

// O JSON vai pela entrada padrão, só com ASCII, para não depender da codificação do console.
const toAsciiJson = (value) =>
  JSON.stringify(value).replace(/[\u007f-\uffff]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`);

function runScript(scriptPath, args = [], { input, env, timeout = 60_000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = execFile(
      getPowerShellPath(),
      ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", scriptPath, ...args],
      { windowsHide: true, maxBuffer: 40 * 1024 * 1024, timeout, env: env ? { ...process.env, ...env } : process.env },
      (error, stdout, stderr) => {
        const text = String(stdout || "").replace(/^\uFEFF/, "").replace(/[\u0000-\u001F\u007F]/g, " ").trim();
        if (text) {
          try { return resolve(JSON.parse(text)); } catch (_) { /* cai no erro abaixo */ }
        }
        const failure = error || new Error(String(stderr || "").trim() || "O Windows não respondeu à consulta.");
        failure.timedOut = Boolean(error?.killed);
        return reject(failure);
      }
    );
    child.stdin?.on("error", () => {});
    child.stdin?.end(input === undefined ? "" : toAsciiJson(input));
  });
}

// Bibliotecas e drivers que outros programas usam: a tela avisa antes.
function removalWarning(program) {
  const text = `${program.name} ${program.publisher}`;
  if (/visual c\+\+|\.net |windows desktop runtime|webview2|directx|openal|physx|vulkan/i.test(text)) {
    return "Jogos e programas podem depender deste componente. Remova só se tiver certeza.";
  }
  if (/driver|chipset|geforce|radeon|realtek|firmware/i.test(text)) return "Parece ser um driver ou acompanhar um. Remover pode afetar vídeo, som ou rede.";
  if (/raul otimiza/i.test(program.name)) return "Este é o próprio painel. Ele será fechado durante a desinstalação.";
  return "";
}

const folderTree = {
  exists(target) {
    try { const stat = fs.lstatSync(target); return stat.isDirectory() && !stat.isSymbolicLink(); } catch (_) { return false; }
  },
  dirs(target) {
    try {
      return fs.readdirSync(target, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.isSymbolicLink()).map((e) => e.name);
    } catch (_) { return []; }
  },
  isEmpty(target) {
    try { return fs.readdirSync(target).length === 0; } catch (_) { return false; }
  },
};

function knownFolders(folders, drive, panel) {
  const profile = folders.UserProfile;
  const local = folders.LocalApplicationData;
  const roots = [
    folders.ProgramFiles, folders.ProgramFilesX86, folders.CommonApplicationData, folders.ApplicationData, local,
    local && win.join(local, "Programs"), profile && win.join(profile, "AppData", "LocalLow"),
    drive && `${drive}\\Program Files`, drive && `${drive}\\Program Files (x86)`,
  ];
  const personal = [
    folders.MyDocuments, folders.DesktopDirectory, folders.MyPictures, folders.MyMusic, folders.MyVideos,
    folders.CommonDocuments, folders.CommonDesktopDirectory, process.env.OneDrive,
    profile && win.join(profile, "Downloads"), profile && win.join(profile, "Saved Games"),
  ];
  const unique = (list) => [...new Map(list.map(rules.cleanPath).filter(Boolean).map((p) => [p.toLowerCase(), p])).values()];
  return { windows: rules.cleanPath(folders.Windows) || "C:\\Windows", roots: unique(roots), personal: unique(personal), ...panel };
}

function registerUninstallerHandlers(ipcMain, getScriptPath, _getWin, deps = {}) {
  const electron = () => require("electron");
  const trashItem = deps.trashItem || ((target) => electron().shell.trashItem(target));
  const userData = () => deps.userData || electron().app.getPath("userData");
  const isAdmin = deps.isAdmin || (() => require("./_runner.cjs").checkIsAdmin());
  async function backupDirectory(id, create = false) {
    const profile = crypto.createHash("sha256").update(userData()).digest("hex");
    if (await isAdmin()) {
      return require("./backupManager.cjs").uninstallerDirectory(profile, id, create);
    }
    return path.join(userData(), "desinstalador-copias", id || "");
  }
  const canRemoveLeftovers = deps.canRemoveLeftovers ||
    (() => require("./entitlements.cjs").checkEntitlement(LEFTOVERS_ENTITLEMENT, electron().app)?.allowed === true);
  const createRestorePoint = deps.createRestorePoint ||
    ((description) => require("./backupManager.cjs").createSystemRestorePoint(description));
  const panelFolders = deps.panelFolders || (() => ({
    panel: rules.cleanPath(path.dirname(electron().app.getPath("exe"))),
    panelData: rules.cleanPath(userData()),
  }));

  let cachedScan = null;
  let lastScanTime = 0;
  let inFlightScan = null;
  let busy = false;
  const finished = new Map(); // programa desinstalado nesta sessão -> dados de antes da remoção
  const scans = new Map();

  registerDiskUsageHandlers(ipcMain, deps);

  async function scanPrograms(force = false) {
    if (!force && cachedScan && Date.now() - lastScanTime < 60_000) return cachedScan;
    if (inFlightScan) return inFlightScan;
    inFlightScan = (async () => {
      try {
        const items = await runScript(getScriptPath("scan-uninstaller.ps1"), [], { timeout: 35_000 });
        if (!Array.isArray(items)) throw new Error("O scan do desinstalador retornou um formato inesperado.");
        cachedScan = items.map((item) => {
          const { dir } = rules.programLocation(item);
          return { ...item, folder: dir, drive: rules.driveOf(dir), warning: removalWarning(item) };
        });
        lastScanTime = Date.now();
        return cachedScan;
      } finally {
        inFlightScan = null;
      }
    })();
    return inFlightScan;
  }

  const exclusive = async (task) => {
    if (busy) return { ok: false, success: false, error: "Aguarde a remoção atual terminar." };
    busy = true;
    try { return await task(); }
    catch (error) {
      console.error("[Uninstaller]", error);
      return { ok: false, success: false, error: error?.message || String(error) };
    } finally { busy = false; }
  };

  ipcMain.handle("uninstaller:scan", async (_event, payload = {}) => {
    try { return await scanPrograms(Boolean(payload?.force)); }
    catch (error) {
      console.error("[Uninstaller Scan Error]", error);
      if (cachedScan) return cachedScan;
      throw error;
    }
  });

  ipcMain.handle("uninstaller:uninstall", async (_event, payload) => {
    const key = typeof payload?.key === "string" ? payload.key : "";
    if (!key || key.length > 500) return { ok: false, success: false, error: "Identificador do programa inválido." };
    if (payload.confirmed !== true) return { ok: false, success: false, error: "Confirme a desinstalação antes de continuar." };

    return exclusive(async () => {
      const program = (await scanPrograms()).find((item) => item.key === key);
      if (!program) return { ok: false, success: false, error: "Programa não encontrado. Atualize a lista." };

      if (payload.restorePoint) {
        const point = await createRestorePoint(`Antes de desinstalar ${program.name}`);
        if (!point?.available) {
          return { ok: false, success: false, restorePointFailed: true, error: `O ponto de restauração não foi criado e nada foi removido. ${point?.message || ""}`.trim() };
        }
      }

      let result;
      try {
        // Alguns desinstaladores abrem a própria janela e esperam a pessoa responder.
        result = await runScript(getScriptPath("uninstall-program.ps1"), [], { env: { RAUL_UNINSTALL_ID: program.id, RAUL_UNINSTALL_KEY: program.key }, timeout: 20 * 60_000 });
      } catch (error) {
        if (!error.timedOut) throw error;
        return { ok: false, success: false, error: "O desinstalador ainda está aberto depois de 20 minutos. Termine nele e atualize a lista." };
      }

      const stillListed = (await scanPrograms(true)).some((item) => item.key === key);
      const status = !stillListed ? "removed" : result.broken ? "broken" : "installed";
      if (status !== "installed") finished.set(key, { program, status });
      const success = status === "removed";
      return {
        ok: success, success, status, name: program.name, exitCode: result.exitCode,
        needsRestart: [3010, 1641].includes(result.exitCode),
        error: success ? undefined
          : status === "broken" ? "O desinstalador deste programa não existe mais. Você ainda pode procurar e remover o que sobrou."
            : result.error || (result.success ? "O desinstalador fechou, mas o programa continua instalado. Talvez tenha sido cancelado ou precise reiniciar o PC." : result.message) || "O programa continua instalado.",
      };
    });
  });

  ipcMain.handle("uninstaller:leftovers", async (_event, payload = {}) => {
    const record = finished.get(payload?.key);
    if (!record) return { ok: false, error: "Desinstale o programa antes de procurar sobras." };
    return exclusive(async () => {
      const dump = await runScript(getScriptPath("leftovers.ps1"), ["-Action", "Scan"], { timeout: 90_000 });
      if (!dump?.ok) throw new Error("Não foi possível procurar as sobras.");
      const { program, status } = record;
      const installed = (dump.uninstall || []).filter((item) => item.key.toLowerCase() !== program.key.toLowerCase());
      if (status === "removed" && installed.length !== dump.uninstall.length) {
        finished.delete(payload.key);
        return { ok: false, error: "Este programa foi instalado de novo. Atualize a lista." };
      }
      const known = knownFolders(dump.folders || {}, program.drive, panelFolders());
      const identity = rules.dropSharedNames(rules.identityOf(program, known.windows), installed);
      const context = { identity, others: installed, known, dump, tree: folderTree };
      const found = [
        ...rules.folderCandidates(context),
        ...rules.shortcutCandidates(context),
        ...rules.registryCandidates({ ...context, targetKey: program.key, forced: status === "broken" }),
      ];
      const deadline = Date.now() + 15_000;
      await forEachLimited(found.filter((item) => item.kind === "folder"), 4, async (item) => {
        Object.assign(item, await measureFolder(item.path, { deadline }));
      });
      const adminRoots = [dump.folders?.ProgramFiles, dump.folders?.ProgramFilesX86, dump.folders?.CommonApplicationData, dump.folders?.CommonDesktopDirectory]
        .map(rules.cleanPath).filter(Boolean);
      const items = found.map((item, index) => ({
        ...item, id: String(index + 1),
        needsAdmin: item.path.startsWith("HKLM\\") || adminRoots.some((root) => rules.isInside(item.path, root)),
      }));
      const scanId = crypto.randomUUID();
      scans.clear();
      scans.set(scanId, { program, items, known, createdAt: Date.now() });
      return { ok: true, scanId, name: program.name, items, isAdmin: Boolean(await isAdmin()), canRemove: Boolean(canRemoveLeftovers()) };
    });
  });

  ipcMain.handle("uninstaller:remove-leftovers", async (_event, payload = {}) => {
    const scan = scans.get(payload?.scanId);
    if (!scan || Date.now() - scan.createdAt > SCAN_TTL_MS) return { ok: false, error: "A busca expirou. Procure as sobras de novo." };
    if (payload.confirmed !== true) return { ok: false, error: "Confirme a remoção antes de continuar." };
    const wanted = new Set(Array.isArray(payload.ids) ? payload.ids.map(String) : []);
    const items = scan.items.filter((item) => wanted.has(item.id));
    // Só sai o que a pessoa viu e marcou nesta busca.
    if (!items.length || items.length !== wanted.size) return { ok: false, error: "Seleção inválida. Procure as sobras de novo." };
    if (!canRemoveLeftovers()) return { ok: false, vipRequired: true, error: "A limpeza de sobras faz parte do VIP." };

    return exclusive(async () => {
      const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
      const backupId = `${stamp}-${crypto.randomBytes(3).toString("hex")}`;
      const backupDir = await backupDirectory(backupId, true);
      const outcome = new Map();

      const registry = items.filter((item) => item.kind === "key" || item.kind === "value");
      let saved = 0;
      if (registry.length) {
        try {
          const response = await runScript(getScriptPath("leftovers.ps1"), ["-Action", "Remove"], {
            input: { backupDir, items: registry.map(({ id, kind, path: target, name }) => ({ id, kind, path: target, name })) }, timeout: 120_000,
          });
          saved = Number(response.saved) || 0;
          for (const item of [].concat(response.results || [])) outcome.set(String(item.id), item);
        } catch (error) {
          for (const item of registry) outcome.set(item.id, { ok: false, error: error.message });
          saved = fs.existsSync(path.join(backupDir, "registry.json")) ? 1 : 0;
        }
      }

      const trashed = [];
      for (const item of items.filter((entry) => entry.kind === "folder" || entry.kind === "file")) {
        try {
          if (rules.isProtectedPath(item.path, scan.known)) throw new Error("Caminho protegido.");
          const stat = fs.lstatSync(item.path, { throwIfNoEntry: false });
          if (!stat) { outcome.set(item.id, { ok: true, missing: true }); continue; }
          if (stat.isSymbolicLink() || stat.isDirectory() !== (item.kind === "folder")) throw new Error("O item mudou desde a busca.");
          await trashItem(item.path);
          if (fs.existsSync(item.path)) throw new Error("O item continua no lugar.");
          trashed.push(item.path);
          outcome.set(item.id, { ok: true });
        } catch (error) {
          const busyFile = /mudou|protegido/.test(error.message) ? error.message : "Não foi para a Lixeira. Pode estar em uso ou exigir administrador; reinicie o PC e tente de novo.";
          outcome.set(item.id, { ok: false, error: busyFile });
        }
      }

      const results = items.map((item) => ({ id: item.id, path: item.path, name: item.name, ok: Boolean(outcome.get(item.id)?.ok), error: outcome.get(item.id)?.error || (outcome.has(item.id) ? undefined : "Sem resposta do Windows.") }));
      const removed = results.filter((item) => item.ok);
      if (saved || trashed.length) {
        await fs.promises.mkdir(backupDir, { recursive: true });
        await fs.promises.writeFile(path.join(backupDir, "info.json"), JSON.stringify({ program: scan.program.name, date: new Date().toISOString(), registry: saved, trashed }, null, 2), "utf8");
      }
      scan.items = scan.items.filter((item) => !removed.some((done) => done.id === item.id));
      return { ok: removed.length === results.length, removed: removed.length, failed: results.filter((item) => !item.ok), results, backupId: saved ? backupId : null, trashed: trashed.length };
    });
  });

  ipcMain.handle("uninstaller:backups", async () => {
    const root = await backupDirectory();
    const names = (await fs.promises.readdir(root).catch(() => [])).filter((name) => BACKUP_ID.test(name)).sort().reverse().slice(0, 20);
    const items = [];
    for (const id of names) {
      try {
        const info = JSON.parse(await fs.promises.readFile(path.join(root, id, "info.json"), "utf8"));
        items.push({ id, program: String(info.program || ""), date: info.date, registry: Number(info.registry) || 0, trashed: Array.isArray(info.trashed) ? info.trashed.length : 0, restoredAt: info.restoredAt || null });
      } catch (_) { /* cópia incompleta não aparece */ }
    }
    return { ok: true, items };
  });

  ipcMain.handle("uninstaller:restore-registry", async (_event, payload = {}) => {
    if (typeof payload?.id !== "string" || !BACKUP_ID.test(payload.id)) return { ok: false, error: "Cópia inválida." };
    if (payload.confirmed !== true) return { ok: false, error: "Confirme a restauração antes de continuar." };
    return exclusive(async () => {
      const backupDir = await backupDirectory(payload.id);
      if (!fs.existsSync(path.join(backupDir, "registry.json"))) return { ok: false, error: "Esta remoção não tem cópia do registro." };
      const result = await runScript(getScriptPath("leftovers.ps1"), ["-Action", "Restore"], { input: { backupDir }, timeout: 120_000 });
      if (!result.ok) return { ok: false, restored: result.restored, error: `Parte do registro não voltou: ${[].concat(result.failed || []).join("; ")}` };
      const infoPath = path.join(backupDir, "info.json");
      const info = JSON.parse(await fs.promises.readFile(infoPath, "utf8"));
      info.restoredAt = new Date().toISOString();
      await fs.promises.writeFile(infoPath, JSON.stringify(info, null, 2), "utf8");
      return { ok: true, restored: result.restored };
    });
  });
}

module.exports = { registerUninstallerHandlers };
