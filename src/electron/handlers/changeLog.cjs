const fs = require("fs");
const path = require("path");
const os = require("os");

function getLogFile() {
  try {
    const { app } = require("electron");
    if (app && typeof app.getPath === "function") {
      return path.join(app.getPath("userData"), "change-log.json");
    }
  } catch (_) {}
  return path.join(os.homedir(), "RaulNoLimits", "change-log.json");
}

module.exports.getChangeLog = async () => {
  const file = getLogFile();
  try {
    const data = await fs.promises.readFile(file, "utf8");
    const parsed = JSON.parse(data);
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
};

module.exports.recordChange = async (entry) => {
  const file = getLogFile();
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  const log = await module.exports.getChangeLog();
  log.unshift(entry);
  if (log.length > 50) log.length = 50;
  await fs.promises.writeFile(file, JSON.stringify(log, null, 2), "utf8");
};
