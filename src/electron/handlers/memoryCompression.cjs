const { execFile } = require("child_process");
const util = require("util");
const { getPowerShellPath } = require("./_powershell.cjs");
const { getMemoryCompressionRecommendation } = require("./memoryPolicy.cjs");

const execFileAsync = util.promisify(execFile);

async function queryOrSetMemoryCompression(action) {
  const operation = action === "enable"
    ? "Enable-MMAgent -MemoryCompression"
    : action === "disable"
      ? "Disable-MMAgent -MemoryCompression"
      : "";
  const script = String.raw`
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$ramGB = 0
try {
    $computer = Get-CimInstance Win32_ComputerSystem -ErrorAction SilentlyContinue
    if ($computer -and $computer.TotalPhysicalMemory) {
        $ramGB = [math]::Round(([double]$computer.TotalPhysicalMemory / 1GB), 2)
    }
} catch {}

try {
    if ("${operation}" -ne "") {
        ${operation}
    }
    $agent = Get-MMAgent -ErrorAction Stop
    $property = $agent.PSObject.Properties['MemoryCompression']
    $enabled = if ($null -ne $property) { [bool]$property.Value } else { $null }
    if ($null -eq $enabled) { throw "Get-MMAgent não informou MemoryCompression neste Windows." }
    @{ ok = $true; totalRamGB = $ramGB; memoryCompression = $enabled } | ConvertTo-Json -Compress
} catch {
    @{ ok = $false; totalRamGB = $ramGB; error = $_.Exception.Message } | ConvertTo-Json -Compress
}
`;

  const { stdout } = await execFileAsync(
    getPowerShellPath(),
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
    { windowsHide: true, timeout: 30000, maxBuffer: 1024 * 1024, encoding: "utf8" }
  );
  const output = String(stdout || "").trim().split(/\r?\n/).filter(Boolean).pop();
  if (!output) throw new Error("PowerShell não retornou o estado da compactação de memória.");
  return JSON.parse(output);
}

let cachedCompressionStatus = null;
let lastCompressionQuery = 0;

function registerMemoryCompressionHandlers(ipcMain) {
  if (!ipcMain || typeof ipcMain.handle !== "function") throw new TypeError("ipcMain inválido.");
  try { ipcMain.removeHandler("memory:compression"); } catch (_) {}
  ipcMain.handle("memory:compression", async (_event, action = "status") => {
    if (!["status", "enable", "disable"].includes(action)) return { ok: false, error: "Ação de memória inválida." };

    const now = Date.now();
    if (action === "status" && cachedCompressionStatus && now - lastCompressionQuery < 60_000) {
      return cachedCompressionStatus;
    }

    try {
      const result = await queryOrSetMemoryCompression(action);
      const recommendation = getMemoryCompressionRecommendation(result.totalRamGB);
      const desiredState = action === "enable" ? true : action === "disable" ? false : null;
      if (desiredState !== null && result.memoryCompression !== desiredState) {
        return { ...result, ok: false, recommendation, error: "O comando terminou, mas o Get-MMAgent não confirmou o estado solicitado." };
      }
      const response = {
        ...result,
        recommendation,
        changed: desiredState !== null,
        message: action === "status" ? "Estado lido pelo Get-MMAgent." : "Estado aplicado e confirmado pelo Get-MMAgent.",
      };
      if (action === "status" && response?.ok) {
        cachedCompressionStatus = response;
        lastCompressionQuery = Date.now();
      } else {
        cachedCompressionStatus = null;
      }
      return response;
    } catch (error) {
      return { ok: false, error: error?.message || String(error) };
    }
  });
}

module.exports = { registerMemoryCompressionHandlers, queryOrSetMemoryCompression };
