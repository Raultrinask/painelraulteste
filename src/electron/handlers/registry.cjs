const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");
const util = require("util");
const { createBackup, restoreBackup, getBackupDir } = require("./backup.cjs");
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

function validateBackupFile(file) {
  const rootDir = getBackupDir();
  const resolved = path.resolve(String(file || ""));
  const resolvedRoot = path.resolve(rootDir);
  const normFile = process.platform === "win32" ? resolved.toLowerCase() : resolved;
  const normRoot = (process.platform === "win32" ? resolvedRoot.toLowerCase() : resolvedRoot) + path.sep;
  if (!normFile.startsWith(normRoot) || !fs.existsSync(resolved)) {
    throw new Error("Arquivo de backup invalido.");
  }
  return resolved;
}

async function createRegistryBackup() {
  const rootDir = getBackupDir();
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const dir = path.join(rootDir, `registry-${stamp}`);
  await fs.promises.mkdir(dir, { recursive: true });

  const exports = [];
  const keys = [
    ["HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run", "hkcu-run.reg"],
    ["HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run", "hklm-run.reg"],
  ];

  for (const [key, name] of keys) {
    const file = path.join(dir, name);
    try {
      await execFilePromise("reg.exe", ["export", key, file, "/y"], {
        windowsHide: true,
        timeout: 20_000,
        maxBuffer: 2 * 1024 * 1024,
      });
      exports.push({ key, file, ok: true });
    } catch (error) {
      exports.push({ key, file, ok: false, error: error?.message || String(error) });
    }
  }

  const manifest = path.join(dir, "manifest.json");
  await fs.promises.writeFile(
    manifest,
    JSON.stringify({ createdAt: new Date().toISOString(), exports }, null, 2),
    "utf8"
  );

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

  ipcMain.handle("registry:scan", async (event) => {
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

    for (const issue of issues) {
      if (!validateStartupIssue(issue)) {
        results.push({ id: issue.id, ok: false, skipped: true, reason: "Item informativo ou sem correcao automatica segura." });
        continue;
      }

      const startedAt = Date.now();
      const disabledName = `__RaulDisabled_${formatTimestamp(new Date())}`;
      try {
        const read = parseJson(
          (await runPowerShellFile(getScriptPath("registry-action.ps1"), [
            "-Action", "ReadStartup", "-RegistryPath", issue.registryPath, "-ValueName", issue.valueName,
          ])).stdout
        );
        if (!read.exists) throw new Error("A entrada nao existe mais; execute o Scan novamente.");

        const backupFile = await createBackup("registry-startup", {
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
      const backupFile = validateBackupFile(payload.backupFile);
      const backup = await restoreBackup(backupFile);
      if (Array.isArray(backup?.exports)) {
        const restored = [];
        for (const item of backup.exports) {
          if (!item?.ok) {
            restored.push({ key: item?.key, ok: false, error: item?.error || "Backup indisponivel." });
            continue;
          }
          try {
            const file = validateBackupFile(item.file);
            await execFilePromise("reg.exe", ["import", file], { windowsHide: true, timeout: 20_000, maxBuffer: 2 * 1024 * 1024 });
            restored.push({ key: item.key, ok: true });
          } catch (error) {
            restored.push({ key: item.key, ok: false, error: error?.message || String(error) });
          }
        }
        return { ok: restored.some((item) => item.ok), backupFile, restored, durationMs: Date.now() - startedAt };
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
