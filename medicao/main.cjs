// Roda o painel de verdade e mede cada aba: quanto tempo a tela de carregamento fica visível
// e quanto tempo até todas as consultas da aba responderem. Só a conta é simulada.
const { app, BrowserWindow, ipcMain } = require("electron");
const fs = require("fs"), path = require("path"), os = require("os");
const root = path.resolve(process.env.BENCH_ROOT), out = process.env.BENCH_OUT, label = process.env.BENCH_LABEL;
const rotas = process.env.BENCH_ROTAS.split(","), LIMITE = Number(process.env.BENCH_LIMITE || 90) * 1000;
const grava = (o) => fs.appendFileSync(out, JSON.stringify({ label, ...o }) + "\n");
app.setPath("userData", fs.mkdtempSync(path.join(os.tmpdir(), "bench-")));
const conta = { ok: true, authenticated: true, isAuthenticated: true, accepted: true, user: { id: "1", username: "t", name: "t", plan: "VIP", isVip: true }, entitlements: { isVip: true, plan: "VIP" } };
let calls = [];
const handle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (canal, fn) => handle(canal, async (...a) => {
  if (canal.startsWith("auth:")) return conta;
  if (canal === "entitlements:get-all") return { ok: true, isVip: true, plan: "VIP", entitlements: {} };
  const c = { canal, t: Date.now(), fim: null }; calls.push(c);
  try { return await fn(...a); } finally { c.fim = Date.now(); }
});
const T0 = Date.now();
setTimeout(() => { grava({ falha: "tempo esgotado" }); process.exit(2); }, 25 * 60_000);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
require(path.join(root, "src/electron/main.cjs"));
(async () => {
  await app.whenReady();
  let win; while (!(win = BrowserWindow.getAllWindows()[0])) await wait(20);
  const js = (code) => win.webContents.executeJavaScript(code);
  const ate = async (code, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (await js(code).catch(() => false)) return Date.now() - t; await wait(25); } return null; };
  await ate(`!!document.body&&location.href!=="about:blank"&&document.readyState==="complete"`, 30_000);
  await js(`localStorage.setItem("raul_onboarding_completed","true");localStorage.setItem("raul_auth_session",JSON.stringify({id:"1",name:"t",plan:"VIP",isVip:true}))`);
  win.webContents.reload(); await wait(300);
  const tAbertura = Date.now();
  await ate(`!document.getElementById("boot-splash")&&!!document.querySelector(".main-content")`, 40_000);
  grava({ abertura: Date.now() - tAbertura });
  // "sozinha": espera o início acalmar. "direto": vai para a aba assim que o painel abre.
  if (process.env.BENCH_MODO !== "direto") { const t = Date.now(); while (Date.now() - t < LIMITE && calls.some((c) => !c.fim)) await wait(100); await wait(1000); }
  for (const rota of rotas) {
    const t = Date.now(); const antes = calls.length;
    await js(`location.hash="#${rota}"`); await wait(60);
    const visivel = `[...document.querySelectorAll(".tab-loading-card")].some(e=>e.getClientRects().length>0)`;
    let some = null, quieto = null;
    while (Date.now() - t < LIMITE) {
      const v = await js(visivel);
      if (v) some = null; else if (some === null) some = Date.now() - t;
      const novas = calls.slice(antes);
      const pend = novas.some((c) => !c.fim);
      if (some !== null && !pend && Date.now() - t - some > 700) { quieto = Math.max(some, ...novas.filter((c) => c.t - t < 5000).map((c) => c.fim - t)); break; }
      // Abas com leitura ao vivo nunca ficam quietas; basta o primeiro lote.
      if (some !== null && novas.filter((c) => c.t - t < Math.max(1500, some)).every((c) => c.fim) && Date.now() - t - some > 4000) { quieto = Math.max(some, ...novas.filter((c) => c.t - t < Math.max(1500, some)).map((c) => c.fim - t)); break; }
      await wait(25);
    }
    grava({ rota, tela: some, dados: quieto, canais: calls.slice(antes).filter((c) => !c.fim || c.fim - c.t > 400).map((c) => `${c.canal}:${c.fim ? c.fim - c.t : "sem resposta"}`).slice(0, 12) });
  }
  process.exit(0);
})().catch((e) => { grava({ falha: String(e.stack) }); process.exit(1); });
