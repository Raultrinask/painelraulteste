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

module.exports = { getPowerShellPath };
