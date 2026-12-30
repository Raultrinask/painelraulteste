const fs = require("fs");
const path = require("path");

let cachedPowerShellPath = null;

function getPowerShellPath() {
  if (cachedPowerShellPath) return cachedPowerShellPath;

  if (process.platform !== "win32") return "powershell.exe";
  // O link SystemRoot do kernel independe das variáveis herdadas e do PATH.
  const system = process.arch === "ia32" ? "SysWOW64" : "System32";
  const exe = fs.realpathSync.native(
    String.raw`\\?\GLOBALROOT\SystemRoot` + "\\" + system + String.raw`\WindowsPowerShell\v1.0\powershell.exe`
  );
  if (!path.isAbsolute(exe) || !fs.statSync(exe).isFile()) throw new Error("PowerShell do Windows indisponível.");
  cachedPowerShellPath = exe;
  return exe;
}

// O processo elevado recebe o código em memória, sem reabrir scripts temporários.
async function runElevatedNetworkScript(script, timeout) {
  const exe = getPowerShellPath();
  if (!path.isAbsolute(exe)) throw new Error("Windows PowerShell indisponível.");
  const output = path.join(require("os").tmpdir(), "raul-" + require("crypto").randomUUID() + ".json");
  const wrapped = `
    $ErrorActionPreference = 'Stop'
    try {
      $value = & {
        ${script}
      }
      $response = @{ ok = $true; data = ($value | Out-String) }
    } catch {
      $response = @{ ok = $false; data = $_.Exception.Message }
    }
    $bytes = [Text.Encoding]::UTF8.GetBytes(($response | ConvertTo-Json -Compress))
    $stream = [IO.File]::Open('${output.replace(/'/g, "''")}', 'CreateNew', 'Write', 'None')
    try { $stream.Write($bytes, 0, $bytes.Length) } finally { $stream.Dispose() }
  `;
  const command = Buffer.from(wrapped, "utf16le").toString("base64");
  const launcher = `$ErrorActionPreference='Stop'; Start-Process -FilePath (Join-Path $PSHOME 'powershell.exe') -ArgumentList '-NoProfile -NonInteractive -EncodedCommand ${command}' -Verb RunAs -Wait`;
  const run = require("util").promisify(require("child_process").execFile);
  try {
    await run(exe, ["-NoProfile", "-NonInteractive", "-Command", launcher], { windowsHide: true, timeout });
    const result = JSON.parse(fs.readFileSync(output, "utf8"));
    if (!result.ok) throw new Error(result.data);
    return result.data.trim();
  } finally {
    try { fs.unlinkSync(output); } catch (_) {}
  }
}

module.exports = { getPowerShellPath, runElevatedNetworkScript };
