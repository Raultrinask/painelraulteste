const fs = require("fs");
const path = require("path");

let cachedPowerShellPath = null;

function getPowerShellPath() {
  if (cachedPowerShellPath) return cachedPowerShellPath;

  const windowsRoot = process.env.SystemRoot || process.env.WINDIR;

  if (windowsRoot) {
    const candidates = [
      path.join(windowsRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
    ];

    if (process.arch === "ia32" && process.env.PROCESSOR_ARCHITEW6432) {
      candidates.unshift(
        path.join(windowsRoot, "Sysnative", "WindowsPowerShell", "v1.0", "powershell.exe")
      );
    }

    const executable = candidates.find((candidate) => fs.existsSync(candidate));
    if (executable) {
      cachedPowerShellPath = executable;
      return executable;
    }
  }

  cachedPowerShellPath = "powershell.exe";
  return cachedPowerShellPath;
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
