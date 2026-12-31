const { runScript, runAsAdmin } = require("./_adminShell.cjs");
const { getMemoryCompressionRecommendation } = require("./memoryPolicy.cjs");

async function queryOrSetMemoryCompression(action) {
  const operation = action === "enable"
    ? "Enable-MMAgent -MemoryCompression"
    : action === "disable"
      ? "Disable-MMAgent -MemoryCompression"
      : "";
  const script = String.raw`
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
    $agent = try { Get-MMAgent -ErrorAction Stop } catch {
        # Sem administrador o Windows nega esta leitura, mas o processo da compactação continua visível.
        if (Get-Process -Name "Memory Compression" -ErrorAction SilentlyContinue) { [pscustomobject]@{ MemoryCompression = $true } }
        else { throw "O Windows só informa a compactação com o painel aberto como administrador." }
    }
    $property = $agent.PSObject.Properties['MemoryCompression']
    $enabled = if ($null -ne $property) { [bool]$property.Value } else { $null }
    if ($null -eq $enabled) { throw "Get-MMAgent não informou MemoryCompression neste Windows." }
    @{ ok = $true; totalRamGB = $ramGB; memoryCompression = $enabled } | ConvertTo-Json -Compress
} catch {
    @{ ok = $false; totalRamGB = $ramGB; error = $_.Exception.Message } | ConvertTo-Json -Compress
}
`;

  const output = await (operation ? runAsAdmin(script) : runScript(script));
  if (!output) throw new Error("O Windows não informou o estado da compactação de memória.");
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
      return { ok: false, needsAdmin: Boolean(error?.needsAdmin), error: error?.message || String(error) };
    }
  });
}

module.exports = { registerMemoryCompressionHandlers, queryOrSetMemoryCompression };
