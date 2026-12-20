const fs = require("fs");
const path = require("path");

module.exports = function configureRendering(app) {
  const file = path.join(app.getPath("userData"), "panel-rendering.json");
  let lightweight = true;
  try {
    lightweight = JSON.parse(fs.readFileSync(file, "utf8"))?.lightweight !== false;
  } catch (error) {
    if (error.code !== "ENOENT") console.warn("Preferência de renderização ilegível.");
  }
  const active = lightweight;
  if (active) app.disableHardwareAcceleration();
  const status = () => ({ok:true, active, lightweight});
  return function register(handle) {
    handle("panel:render-mode", status);
    handle("panel:set-render-mode", (_, value) => {
      if (typeof value !== "boolean") return {ok:false};
      try {
        fs.mkdirSync(path.dirname(file), {recursive:true});
        fs.writeFileSync(file + ".tmp", JSON.stringify({lightweight:value}));
        fs.renameSync(file + ".tmp", file);
        lightweight = value;
        return status();
      } catch {
        return {ok:false};
      }
    });
  };
};
