const { runPowerShell, killProcessTree } = require("./_runner.cjs");
const { getPowerShellPath } = require("./_powershell.cjs");
const { execFile, spawn } = require("child_process");
const util = require("util");

const execPromise = util.promisify(execFile);

// ==========================================================
// DRIVERS HANDLER
// ==========================================================
//
// Canais registrados:
//   drivers:scan
//   drivers:detect
//   drivers:update
//
// Assinatura esperada pelo main.cjs:
//   registerDriversHandlers(ipcMain, getScriptPath, getWin)
//
// ==========================================================

function registerDriversHandlers(
  ipcMain,
  getScriptPath,
  getWin
) {

  // ========================================================
  // ENVIO DE PROGRESSO PARA O RENDERER
  // ========================================================

  function sendProgress(payload) {
    try {
      const win =
        typeof getWin === "function"
          ? getWin()
          : null;

      if (
        win &&
        !win.isDestroyed() &&
        win.webContents
      ) {
        win.webContents.send(
          "drivers:progress",
          payload
        );
      }
    } catch (_) {
      // Não interromper a operação
      // caso a janela seja fechada.
    }
  }

  // ========================================================
  // POWERSHELL INLINE
  // ========================================================

  function runPsInline(
    command,
    timeoutMs = 30000
  ) {

    return new Promise((resolve) => {

      const MAX_CAPTURE_BYTES = 8 * 1024 * 1024;
      let child = null;

      const stdoutChunks = [];
      const stderrChunks = [];
      let stdoutBytes = 0;
      let stderrBytes = 0;

      let finished = false;
      let timer = null;

      function finish(
        code,
        ok,
        error = null
      ) {

        if (finished) {
          return;
        }

        finished = true;

        if (timer) {
          clearTimeout(timer);
          timer = null;
        }

        const stdout = Buffer.concat(stdoutChunks).toString("utf8");
        const stderr = Buffer.concat(stderrChunks).toString("utf8");

        resolve({
          ok,
          code,
          stdout,
          stderr,
          error
        });
      }

      try {

        child = spawn(
          getPowerShellPath(),
          [
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            command
          ],
          {
            windowsHide: true
          }
        );

      } catch (error) {

        finish(
          -1,
          false,
          error?.message ||
            String(error)
        );

        return;
      }

      if (child.stdout) {

        child.stdout.on(
          "data",
          (chunk) => {
            if (stdoutBytes >= MAX_CAPTURE_BYTES) return;
            const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), "utf8");
            const remaining = MAX_CAPTURE_BYTES - stdoutBytes;
            const slice = buf.length > remaining ? buf.subarray(0, remaining) : buf;
            stdoutChunks.push(slice);
            stdoutBytes += slice.length;
          }
        );

      }

      if (child.stderr) {

        child.stderr.on(
          "data",
          (chunk) => {
            if (stderrBytes >= MAX_CAPTURE_BYTES) return;
            const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), "utf8");
            const remaining = MAX_CAPTURE_BYTES - stderrBytes;
            const slice = buf.length > remaining ? buf.subarray(0, remaining) : buf;
            stderrChunks.push(slice);
            stderrBytes += slice.length;
          }
        );

      }

      child.on(
        "error",
        (error) => {

          finish(
            -1,
            false,
            error?.message ||
              String(error)
          );

        }
      );

      child.on(
        "close",
        (code) => {

          finish(
            Number.isInteger(code)
              ? code
              : -1,
            code === 0
          );

        }
      );

      if (timeoutMs > 0) {

        timer = setTimeout(
          () => {

            if (finished) {
              return;
            }

            if (child?.pid) killProcessTree(child.pid);
            try {
              child.kill();
            } catch (_) {}

            finish(
              124,
              false,
              "Timeout ao executar PowerShell."
            );

          },
          timeoutMs
        );

      }
    });
  }

  // ========================================================
  // DRIVERS:SCAN
  // ========================================================
  //
  // Usa:
  //   resources/scripts/scan-drivers.ps1
  //
  // Somente leitura.
  //
  // ========================================================

  let cachedDriversScan = null;
  let lastDriversScanTime = 0;
  let inFlightDriversScan = null;

  ipcMain.handle(
    "drivers:scan",
    async (_event, payload) => {
      const force = Boolean(payload?.force);
      const now = Date.now();

      if (!force && cachedDriversScan && now - lastDriversScanTime < 60_000) {
        return cachedDriversScan;
      }

      if (inFlightDriversScan) {
        return inFlightDriversScan;
      }

      inFlightDriversScan = (async () => {
        try {
          const scriptPath = getScriptPath("scan-drivers.ps1");
          if (!scriptPath) {
            return {
              ok: false,
              error: "Não foi possível localizar scan-drivers.ps1."
            };
          }

          sendProgress({ phase: "start", what: "scan" });

          const result = await execPromise(
            getPowerShellPath(),
            [
              "-NoProfile",
              "-NonInteractive",
              "-ExecutionPolicy",
              "Bypass",
              "-File",
              scriptPath
            ],
            {
              windowsHide: true,
              maxBuffer: 20 * 1024 * 1024,
              timeout: 45000
            }
          );

          const stdout = String(result?.stdout || "").replace(/^\uFEFF/, "").trim();
          const stderr = String(result?.stderr || "").trim();

          if (!stdout) {
            sendProgress({ phase: "done", what: "scan", code: 0 });
            const emptyRes = { ok: true, drivers: [], data: [], raw: "", stderr };
            cachedDriversScan = emptyRes;
            lastDriversScanTime = Date.now();
            return emptyRes;
          }

          let parsed;
          try {
            parsed = JSON.parse(stdout);
          } catch (error) {
            sendProgress({ phase: "done", what: "scan", code: 1, error: error.message });
            return {
              ok: false,
              error: "scan-drivers.ps1 retornou um JSON inválido.",
              raw: stdout.slice(0, 10000),
              stderr,
              details: error.message
            };
          }

          const drivers = Array.isArray(parsed) ? parsed : (parsed?.drivers ?? parsed?.data ?? parsed);
          sendProgress({ phase: "done", what: "scan", code: 0 });

          const res = { ok: true, drivers, data: drivers, raw: stdout, stderr };
          cachedDriversScan = res;
          lastDriversScanTime = Date.now();
          return res;
        } catch (error) {
          console.error("[Drivers Scan Error]", error);
          sendProgress({ phase: "done", what: "scan", code: -1, error: error?.message || String(error) });
          if (cachedDriversScan) return cachedDriversScan;
          return { ok: false, error: error?.message || String(error) };
        } finally {
          inFlightDriversScan = null;
        }
      })();

      return inFlightDriversScan;
    }
  );

 // ========================================================
// DRIVERS:DETECT
// ========================================================
// Detecção rápida de GPU, CPU, placa-mãe, BIOS e Windows.
// Somente leitura.
// ========================================================

ipcMain.handle(
  "drivers:detect",
  async () => {

    const script = `
$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'

try {
    [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
} catch {}

$gpu = @(
    Get-CimInstance Win32_VideoController |
    Select-Object Name, DriverVersion, DriverDate, AdapterCompatibility
)

$cpu = @(
    Get-CimInstance Win32_Processor |
    Select-Object Name, Manufacturer, Caption
)

$mb = @(
    Get-CimInstance Win32_BaseBoard |
    Select-Object Manufacturer, Product, Version
)

$bios = @(
    Get-CimInstance Win32_BIOS |
    Select-Object SMBIOSBIOSVersion, Manufacturer, ReleaseDate
)

$os = @(
    Get-CimInstance Win32_OperatingSystem |
    Select-Object Caption, Version, BuildNumber, OSArchitecture
)

$result = [ordered]@{
    gpu       = $gpu
    cpu       = $cpu
    baseboard = $mb
    bios      = $bios
    os        = $os
}

$result | ConvertTo-Json -Depth 8 -Compress
`;

    sendProgress({
      phase: "start",
      what: "detect"
    });

    const result = await runPsInline(
      script,
      45000
    );

    const raw = String(
      result.stdout || ""
    ).replace(/^\uFEFF/, "").trim();

    let parsed = null;

    if (raw) {
      try {
        parsed = JSON.parse(raw);
      } catch (_) {
        parsed = null;
      }
    }

    if (!result.ok && !parsed) {

      sendProgress({
        phase: "done",
        what: "detect",
        code: Number.isInteger(result.code)
          ? result.code
          : -1,
        error:
          result.error ||
          result.stderr ||
          "Falha na detecção."
      });

      return {
        ok: false,
        code: Number.isInteger(result.code)
          ? result.code
          : -1,
        error:
          result.error ||
          result.stderr ||
          "Falha ao detectar hardware e drivers.",
        data: null,
        raw,
        stderr: result.stderr || ""
      };
    }

    sendProgress({
      phase: "done",
      what: "detect",
      code: Number.isInteger(result.code)
        ? result.code
        : 0
    });

    return {
      ok: true,
      code: Number.isInteger(result.code)
        ? result.code
        : 0,
      data: parsed,
      raw,
      stderr: result.stderr || ""
    };
  }
);

  // ========================================================
  // DRIVERS:UPDATE
  // ========================================================
  //
  // Executa:
  //   resources/scripts/drivers.ps1
  //
  // Parâmetros:
  //   -Kind gpu|chipset|bios|all
  //   -AcceptOptional true|false
  //
  // ========================================================

  ipcMain.handle(
    "drivers:update",
    async (
      _event,
      payload = {}
    ) => {

      cachedDriversScan = null; // Invalida cache de drivers

      let kind = "all";
      let acceptOptional = false;

      try {

        kind =
          String(
            payload?.kind ||
              "all"
          ).toLowerCase();

        acceptOptional =
          Boolean(
            payload?.acceptOptional
          );

      } catch (error) {

        return {
          ok: false,
          error:
            "Parâmetros inválidos: " +
            (
              error?.message ||
              String(error)
            )
        };

      }

      const allowed =
        new Set([
          "gpu",
          "chipset",
          "bios",
          "all"
        ]);

      const safeKind =
        allowed.has(kind)
          ? kind
          : "all";

      // Coloca o trabalho em background.
      setImmediate(
        async () => {

          try {

            sendProgress({
              phase: "start",
              what: "update",
              kind: safeKind,
              acceptOptional
            });

            const optionalArg =
              acceptOptional
                ? "true"
                : "false";

            const runner =
              runPowerShell(
                "drivers.ps1",
                [
                  "-Kind",
                  safeKind,

                  "-AcceptOptional",
                  optionalArg
                ],
                {
                  channel: "drivers",
                  timeoutMs: 60 * 1000,
                  onProgress: (_ch, evt) => {
                    if (evt?.type === "stdout" || evt?.type === "stderr") {
                      sendProgress({
                        phase: "log",
                        what: "update",
                        kind: safeKind,
                        stream: evt.type,
                        text: evt.text
                      });
                    }
                  }
                }
              );

            if (
              !runner ||
              !runner.promise
            ) {

              throw new Error(
                "runPowerShell não retornou um runner válido."
              );

            }

            const result =
              await runner.promise;

            sendProgress({
              phase: "done",
              what: "update",
              kind: safeKind,
              code:
                Number.isInteger(
                  result?.code
                )
                  ? result.code
                  : -1,

              ok:
                result?.ok === true
            });

          } catch (error) {

            const message =
              error?.message ||
              String(error);

            console.error(
              "[Drivers Update Error]",
              error
            );

            sendProgress({
              phase: "done",
              what: "update",
              kind: safeKind,
              code: -1,
              ok: false,
              error: message
            });

          }

        }
      );

      // ACK imediato para o React.
      return {
        ok: true,
        queued: safeKind,
        acceptOptional
      };
    }
  );
}

// ==========================================================
// EXPORT
// ==========================================================

module.exports = {
  registerDriversHandlers
};