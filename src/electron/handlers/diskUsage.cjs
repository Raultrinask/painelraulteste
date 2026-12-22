// Consulta somente leitura: mostra o que ocupa espaço em um disco ou pasta.
const fs = require("fs");
const path = require("path");
const { cleanPath } = require("./leftoverRules.cjs");
const win = path.win32;

// Soma os arquivos sem seguir atalhos de pasta. `partial` avisa que o tempo acabou.
async function measureFolder(root, { deadline = Infinity, cancelled = () => false } = {}) {
  const stack = [root];
  const total = { bytes: 0, files: 0, partial: false };
  while (stack.length) {
    if (Date.now() > deadline || cancelled()) { total.partial = true; break; }
    const dir = stack.pop();
    let entries;
    try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); }
    catch (_) { total.partial = true; continue; }
    const files = [];
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) stack.push(path.join(dir, entry.name));
      else if (entry.isFile()) files.push(path.join(dir, entry.name));
    }
    for (let i = 0; i < files.length; i += 128) {
      const stats = await Promise.all(files.slice(i, i + 128).map((file) => fs.promises.lstat(file).catch(() => null)));
      for (const stat of stats) if (stat) { total.bytes += stat.size; total.files += 1; }
    }
  }
  return total;
}

async function forEachLimited(list, limit, task) {
  const queue = [...list];
  await Promise.all(Array.from({ length: Math.min(limit, queue.length) }, async () => {
    while (queue.length) await task(queue.shift());
  }));
}

async function listUsage(target, { budgetMs = 45_000, cancelled } = {}) {
  const entries = (await fs.promises.readdir(target, { withFileTypes: true })).filter((entry) => !entry.isSymbolicLink());
  const deadline = Date.now() + budgetMs;
  const items = [];
  await forEachLimited(entries, 6, async (entry) => {
    const full = path.join(target, entry.name);
    if (entry.isDirectory()) {
      items.push({ name: entry.name, path: full, type: "folder", ...(await measureFolder(full, { deadline, cancelled })) });
    } else if (entry.isFile()) {
      const stat = await fs.promises.lstat(full).catch(() => null);
      if (stat) items.push({ name: entry.name, path: full, type: "file", bytes: stat.size, files: 1, partial: false });
    }
  });
  return items.sort((a, b) => b.bytes - a.bytes);
}

function registerDiskUsageHandlers(ipcMain, { shell } = {}) {
  let current = 0;

  ipcMain.handle("uninstaller:disk-usage", async (_event, payload = {}) => {
    const target = cleanPath(/^[a-z]:$/i.test(payload?.path || "") ? `${payload.path}\\` : payload?.path);
    if (!target) return { ok: false, error: "Escolha um disco ou uma pasta válida." };
    const ticket = ++current; // Uma nova consulta encerra a anterior.
    try {
      const items = await listUsage(target, { cancelled: () => ticket !== current });
      if (ticket !== current) return { ok: false, cancelled: true };
      const parent = win.dirname(target);
      return { ok: true, path: target, parent: parent === target ? null : parent, items: items.slice(0, 300), partial: items.some((item) => item.partial) };
    } catch (error) {
      return { ok: false, error: error?.code === "EPERM" || error?.code === "EACCES" ? "O Windows não deixou abrir esta pasta." : "Não foi possível ler esta pasta." };
    }
  });

  ipcMain.handle("uninstaller:cancel-disk-usage", () => { current += 1; return { ok: true }; });

  ipcMain.handle("uninstaller:show-in-folder", async (_event, payload = {}) => {
    const target = cleanPath(payload?.path);
    if (!target || !fs.existsSync(target)) return { ok: false, error: "Este item não existe mais." };
    (shell || require("electron").shell).showItemInFolder(target);
    return { ok: true };
  });
}

module.exports = { measureFolder, forEachLimited, listUsage, registerDiskUsageHandlers };
