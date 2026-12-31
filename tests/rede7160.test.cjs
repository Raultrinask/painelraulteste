const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createNetworkTools } = require("../src/electron/handlers/networkTools.cjs");
const { runRepair, readable } = require("../src/electron/handlers/systemRepair.cjs");
const { restartAsAdmin } = require("../src/electron/handlers/restartAdmin.cjs");
const windows = process.platform === "win32";
const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

function tools({ admin = false, flushFails = false, script = "{}", elevated = "" } = {}) {
  const asked = [];
  return { asked, ...createNetworkTools({
    isAdmin: async () => admin,
    runScript: async () => script,
    runAsAdmin: async code => { asked.push(code); if (elevated instanceof Error) throw elevated; return elevated; },
    exec: async () => { if (flushFails) throw new Error("Command failed: ipconfig /flushdns"); return { stdout: "" }; },
  }) };
}

test("limpar cache DNS só pede permissão quando o Windows exige", async () => {
  const old = tools();
  assert.equal((await old.flushDns()).ok, true);
  assert.equal(old.asked.length, 0);
  const strict = tools({ flushFails: true });
  assert.equal((await strict.flushDns()).ok, true);
  assert.match(strict.asked[0], /flushdns/);
  await assert.rejects(tools({ flushFails: true, admin: true }).flushDns(), /Cliente DNS/);
});

test("renovar IP não diz que renovou em adaptador de IP fixo", async () => {
  const fixed = tools({ script: '{"dhcp":false}' });
  const res = await fixed.renewIp({ adapterName: "Radmin VPN" });
  assert.equal(res.ok, false);
  assert.equal(res.fixedIp, true);
  assert.equal(fixed.asked.length, 0);
  const auto = tools({ script: '{"dhcp":true}' });
  assert.equal((await auto.renewIp({ adapterName: "Conexão Local" })).ok, true);
  assert.match(auto.asked[0], /\/renew 'Conexão Local'/);
  for (const bad of ["", "/release", "-all", "a'; calc", "*"]) assert.equal((await auto.renewIp({ adapterName: bad })).ok, false);
});

test("Winsock e TCP/IP pedem administrador e recusar a permissão não vira sucesso", async () => {
  const yes = tools({ elevated: "12" });
  assert.equal((await yes.resetWinsock()).ok, true);
  assert.equal((await yes.resetTcpip()).items, 12);
  assert.equal(yes.asked.length, 2);
  const no = tools({ elevated: new Error("Você não deu a permissão") });
  await assert.rejects(no.resetWinsock(), /permissão/);
  await assert.rejects(no.resetTcpip(), /permissão/);
});

test("adaptadores de IP fixo chegam como lista", async () => {
  assert.deepEqual(await tools({ script: '["Radmin VPN"]' }).fixedIpAdapters(), ["Radmin VPN"]);
  assert.deepEqual(await tools({ script: "[]" }).fixedIpAdapters(), []);
});

test("a permissão nunca é detectada pelo texto do erro", () => {
  for (const file of ["network", "networkOptimizer", "_adminShell"])
    assert.doesNotMatch(read(`src/electron/handlers/${file}.cjs`), /acesso negado\||requer eleva\||requires elevation\|/i);
});

test("reparo do sistema pede permissão, limpa a saída e mostra o código", async () => {
  const run = code => runRepair({ tool: "sfc" }, { runAsAdmin: async () => JSON.stringify({ code, text: "V\0erificação 10% concluída\r\nTudo certo" }) });
  assert.deepEqual([(await run(0)).ok, (await run(0)).output], [true, "Tudo certo"]);
  assert.match((await run(1)).error, /código 1/);
  assert.equal((await runRepair({ tool: "chkdsk", drive: "C: & calc" }, {})).ok, false);
  assert.equal((await runRepair({ tool: "constructor" }, {})).ok, false);
  assert.equal(readable("[====  12,5%  ]\nfim"), "fim");
});

test("reabrir como administrador só fecha o painel depois da permissão", async () => {
  let quits = 0;
  const app = { isPackaged: true, quit: () => quits++ };
  const refuse = { isAdmin: async () => false, runElevated: async () => { throw Object.assign(new Error("não"), { cancelled: true }); } };
  assert.equal((await restartAsAdmin(app, refuse)).ok, false);
  await new Promise(r => setTimeout(r, 400));
  assert.equal(quits, 0);
  assert.equal((await restartAsAdmin(app, { isAdmin: async () => false, runElevated: async () => "" })).ok, true);
  await new Promise(r => setTimeout(r, 400));
  assert.equal(quits, 1);
});

test("a limpeza não diz que limpou o DNS quando o Windows recusou", () => {
  const block = read("resources/scripts/cleanup.ps1").split('"dns_cache" {')[1].split('"windows_update" {')[0];
  assert.match(block, /\$LASTEXITCODE -eq 0/);
  assert.match(block, /exit 2/);
});

test("PowerShell devolve acentos e um erro curto, sem o código", { skip: !windows }, async () => {
  const { runScript } = require("../src/electron/handlers/_adminShell.cjs");
  assert.equal(await runScript("'Conexão de Rede – ação'"), "Conexão de Rede – ação");
  await assert.rejects(runScript("$segredo = 1; throw 'Não deu.'"), error => error.message === "Não deu.");
  assert.equal((await runScript("'x' * 5000")).length, 5000);
});

test("uso do disco vem do driver", { skip: !windows }, async () => {
  const { runPowerShell } = require("../src/electron/handlers/_runner.cjs");
  const res = await runPowerShell("disk-busy.ps1", [], { timeoutMs: 30000 }).promise;
  const list = JSON.parse(res.stdout);
  assert.ok(list.length >= 3 && list.every(n => n >= 0 && n <= 100), res.stdout + res.stderr);
});
