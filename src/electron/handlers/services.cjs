const { runPowerShell } = require("./_runner.cjs");
const { execFile } = require("child_process");
const util = require("util");
const { getPowerShellPath } = require("./_powershell.cjs");
const { runPersistentPs } = require("./_psWorker.cjs");
const execFileAsync = util.promisify(execFile);

const VALID_STATES = new Set(["disabled", "manual", "automatic"]);

const SERVICES = require("./services.json");

async function queryServicesRealtime() {
  const idsList = SERVICES.map((s) => `'${s.id}'`).join(",");
  const psCmd = `$ids = @(${idsList}); $items = foreach ($id in $ids) { $reg = Get-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Services\\$id" -ErrorAction SilentlyContinue; $svc = Get-Service -Name $id -ErrorAction SilentlyContinue; $startMode = if ($reg) { switch ($reg.Start) { 2 { 'Auto' } 3 { 'Manual' } 4 { 'Disabled' } default { 'Unknown' } } } else { 'NotInstalled' }; $state = if ($svc) { $svc.Status.ToString() } else { 'NotInstalled' }; [PSCustomObject]@{ Name = $id; StartMode = $startMode; State = $state } }; $items | ConvertTo-Json -Compress`;

  let stdout = "";
  try {
    const res = await runPersistentPs(psCmd, 15000);
    stdout = res.stdout;
  } catch (_) {
    const res = await execFileAsync(
      getPowerShellPath(),
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", psCmd],
      { windowsHide: true, timeout: 15000, maxBuffer: 2 * 1024 * 1024 }
    );
    stdout = res.stdout;
  }

  const raw = String(stdout || "").trim();
  const rows = raw ? JSON.parse(raw) : [];
  return serviceRows(rows);
}

function serviceRows(rows) {
  const byId = new Map((Array.isArray(rows) ? rows : [rows]).map((item) => [String(item.Name).toLowerCase(), item]));

  return SERVICES.map((service) => {
    const actual = byId.get(service.id.toLowerCase());
    const startupType = actual?.StartMode === "Auto" ? "automatic"
      : actual?.StartMode === "Manual" ? "manual"
      : actual?.StartMode === "Disabled" ? "disabled"
      : actual?.StartMode === "NotInstalled" ? "not_installed"
      : "unknown";
    const isInstalled = actual?.StartMode !== "NotInstalled";
    const isRunning = actual?.State === "Running";
    return {
      ...service,
      startupType,
      status: actual?.State || "unknown",
      isInstalled,
      isRunning,
    };
  });
}

let cachedServices = null;
let lastServicesScan = 0;

function registerServicesHandlers(ipcMain, getWin) {
  ipcMain.handle("services:list", async (_e, payload) => {
    const force = Boolean(payload?.force);
    const now = Date.now();
    if (!force && cachedServices && now - lastServicesScan < 60_000) {
      return cachedServices;
    }

    try {
      const services = await queryServicesRealtime();
      cachedServices = { ok: true, services, scannedAt: Date.now() };
      lastServicesScan = Date.now();
      return cachedServices;
    } catch (error) {
      return {
        ok: false,
        services: SERVICES.map((s) => ({
          ...s,
          startupType: "unknown",
          status: "unknown",
          isInstalled: true,
          isRunning: false,
        })),
        error: error?.message || String(error),
      };
    }
  });

  const changing = new Set();
  ipcMain.handle("services:set", async (_e, payload) => {
    const id = typeof payload?.id === "string" ? payload.id : "";
    const state = typeof payload?.state === "string" ? payload.state : "";
    const known = SERVICES.find((service) => service.id.toLowerCase() === id.toLowerCase());
    if (!known) return { ok: false, code: -1, error: "Serviço não catalogado." };
    if (!VALID_STATES.has(state)) return { ok: false, code: -1, error: "Estado inválido." };

    const win = getWin();
    const send = (progress) => {
      if (win && !win.isDestroyed()) {
        try { win.webContents.send("services:progress", progress); } catch (_) {}
      }
    };

    if (changing.has(known.id)) return { ok: false, error: "Aguarde a alteração deste serviço." };
    changing.add(known.id);
    send({ phase: "start", id: known.id, state });
    try {
      cachedServices = null;
      const { createBackup } = require("./backup.cjs");
      const previous = (await queryServicesRealtime()).find(s => s.id === known.id);
      if (!previous?.isInstalled || !VALID_STATES.has(previous.startupType)) {
        throw Error("Não foi possível confirmar o modo de inicialização anterior. Serviço preservado.");
      }
      const backupFile = await createBackup(`service-${known.id}`, {
        type: "service",
        serviceId: known.id,
        previousStartupType: previous.startupType,
        previousStatus: previous.status,
        capturedAt: new Date().toISOString(),
      }).catch(err => {
        throw Error("Não foi possível salvar a cópia anterior. Serviço preservado. " + err.message);
      });

      const result = await runPowerShell("services.ps1", ["-ServiceId", known.id, "-State", state], {
        channel: "services",
        timeoutMs: 30000,
        onProgress: (_channel, event) => {
          if (event?.text) send({ phase: "log", id: known.id, text: event.text });
        },
      }).promise;

      const ok = Boolean(result.ok && result.code === 0);
      let warning = "";
      if (ok) {
        try {
          const { recordChange } = require("./changeLog.cjs");
          await recordChange({
            id: `svc-${known.id}-${Date.now()}`,
            type: "service",
            serviceId: known.id,
            title: `Serviço ${known.name} -> ${state}`,
            backupFile,
            timestamp: new Date().toISOString(),
          });
        } catch {
          warning = " A cópia foi salva, mas o histórico não foi atualizado.";
        }
      }
      let message = "Estado do serviço verificado.";
      if (ok) {
        message = `Serviço ${known.id} alterado para ${state} com sucesso.` + warning;
      } else if (result.code === 2) {
        message = "Requer privilégios de Administrador. Execute o painel como Administrador.";
      } else {
        message = (result.stderr || result.stdout || `O processo terminou com código ${result.code}.`).trim();
      }

      const response = { ok, id: known.id, state, code: result.code, message, error: ok ? undefined : message };
      send({ phase: "done", ...response });
      return response;
    } catch (error) {
      const message = error?.message || String(error);
      const response = { ok: false, id: known.id, state, code: -1, message, error: message };
      send({ phase: "done", ...response });
      return response;
    } finally {
      changing.delete(known.id);
      cachedServices = null;
    }
  });
}

module.exports = { registerServicesHandlers, SERVICES, serviceRows, getServices: queryServicesRealtime };
