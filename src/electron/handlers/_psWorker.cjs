// Persistent read-only PowerShell worker to eliminate 350-1200ms cold-starts.
const { spawn, execFile } = require("child_process");
const util = require("util");
const crypto = require("crypto");
const { getPowerShellPath } = require("./_powershell.cjs");

const execFilePromise = util.promisify(execFile);
const IDLE_SHUTDOWN_MS = 45_000;

let worker = null;
let stdoutBuf = "";
let stderrBuf = "";
let currentJob = null;
let idleTimer = null;
let queue = Promise.resolve();
let disposed = false;

function clearIdleTimer() {
  if (idleTimer) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
}

function scheduleIdleShutdown() {
  clearIdleTimer();
  idleTimer = setTimeout(() => {
    if (!currentJob) disposePsWorker();
  }, IDLE_SHUTDOWN_MS);
  if (typeof idleTimer.unref === "function") idleTimer.unref();
}

function killWorker() {
  clearIdleTimer();
  const proc = worker;
  worker = null;
  stdoutBuf = "";
  stderrBuf = "";
  if (!proc) return;
  try {
    proc.removeAllListeners("exit");
    proc.removeAllListeners("error");
    if (proc.stdout) proc.stdout.removeAllListeners("data");
    if (proc.stderr) proc.stderr.removeAllListeners("data");
  } catch (_) {}
  try {
    if (proc.stdin && !proc.stdin.destroyed) proc.stdin.end();
  } catch (_) {}
  try {
    if (proc.exitCode === null && !proc.killed) proc.kill();
  } catch (_) {}
}

function failCurrentJob(err) {
  const job = currentJob;
  currentJob = null;
  if (!job) return;
  if (job.timer) clearTimeout(job.timer);
  job.reject(err);
}

function ensureWorker() {
  if (worker && !worker.killed && worker.exitCode === null && worker.stdin && !worker.stdin.destroyed) {
    return worker;
  }
  killWorker();
  disposed = false;

  const proc = spawn(
    getPowerShellPath(),
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", "-"],
    { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] }
  );

  proc.stdout.setEncoding("utf8");
  proc.stderr.setEncoding("utf8");

  proc.stdout.on("data", (chunk) => {
    if (!currentJob) return;
    stdoutBuf += chunk;
    const idx = stdoutBuf.indexOf(currentJob.sentinel);
    if (idx === -1) return;

    const job = currentJob;
    currentJob = null;
    if (job.timer) clearTimeout(job.timer);

    const out = stdoutBuf.slice(0, idx).replace(/\r?\n$/, "");
    const errOut = stderrBuf.trim();
    stdoutBuf = stdoutBuf.slice(idx + job.sentinel.length).replace(/^\r?\n/, "");
    stderrBuf = "";
    scheduleIdleShutdown();
    job.resolve({ ok: true, stdout: out, stderr: errOut });
  });

  proc.stderr.on("data", (chunk) => {
    if (currentJob && stderrBuf.length < 256 * 1024) stderrBuf += chunk;
  });

  proc.on("error", (err) => {
    if (worker === proc) killWorker();
    failCurrentJob(err);
  });

  proc.on("exit", (code) => {
    if (worker === proc) killWorker();
    failCurrentJob(new Error(`PowerShell worker exited (${code ?? "unknown"})`));
  });

  try {
    proc.stdin.write(
      "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; $ProgressPreference = 'SilentlyContinue'\r\n"
    );
  } catch (_) {}

  worker = proc;
  scheduleIdleShutdown();
  return proc;
}

function runDirectFallback(command, timeoutMs) {
  return execFilePromise(
    getPowerShellPath(),
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", command],
    { windowsHide: true, timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024, encoding: "utf8" }
  ).then(({ stdout, stderr }) => ({
    ok: true,
    stdout: String(stdout || ""),
    stderr: String(stderr || ""),
  }));
}

function executeOnWorker(command, timeoutMs) {
  return new Promise((resolve, reject) => {
    let proc;
    try {
      proc = ensureWorker();
    } catch (err) {
      return reject(err);
    }
    clearIdleTimer();
    stdoutBuf = "";
    stderrBuf = "";
    const token = crypto.randomBytes(6).toString("hex");
    const sentinel = `__RAUL_PS_DONE_${token}__`;
    const b64 = Buffer.from(command, "utf16le").toString("base64");
    const timer = setTimeout(() => {
      killWorker();
      failCurrentJob(Object.assign(new Error(`PowerShell worker timeout (${timeoutMs}ms)`), { timedOut: true }));
    }, timeoutMs);
    if (typeof timer.unref === "function") timer.unref();

    currentJob = { sentinel, timer, resolve, reject };
    // Single-line UTF-16LE Base64 scriptblock avoids PS 5.1 stdin multiline buffering and OEM codepage corruption.
    const script = `try { & ([ScriptBlock]::Create([Text.Encoding]::Unicode.GetString([Convert]::FromBase64String('${b64}')))) } catch { [Console]::Error.WriteLine($_.Exception.Message) }; [Console]::Out.WriteLine('${sentinel}')\r\n`;
    try {
      proc.stdin.write(script, "ascii");
    } catch (err) {
      killWorker();
      failCurrentJob(err);
    }
  });
}

function runPersistentPs(command, timeoutMs = 15_000) {
  const cmd = String(command || "");
  if (!cmd.trim()) return Promise.resolve({ ok: true, stdout: "", stderr: "" });
  if (disposed || process.platform !== "win32") {
    return runDirectFallback(cmd, timeoutMs);
  }

  const run = async () => {
    try {
      return await executeOnWorker(cmd, timeoutMs);
    } catch (err) {
      // Repetir uma consulta que estourou o tempo só dobraria a espera de quem está na fila.
      if (err?.timedOut) throw err;
      // Fallback once to direct execFile if worker crashed.
      return runDirectFallback(cmd, timeoutMs);
    }
  };

  const task = queue.then(run, run);
  queue = task.catch(() => {});
  return task;
}

function disposePsWorker() {
  disposed = true;
  const hadJob = Boolean(currentJob);
  killWorker();
  if (hadJob) failCurrentJob(new Error("PowerShell worker disposed"));
}

process.once("exit", disposePsWorker);

module.exports = { runPersistentPs, disposePsWorker };
