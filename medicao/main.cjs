// Mede, no Electron e com os handlers reais, o tempo entre clicar na aba Desinstalador e a lista aparecer.
const { app, BrowserWindow, ipcMain } = require("electron");
const fs = require("fs"), path = require("path");
const root = path.resolve(process.env.BENCH_ROOT), out = process.env.BENCH_OUT, label = process.env.BENCH_LABEL;
const LIMIT = 200_000;
app.setPath("userData", fs.mkdtempSync(path.join(require("os").tmpdir(), "bench-")));
app.disableHardwareAcceleration();
const real = new Map(), times = [];
const h = (name) => require(path.join(root, "src/electron/handlers", name));
const scripts = (f) => path.join(root, "resources/scripts", f);
const fake = { handle: (c, fn) => real.set(c, fn), on() {}, removeHandler() {} };
h("uninstaller.cjs").registerUninstallerHandlers(fake, scripts);
h("disk.cjs").registerDiskHandlers(fake);
const S = { ok: true, authenticated: true, isAuthenticated: true, accepted: true, user: { id: "1", username: "t" }, entitlements: { isVip: true, plan: "VIP" } };
const channels = new Set([...fs.readFileSync(path.join(root, "src/electron/preload.cjs"), "utf8").matchAll(/"([a-z_-]+[:_-][a-zA-Z0-9:_-]+)"/g)].map((m) => m[1]));
let t0 = 0;
for (const c of channels) ipcMain.handle(c, async (e, ...a) => {
  if (!real.has(c)) return c.startsWith("auth:") || c.startsWith("terms") ? S : { ok: true };
  const s = Date.now();
  try { return await real.get(c)(e, ...a); } finally { times.push({ canal: c, inicio: s - t0, duracao: Date.now() - s }); }
});
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1280, height: 900, show: true, webPreferences: { preload: path.join(root, "src/electron/preload.cjs"), contextIsolation: true, sandbox: true, backgroundThrottling: false } });
  const js = (code) => win.webContents.executeJavaScript(code);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const file = path.join(root, "dist/index.html");
  await win.loadFile(file);
  await js(`localStorage.setItem("raul_onboarding_completed","true");localStorage.setItem("raul_auth_session",JSON.stringify({id:"1",name:"t",plan:"VIP",isVip:true}))`);
  win.webContents.reload(); await wait(6000);
  times.length = 0; t0 = Date.now();
  await js(`location.hash="#/uninstaller"`);
  let lista = null, discos = null;
  while (Date.now() - t0 < LIMIT && (lista === null || discos === null)) {
    const r = await js(`({l:[...document.querySelectorAll("button")].some(b=>b.textContent.trim()==="Desinstalar"),d:/GB livres/.test(document.body.innerText),e:/Falha ao listar/.test(document.body.innerText)})`);
    if (r.e) { lista = "erro em " + (Date.now() - t0); break; }
    if (r.l && lista === null) lista = Date.now() - t0;
    if (r.d && discos === null) discos = Date.now() - t0;
    if (lista !== null && discos === null && Date.now() - t0 > 60_000) break;
    await wait(20);
  }
  const line = JSON.stringify({ label, lista, discos, canais: times });
  if (lista === null) line + (await js("document.body.innerText")).slice(0, 300);
  fs.appendFileSync(out, line + "\n"); app.exit(0);
}).catch((e) => { fs.appendFileSync(out, JSON.stringify({ label, falha: String(e.stack) }) + "\n"); app.exit(1); });
setTimeout(() => { fs.appendFileSync(out, JSON.stringify({ label, falha: "tempo esgotado" }) + "\n"); app.exit(2); }, LIMIT + 40_000);
