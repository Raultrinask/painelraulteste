const { dialog, shell } = require("electron");
const { randomUUID } = require("node:crypto");
const path = require("node:path");
const { runPowerShell } = require("./_runner.cjs");

async function query(mode, file) {
  const args = ["-Mode", mode];
  if (file) args.push("-GamePath", file);
  const res = await runPowerShell("gpu-settings.ps1", args, { timeoutMs: 15000 }).promise;
  if (!res.ok) throw new Error(res.stderr || "Falha ao consultar as preferências da GPU.");
  return JSON.parse(res.stdout.trim());
}

function registerGpuSettings(ipc, getWindow) {
  let selected;
  ipc.handle("gpu:info", () => query("info"));
  ipc.handle("gpu:select-game", async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(getWindow(), {
      title: "Escolha o executável do jogo", properties: ["openFile"],
      filters: [{ name: "Executáveis", extensions: ["exe"] }]
    });
    if (canceled) return { canceled: true };
    const file = filePaths[0];
    if (!path.isAbsolute(file) || path.extname(file).toLowerCase() !== ".exe") return { ok: false, error: "Escolha um arquivo .exe." };
    const res = await query("read", file);
    if (!res.ok) return res;
    selected = { file, id: randomUUID() };
    return { ...res, name: path.basename(file), id: selected.id };
  });
  ipc.handle("gpu:preference", (_event, args) => {
    if (!selected || args?.id !== selected.id || !["system", "saving", "performance"].includes(args?.mode)) {
      return { ok: false, error: "Selecione o jogo e a preferência gráfica novamente." };
    }
    return query(args.mode, selected.file);
  });
  ipc.handle("gpu:open-settings", async (_event, page) => {
    const pages = { display: "ms-settings:display-advanced", graphics: "ms-settings:display-advancedgraphics", defaults: "ms-settings:display-advancedgraphics-default" };
    if (!Object.hasOwn(pages, page)) return { ok: false, error: "Página indisponível." };
    await shell.openExternal(pages[page]);
    return { ok: true };
  });
}
module.exports = { registerGpuSettings };
