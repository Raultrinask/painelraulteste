const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");
const util = require("util");
const snapshots = require("./backupManager.cjs");
const crypto = require("node:crypto");
const { recordChange } = require("./changeLog.cjs");
const { getPowerShellPath } = require("./_powershell.cjs");
const { killProcessTree } = require("./_runner.cjs");

const execFilePromise = util.promisify(execFile);
const CATEGORIES = ["registry", "startup", "security", "performance"];
const ALLOWED_RUN_KEYS = new Set([
  "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run",
  "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run",
]);
const activeScans = new Set();
let cancelRequested = false;

function sendProgress(event, data) {
  try {
    if (event?.sender && !event.sender.isDestroyed()) {
      event.sender.send("registry:progress", data);
    }
  } catch (_) {}
}

function runPowerShellFile(scriptPath, args, timeout = 120000) {
  return new Promise((resolve, reject) => {
    const child = execFile(
      getPowerShellPath(),
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", scriptPath, ...args],
      { windowsHide: true, maxBuffer: 20 * 1024 * 1024, timeout },
      (error, stdout, stderr) => {
        activeScans.delete(child);
        if (error) {
          error.stdout = stdout;
          error.stderr = stderr;
          reject(error);
          return;
        }
        resolve({ stdout, stderr });
      }
    );
    activeScans.add(child);
  });
}

function parseJson(stdout) {
  const raw = String(stdout || "").trim();
  if (!raw) throw new Error("O PowerShell nao retornou dados.");
  return JSON.parse(raw);
}

function normalizeIssue(issue) {
  if (!issue || typeof issue !== "object") return null;
  return {
    id: String(issue.id || ""),
    category: String(issue.category || ""),
    action: String(issue.action || ""),
    fixable: issue.fixable === true,
    title: String(issue.title || "Item do Registro"),
    path: String(issue.path || ""),
    registryPath: String(issue.registryPath || ""),
    valueName: String(issue.valueName || ""),
    valueData: String(issue.valueData || ""),
    reason: String(issue.reason || ""),
    risk: String(issue.risk || ""),
  };
}

function validateStartupIssue(issue) {
  return Boolean(
    issue &&
      issue.fixable &&
      issue.action === "disable-startup" &&
      issue.category === "startup" &&
      ALLOWED_RUN_KEYS.has(issue.registryPath) &&
      typeof issue.valueName === "string" &&
      issue.valueName.length >= 1 &&
      issue.valueName.length <= 160 &&
      !/[\r\n\0\\]/.test(issue.valueName) &&
      issue.valueData.length <= 8192
  );
}

const RUN_EXPORTS = Object.freeze({
  "hkcu-run.reg": "HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Run",
  "hklm-run.reg": "HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run",
});

async function saveSnapshot(dir, data) {
  const file = path.join(dir, "manifest.json");
  const manifest = { ...data, backupId: path.basename(dir), items: [] };
  await fs.promises.writeFile(file, JSON.stringify(manifest), { flag: "wx" });
  const signed = await snapshots.signBackupManifest(dir);
  if (!signed.ok) throw new Error(signed.reason);
  return file;
}

async function createRegistryBackup() {
  const dir = await snapshots.createRegistrySnapshotDir();
  const exports = [];
  for (const [name, key] of Object.entries(RUN_EXPORTS)) {
    const file = path.join(dir, name);
    try {
      await execFilePromise(path.join(process.env.SystemRoot, "System32", "reg.exe"), ["export", key, file, "/y"], {
        windowsHide: true,
        timeout: 20_000,
        maxBuffer: 2 * 1024 * 1024,
      });
      const bytes = await fs.promises.readFile(file);
      const check = snapshots.validateRegistryExport(name, bytes, RUN_EXPORTS);
      if (!check.ok) throw new Error(check.error);
      const sha256 = crypto.createHash("sha256").update(bytes).digest("hex");
      exports.push({ key, file, name, sha256, ok: true });
    } catch (error) {
      exports.push({ key, file, ok: false, error: error?.message || String(error) });
    }
  }

  const manifest = await saveSnapshot(dir, { type: "registry-run", createdAt: new Date().toISOString(), exports });

  return {
    ok: exports.some((item) => item.ok),
    manifest,
    exports,
    message: exports.every((item) => item.ok)
      ? "Backup do Registro criado."
      : "Backup parcial criado; algumas chaves exigem privilegios de administrador.",
  };
}

function registerRegistryHandlers(ipcMain, getScriptPath) {
  if (!ipcMain || typeof ipcMain.handle !== "function") {
    throw new TypeError("ipcMain invalido.");
  }
  if (typeof getScriptPath !== "function") {
    throw new TypeError("getScriptPath invalido.");
  }

  const fixes = new Map();
  ipcMain.handle("registry:scan", async (event) => {
    fixes.clear();
    cancelRequested = false;
    const startedAt = Date.now();
    const byCategory = {};
    const log = [];
    const scriptPath = getScriptPath("scan-registry.ps1");

    for (const category of CATEGORIES) {
      sendProgress(event, { phase: "stage", category, status: "scanning" });
    }

    try {
      const result = parseJson(
        (await runPowerShellFile(scriptPath, ["-Category", "all"])).stdout
      );
      if (result?.ok === false) throw new Error(result.error || "Falha no diagnostico.");

      const allParsed = Array.isArray(result.items) ? result.items : [];
      const scannedAt = result.scannedAt;
      const totalDuration = Date.now() - startedAt;

      for (const category of CATEGORIES) {
        const items = allParsed.filter((it) => it?.category === category);
        const info =
          category === "startup"
            ? { total: items.length }
            : category === "security"
              ? result.info?.security || {}
              : category === "performance"
                ? result.info?.performance || {}
                : {};
        byCategory[category] = {
          count: items.length,
          items,
          info,
          scannedAt,
        };
        log.push({ category, operation: "scan", result: "ok", code: 0, durationMs: totalDuration });
        sendProgress(event, { phase: "stage", category, status: "done", count: items.length, durationMs: totalDuration });
      }
    } catch (error) {
      const durationMs = Date.now() - startedAt;
      const message = error?.message || String(error);
      if (cancelRequested) {
        for (const category of CATEGORIES) {
          sendProgress(event, { phase: "stage", category, status: "cancelled", durationMs });
        }
        return { ok: false, cancelled: true, byCategory, log, durationMs };
      }
      log.push({ category: "all", operation: "scan", result: "error", code: Number(error?.code || -1), durationMs, error: message });
      sendProgress(event, { phase: "stage", category: "all", status: "error", error: message, durationMs });
      return { ok: false, error: `Falha no scan: ${message}`, byCategory, log, durationMs };
    }

    const allItems = CATEGORIES.flatMap((category) => byCategory[category]?.items || []);
    if (!cancelRequested) {
      for (const item of allItems) {
        const issue = normalizeIssue(item);
        if (!validateStartupIssue(issue)) continue;
        item.id = crypto.randomUUID();
        fixes.set(item.id, { ...issue, id: item.id, sender: event.sender, expires: Date.now() + 300000 });
      }
    }
    const actionable = allItems.filter((item) => item.action !== "informational");
    sendProgress(event, { phase: "done", totalIssues: actionable.length, durationMs: Date.now() - startedAt });

    return {
      ok: true,
      totalIssues: actionable.length,
      totalItems: allItems.length,
      byCategory,
      issues: allItems,
      log,
      scannedAt: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
    };
  });

  ipcMain.handle("registry:cancel", () => {
    fixes.clear();
    cancelRequested = true;
    let cancelled = 0;
    for (const child of activeScans) {
      try {
        if (child?.pid) killProcessTree(child.pid);
        child.kill();
        cancelled += 1;
      } catch (_) {}
    }
    return { ok: true, cancelled };
  });

  ipcMain.handle("registry:backup", async () => {
    try {
      return await createRegistryBackup();
    } catch (error) {
      return { ok: false, error: error?.message || String(error) };
    }
  });

  ipcMain.handle("registry:fix", async (_event, payload = {}) => {
    const issues = Array.isArray(payload.issues)
      ? payload.issues.map(normalizeIssue).filter(Boolean)
      : [];
    if (issues.length > 1) {
      return {
        ok: false,
        changed: 0,
        results: [],
        error: "Aplique uma correção por vez.",
      };
    }
    const results = [];
    let changed = 0;

    for (const request of issues) {
      const issue = fixes.get(request.id);
      if (!issue || issue.sender !== _event.sender || issue.expires <= Date.now()) {
        return { ok: false, changed: 0, results: [], error: "Execute um novo diagnóstico antes de corrigir esta entrada." };
      }
      fixes.delete(request.id);

      const startedAt = Date.now();
      const disabledName = `__RaulDisabled_${formatTimestamp(new Date())}`;
      try {
        const read = parseJson(
          (await runPowerShellFile(getScriptPath("registry-action.ps1"), [
            "-Action", "ReadStartup", "-RegistryPath", issue.registryPath, "-ValueName", issue.valueName,
          ])).stdout
        );
        if (!read.exists || read.valueData !== issue.valueData) throw new Error("A entrada mudou. Execute o diagnóstico novamente.");

        const backupFile = await saveSnapshot(await snapshots.createRegistrySnapshotDir(), {
          type: "registry-startup",
          createdAt: new Date().toISOString(),
          registryPath: issue.registryPath,
          valueName: issue.valueName,
          valueData: read.valueData,
          disabledName,
        });

        const output = parseJson(
          (await runPowerShellFile(getScriptPath("registry-action.ps1"), [
            "-Action", "DisableStartup",
            "-RegistryPath", issue.registryPath,
            "-ValueName", issue.valueName,
            "-DisabledName", disabledName,
          ])).stdout
        );
        const durationMs = Date.now() - startedAt;
        await recordChange({
          id: `registry-${Date.now()}-${Math.random().toString(16).slice(2)}`,
          type: "registry-startup",
          operation: "disable-startup",
          path: `${issue.registryPath}\\${issue.valueName}`,
          previousValue: read.valueData,
          newValue: disabledName,
          backupFile,
          code: 0,
          durationMs,
          createdAt: new Date().toISOString(),
        });
        results.push({ id: issue.id, ok: Boolean(output.ok), backupFile, durationMs, operation: "disable-startup" });
        if (output.ok) changed += 1;
      } catch (error) {
        results.push({ id: issue.id, ok: false, error: error?.message || String(error), code: Number(error?.code || -1), durationMs: Date.now() - startedAt });
      }
    }

    return {
      ok: results.every((item) => item.ok || item.skipped),
      changed,
      results,
      message: changed ? `${changed} entrada(s) de inicializacao desativada(s) com backup.` : "Nenhuma alteracao automatica segura foi aplicada.",
    };
  });

  ipcMain.handle("registry:restore", async (_event, payload = {}) => {
    const startedAt = Date.now();
    try {
      const backupFile = path.resolve(String(payload.backupFile || ""));
      const folder = path.dirname(backupFile);
      if (path.basename(backupFile) !== "manifest.json" || !/^run-[0-9a-f]{32}$/.test(path.basename(folder))) {
        throw new Error("O Registro exige um backup assinado. Crie um novo backup.");
      }
      const root = await snapshots.registrySnapshotRoot();
      if (path.dirname(folder) !== root) throw new Error("Backup fora da pasta protegida.");
      const verified = await snapshots.loadAuthenticatedManifest(folder);
      if (!verified.valid) throw new Error(verified.reason);
      const backup = verified.manifest;
      if (backup.type === "registry-run" && Array.isArray(backup.exports)) {
        const pending = [];
        for (const item of backup.exports.filter(item => item.ok)) {
          if (!Object.hasOwn(RUN_EXPORTS, item.name) || RUN_EXPORTS[item.name] !== item.key) {
            throw new Error("Chave de inicialização não autorizada.");
          }
          const { bytes } = await snapshots.readVerifiedBackupFile(path.join(folder, item.name), folder, item.sha256);
          const check = snapshots.validateRegistryExport(item.name, bytes, RUN_EXPORTS);
          if (!check.ok) throw new Error(check.error);
          pending.push({ item, bytes });
        }
        const restored = [];
        for (const { item, bytes } of pending) {
          const staged = await snapshots.stageRegistryExport(item.name, bytes);
          try {
            await execFilePromise(path.join(process.env.SystemRoot, "System32", "reg.exe"), ["import", staged.stageFile], { windowsHide: true, timeout: 20000 });
            restored.push({ key: item.key, ok: true });
          } finally {
            await fs.promises.rm(staged.stageDir, { recursive: true, force: true });
          }
        }
        return { ok: restored.length > 0, backupFile, restored, durationMs: Date.now() - startedAt };
      }
      if (backup?.type !== "registry-startup" || !ALLOWED_RUN_KEYS.has(backup.registryPath)) {
        throw new Error("Backup de Registro nao reconhecido.");
      }
      const output = parseJson(
        (await runPowerShellFile(getScriptPath("registry-action.ps1"), [
          "-Action", "RestoreStartup",
          "-RegistryPath", backup.registryPath,
          "-ValueName", backup.valueName,
          "-DisabledName", backup.disabledName,
        ])).stdout
      );
      await recordChange({
        id: `registry-restore-${Date.now()}`,
        type: "registry-startup",
        operation: "restore-startup",
        path: `${backup.registryPath}\\${backup.valueName}`,
        previousValue: backup.disabledName,
        newValue: backup.valueData,
        backupFile,
        code: 0,
        durationMs: Date.now() - startedAt,
        createdAt: new Date().toISOString(),
      });
      return { ok: Boolean(output.ok), backupFile, durationMs: Date.now() - startedAt };
    } catch (error) {
      return { ok: false, error: error?.message || String(error), code: Number(error?.code || -1), durationMs: Date.now() - startedAt };
    }
  });
}

function formatTimestamp(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}_${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`;
}

module.exports = { registerRegistryHandlers, validateStartupIssue };
