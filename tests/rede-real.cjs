// Executa as ferramentas de rede de verdade. Só para máquinas descartáveis do GitHub: mexe na conexão.
if (process.env.GITHUB_ACTIONS !== "true") throw Error("Só roda em máquina descartável do GitHub.");
const { execFileSync } = require("node:child_process");
const shell = require("../src/electron/handlers/_adminShell.cjs");
const { registerNetworkHandlers } = require("../src/electron/handlers/network.cjs");
const os = require("node:os");
const fs = require("node:fs");
const path = require("node:path");

const handlers = {};
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rede-"));
registerNetworkHandlers({ handle: (k, fn) => { handlers[k] = fn; } }, null, null, { getPath: () => dir });
const call = (channel, data) => handlers[channel]({}, data);
let failed = 0;
async function step(name, run, check) {
  const start = Date.now();
  let res;
  try { res = await run(); } catch (e) { res = { threw: e.message }; }
  const good = Boolean(check(res));
  if (!good) failed++;
  console.log(`${good ? "OK  " : "ERRO"} ${name} (${Date.now() - start} ms): ${JSON.stringify(res).slice(0, 700)}`);
}

(async () => {
  const limited = process.argv.includes("--limitado");
  console.log("Administrador:", await shell.isAdmin(), "| Windows", os.release());
  await step("permissão detectada", () => shell.isAdmin(), v => v === !limited);
  const { adapters } = await call("network:get-adapters");
  const nic = adapters.find(a => a.defaultRoute);
  console.log("Adaptador:", nic?.name, nic?.ifIndex);
  await step("IP fixo listado", () => call("network:fixed-ip-adapters"), r => r.ok && Array.isArray(r.adapters));
  await step("cópia do DNS atual sem administrador", () => shell.runScript(require("../src/electron/handlers/dnsBackup.cjs").capture(nic.ifIndex)), r => typeof r === "string" && JSON.parse(r).guid);
  await step("estado da compactação", () => require("../src/electron/handlers/memoryCompression.cjs").queryOrSetMemoryCompression("status"), r => typeof r.ok === "boolean" && !/\uFFFD/.test(JSON.stringify(r)));
  if (limited) {
    for (const channel of ["network:flush-dns", "network:reset-winsock", "network:reset-tcpip"])
      await step(channel + " com painel comum", () => call(channel), r => r.ok || (r.error.length < 200 && !/\$|EncodedCommand/.test(r.error)));
    process.exit(failed ? 1 : 0);
  }
  await step("script como administrador pela janela do Windows", () => shell.runElevated("'ação ' + ('y' * 3000)"), r => r.length === 3005);
  await step("erro na execução elevada é curto", () => shell.runElevated("throw 'Não deu.'"), r => r.threw === "Não deu.");
  await step("limpar cache DNS", () => call("network:flush-dns"), r => r.ok);
  await step("trocar DNS para Cloudflare", () => call("network:set-dns", { ifIndex: nic.ifIndex, provider: "cloudflare", renewIp: true }), r => r.ok && r.flushed);
  await step("voltar DNS anterior", () => call("network:restore-dns", { ifIndex: nic.ifIndex, mode: "previous" }), r => r.ok);
  await step("DNS automático", () => call("network:restore-dns", { ifIndex: nic.ifIndex, mode: "auto" }), r => r.ok);
  await step("renovar IP", () => call("network:renew-ip", { adapterName: nic.name }), r => r.ok || r.fixedIp);
  const opt = {};
  require("../src/electron/handlers/networkOptimizer.cjs").registerNetworkOptimizerHandlers({ handle: (k, fn) => { opt[k] = fn; } }, { getPath: () => dir });
  await step("estado do otimizador", () => opt["network:optimizer-status"]({}, { ifIndex: nic.ifIndex }), r => r.ok);
  await step("reparo CHKDSK", () => require("../src/electron/handlers/systemRepair.cjs").runRepair({ tool: "chkdsk", drive: "C:" }, shell), r => r.output && !/\uFFFD|\0/.test(r.output));
  await step("redefinir Winsock", () => call("network:reset-winsock"), r => r.ok);
  await step("redefinir TCP/IP", () => call("network:reset-tcpip"), r => r.ok);
  console.log(execFileSync("netsh.exe", ["int", "ip", "reset"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).slice(0, 1500));
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
