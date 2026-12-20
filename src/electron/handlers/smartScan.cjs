const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");
const util = require("util");
const execFilePromise = util.promisify(execFile);

let cachedSmartScan = null;
let lastSmartScanTime = 0;
let inFlightSmartScan = null;

const invalidateCache = () => {
  cachedSmartScan = null;
  lastSmartScanTime = 0;
};

module.exports.invalidateCache = invalidateCache;

async function getFolderSizeBounded(rootDir, maxEntries = 8000, maxMs = 2500) {
  if (!rootDir) return null;
  const deadline = Date.now() + maxMs;
  let totalBytes = 0;
  let entries = 0;
  const stack = [rootDir];

  while (stack.length > 0 && entries < maxEntries && Date.now() < deadline) {
    const dir = stack.pop();
    let items;
    try {
      items = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch (_) {
      continue;
    }
    for (const item of items) {
      if (entries >= maxEntries || Date.now() >= deadline) break;
      entries++;
      if (item.isSymbolicLink()) continue;
      const fullPath = path.join(dir, item.name);
      if (item.isDirectory()) {
        stack.push(fullPath);
      } else if (item.isFile()) {
        try {
          const st = await fs.promises.lstat(fullPath);
          totalBytes += st.size || 0;
        } catch (_) {}
      }
    }
  }

  return Math.round(totalBytes / (1024 * 1024));
}

module.exports.smart_scan = async (options = {}) => {
  const force = Boolean(options?.force);
  const now = Date.now();
  if (!force && cachedSmartScan && now - lastSmartScanTime < 60_000) {
    return cachedSmartScan;
  }
  if (inFlightSmartScan) {
    return inFlightSmartScan;
  }

  inFlightSmartScan = (async () => {
    let powerPlan = "";
    try {
      const { stdout } = await execFilePromise("powercfg.exe", ["/GETACTIVESCHEME"], {
        windowsHide: true,
        timeout: 2500,
      });
      const match = stdout.match(/([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\s*\(([^)]+)\)/);
      if (match) powerPlan = `${match[2].trim()} (${match[1]})`;
    } catch (_) {}

    let gameMode = "OFF";
    let systemResponsiveness = null;
    let wuauserv = "unknown";

    try {
      const { stdout } = await execFilePromise(
        "reg.exe",
        ["query", "HKCU\\Software\\Microsoft\\GameBar", "/v", "AllowAutoGameMode"],
        { windowsHide: true, timeout: 2000 }
      );
      const m = stdout.match(/REG_DWORD\s+0x([0-9a-fA-F]+)/);
      if (m) gameMode = parseInt(m[1], 16) === 1 ? "ON" : "OFF";
    } catch (_) {
      try {
        const { stdout } = await execFilePromise(
          "reg.exe",
          ["query", "HKCU\\Software\\Microsoft\\GameBar", "/v", "AutoGameModeEnabled"],
          { windowsHide: true, timeout: 2000 }
        );
        const m = stdout.match(/REG_DWORD\s+0x([0-9a-fA-F]+)/);
        if (m) gameMode = parseInt(m[1], 16) === 1 ? "ON" : "OFF";
      } catch (_) {}
    }

    try {
      const { stdout } = await execFilePromise(
        "reg.exe",
        ["query", "HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile", "/v", "SystemResponsiveness"],
        { windowsHide: true, timeout: 2000 }
      );
      const m = stdout.match(/REG_DWORD\s+0x([0-9a-fA-F]+)/);
      if (m) systemResponsiveness = parseInt(m[1], 16);
    } catch (_) {}

    try {
      const { stdout } = await execFilePromise("sc.exe", ["query", "wuauserv"], {
        windowsHide: true,
        timeout: 2000,
      });
      if (/RUNNING/.test(stdout)) wuauserv = "Running";
      else if (/STOPPED/.test(stdout)) wuauserv = "Stopped";
    } catch (_) {}

    let tempSize = null;
    try {
      const tempDir = process.env.TEMP || process.env.TMP;
      if (tempDir) {
        tempSize = await getFolderSizeBounded(tempDir, 8000, 2500);
      }
    } catch (_) {
      tempSize = cachedSmartScan?.tempSizeMb ?? null;
    }

    cachedSmartScan = {
      powerPlan,
      gameMode,
      systemResponsiveness,
      wuauserv,
      tempSizeMb: tempSize,
    };
    lastSmartScanTime = Date.now();
    return cachedSmartScan;
  })().finally(() => {
    inFlightSmartScan = null;
  });

  return inFlightSmartScan;
};
