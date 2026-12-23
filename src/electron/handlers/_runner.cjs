const { spawn, execFile } = require("child_process");
const path = require("path");
const fs = require("fs");
const util = require("util");
const { EventEmitter } = require("events");
const { getPowerShellPath } = require("./_powershell.cjs");
const { runPersistentPs } = require("./_psWorker.cjs");

const execFilePromise = util.promisify(execFile);

function getScriptsDir() {
  if (process.resourcesPath) {
    const packagedDir = path.join(process.resourcesPath, "scripts");
    if (fs.existsSync(packagedDir)) return packagedDir;
  }
  return path.join(__dirname, "..", "..", "..", "resources", "scripts");
}

function getScriptPath(scriptName) {
  const name = String(scriptName || "").trim();
  if (!name || path.basename(name) !== name || !/^[A-Za-z0-9._-]+\.ps1$/i.test(name)) {
    throw new Error(`Nome de script inválido: ${name}`);
  }
  const scriptsDir = path.resolve(getScriptsDir());
  const resolved = path.resolve(scriptsDir, name);
  const prefix = scriptsDir.endsWith(path.sep) ? scriptsDir : scriptsDir + path.sep;
  if (!resolved.toLowerCase().startsWith(prefix.toLowerCase())) {
    throw new Error("Caminho de script fora do diretório oficial.");
  }
  return resolved;
}

let cachedAdminStatus = null;
let lastAdminCheck = 0;
let inFlightAdminCheck = null;

async function checkIsAdmin(force = false) {
  const now = Date.now();
  if (!force && cachedAdminStatus !== null && now - lastAdminCheck < 300_000) {
    return cachedAdminStatus;
  }
  if (inFlightAdminCheck) {
    return inFlightAdminCheck;
  }

  inFlightAdminCheck = (async () => {
    try {
      // "net session" depende do serviço Servidor, que pode estar desativado.
      const adminCmd = "([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)";
      let stdout = "";
      try {
        const res = await runPersistentPs(adminCmd, 6000);
        stdout = res.stdout;
      } catch (_) {
        const res = await execFilePromise(getPowerShellPath(), [
          "-NoProfile", "-NonInteractive", "-Command", adminCmd
        ], { windowsHide: true, timeout: 6000 });
        stdout = res.stdout;
      }
      cachedAdminStatus = String(stdout || "").trim().toLowerCase() === "true";
      lastAdminCheck = Date.now();
      return cachedAdminStatus;
    } catch (_) {
      return false; // Sem resposta do Windows: não guarda, para a próxima consulta tentar de novo.
    }
  })();

  try {
    return await inFlightAdminCheck;
  } finally {
    inFlightAdminCheck = null;
  }
}

// Mantido como alias assíncrono para compatibilidade de imports
async function ensureAdminOrWarn(force = false) {
  return checkIsAdmin(force);
}

function killProcessTree(pid) {
  if (!pid || !Number.isInteger(pid) || pid <= 0) return;
  if (process.platform === "win32") {
    try {
      const killer = spawn("taskkill.exe", ["/PID", String(pid), "/T", "/F"], {
        windowsHide: true,
        stdio: "ignore",
      });
      killer.on("error", () => {});
    } catch (_) {}
  }
}

function createConcurrencyLimiter(maxConcurrency = 8) {
  const limit = Math.max(1, Number(maxConcurrency) || 8);
  let active = 0;
  const queue = [];

  const next = () => {
    if (active >= limit || queue.length === 0) return;
    active++;
    const { fn, resolve, reject } = queue.shift();
    Promise.resolve()
      .then(fn)
      .then(resolve, reject)
      .finally(() => {
        active--;
        next();
      });
  };

  return (fn) =>
    new Promise((resolve, reject) => {
      queue.push({ fn, resolve, reject });
      next();
    });
}

// API estável:
//   await runPowerShell(script, args, opts)
//   retorna { ok, code, stdout, stderr, cancelled }
//
// Também expõe:
//   .child  -> EventEmitter (close, error, stdout, stderr)
//   .cancel -> função que encerra toda a árvore de processos
function runPowerShell(scriptName, args = [], opts = {}) {
  const {
    onProgress,
    channel,
    timeoutMs = 300_000,
    maxBuffer = 5 * 1024 * 1024,
  } = opts;

  const isCommand = scriptName === "-Command";
  const scriptPath = isCommand ? null : getScriptPath(scriptName);

  const emitter = new EventEmitter();
  emitter.setMaxListeners(50);
  let cancel = () => {};

  const done = new Promise((resolve) => {
    if (!isCommand && !fs.existsSync(scriptPath)) {
      const err = "Script não encontrado: " + scriptPath;
      if (onProgress && channel) onProgress(channel, { type: "error", text: err });
      if (onProgress && channel) onProgress(channel, { type: "done", code: -1, cancelled: false });
      setImmediate(() => resolve({ ok: false, code: -1, stdout: "", stderr: err, cancelled: false }));
      return;
    }

    const utf8Init = "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); $OutputEncoding = [System.Text.UTF8Encoding]::new($false); ";
    const psArgs = isCommand
      ? [
          "-NoProfile",
          "-NonInteractive",
          "-ExecutionPolicy", "Bypass",
          "-Command",
          utf8Init + String(args[0] || ""),
          ...args.slice(1),
        ]
      : [
          "-NoProfile",
          "-NonInteractive",
          "-ExecutionPolicy", "Bypass",
          "-File", scriptPath,
          ...args,
        ];

    let child;
    try {
      child = spawn(getPowerShellPath(), psArgs, { windowsHide: true });
    } catch (e) {
      const msg = "Falha ao iniciar PowerShell: " + (e && e.message ? e.message : e);
      if (onProgress && channel) onProgress(channel, { type: "error", text: msg });
      setImmediate(() => resolve({ ok: false, code: -1, stdout: "", stderr: msg, cancelled: false }));
      return;
    }

    let stdout = "";
    let stderr = "";
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let bufferTruncated = false;
    let cancelled = false;
    let timer = null;
    let settled = false;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(result);
    };

    const terminateChild = () => {
      if (child && child.pid) {
        killProcessTree(child.pid);
      }
      try {
        if (child && !child.killed) child.kill("SIGKILL");
      } catch (_) {}
    };

    cancel = () => {
      cancelled = true;
      terminateChild();
    };

    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        cancelled = true;
        terminateChild();
        const msg = "[timeout] tarefa excedeu " + timeoutMs + "ms";
        stderr += "\n" + msg;
        if (onProgress && channel) onProgress(channel, { type: "error", text: msg });
        finish({ ok: false, code: 124, stdout, stderr, cancelled: true });
      }, timeoutMs);
    }

    if (child.stdout) {
      child.stdout.on("data", (chunk) => {
        const s = chunk.toString("utf8");
        if (stdoutBytes + chunk.length <= maxBuffer) {
          stdout += s;
          stdoutBytes += chunk.length;
        } else if (!bufferTruncated) {
          bufferTruncated = true;
          stdout += "\n[saída truncada: limite de buffer atingido]";
        }
        emitter.emit("stdout", s);
        if (onProgress && channel) onProgress(channel, { type: "stdout", text: s });
      });
    }

    if (child.stderr) {
      child.stderr.on("data", (chunk) => {
        const s = chunk.toString("utf8");
        if (stderrBytes + chunk.length <= maxBuffer) {
          stderr += s;
          stderrBytes += chunk.length;
        }
        emitter.emit("stderr", s);
        if (onProgress && channel) onProgress(channel, { type: "stderr", text: s });
      });
    }

    child.on("error", (err) => {
      const msg = String(err && err.message ? err.message : err);
      stderr += "\n" + msg;
      if (onProgress && channel) onProgress(channel, { type: "error", text: msg });
      if (emitter.listenerCount("error") > 0) emitter.emit("error", err);
      finish({ ok: false, code: -1, stdout, stderr, cancelled: false });
    });

    child.on("close", (code) => {
      emitter.emit("close", code);
      const ok = code === 0 && !cancelled;
      finish({ ok, code, stdout, stderr, cancelled });
    });

    if (onProgress && channel) onProgress(channel, { type: "start" });
  });

  return {
    child: emitter,
    cancel,
    promise: done,
    then: done.then.bind(done),
    catch: done.catch.bind(done),
  };
}

module.exports = {
  runPowerShell,
  checkIsAdmin,
  ensureAdminOrWarn,
  getScriptsDir,
  getScriptPath,
  killProcessTree,
  createConcurrencyLimiter,
};
