const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { Module, createRequire } = require("node:module");

// Injeta dependências somente no módulo em teste, sem iniciar processos do Windows.
function load(name, mocks) {
  const file = require.resolve("../src/electron/handlers/" + name + ".cjs");
  const local = createRequire(file);
  const mod = new Module(file, module);
  mod.require = key => Object.hasOwn(mocks, key) ? mocks[key] : local(key);
  mod.load(file);
  return mod.exports;
}

function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "panel-changes-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("histórico mantém gravações concorrentes e a marca de reversão", async t => {
  const dir = temp(t);
  const log = load("changeLog", { electron: { app: { getPath: () => dir } } });
  await Promise.all(Array.from({ length: 12 }, (_, id) => log.recordChange({ id })));
  assert.equal((await log.getChangeLog()).length, 12);
  await Promise.all([log.markReverted(4), log.recordChange({ id: 12 })]);
  const entries = await log.getChangeLog();
  assert.equal(entries.length, 13);
  assert.equal(entries.find(e => e.id === 4).reverted, true);
});

test("histórico ilegível é preservado e a fila se recupera após correção", async t => {
  const dir = temp(t);
  const file = path.join(dir, "change-log.json");
  const log = load("changeLog", { electron: { app: { getPath: () => dir } } });
  fs.writeFileSync(file, "[");
  await assert.rejects(log.recordChange({ id: 1 }));
  assert.equal(fs.readFileSync(file, "utf8"), "[");
  fs.writeFileSync(file, "[]");
  await log.recordChange({ id: 2 });
  assert.deepEqual(await log.getChangeLog(), [{ id: 2 }]);
});

function services() {
  const data = { mode: "Auto", runs: 0 };
  const handlers = {};
  const mod = load("services", {
    "./_psWorker.cjs": { runPersistentPs: async () => ({
      stdout: JSON.stringify([{ Name: "DiagTrack", StartMode: data.mode, State: "Stopped" }])
    }) },
    "./_runner.cjs": { runPowerShell() {
      data.runs++;
      return { promise: Promise.resolve({ ok: true, code: 0 }) };
    } },
    "./backup.cjs": { createBackup: async (_, entry) => {
      if (data.fail) throw Error("disco cheio");
      data.saved = entry;
      return "snapshot.json";
    } },
    "./changeLog.cjs": { recordChange: async () => { if (data.logFailure) throw Error("Histórico indisponível"); } }
  });
  mod.registerServicesHandlers({ handle: (key, fn) => handlers[key] = fn }, () => null);
  data.list = () => handlers["services:list"]({});
  data.set = () => handlers["services:set"]({}, { id: "DiagTrack", state: "disabled" });
  return data;
}

test("serviços captura o estado atual mesmo com cache anterior", async () => {
  const s = services();
  await s.list();
  s.mode = "Manual";
  assert.equal((await s.set()).ok, true);
  assert.equal(s.saved.previousStartupType, "manual");
});

for (const mode of ["Unknown", "NotInstalled", "falha de gravação"]) {
  test("serviços não altera o Windows sem cópia válida: " + mode, async () => {
    const s = services();
    if (mode === "falha de gravação") s.fail = true;
    else s.mode = mode;
    assert.equal((await s.set()).ok, false);
    assert.equal(s.runs, 0);
  });
}

function network(t, replies = []) {
  const dir = temp(t);
  const handlers = {};
  const commands = [];
  const shell = async command => {
    commands.push(command);
    if (!replies.length) throw new Error("Nenhum comando esperado");
    return replies.shift();
  };
  const mod = load("network", {
    "./_adminShell.cjs": { runScript: shell, runAsAdmin: shell, isAdmin: async () => true },
    dns: { promises: { Resolver: class {
      setServers() {}
      async resolve4() { return ["192.0.2.10"]; }
    } } },
    child_process: { execFile(cmd, args, options, done) {
      commands.push(args.at(-1));
      if (cmd === "ipconfig") return done(null, {});
      if (replies.length) return done(null, { stdout: replies.shift() });
      done(new Error("Nenhum comando esperado"));
    } }
  });
  mod.registerNetworkHandlers({ handle: (key, fn) => handlers[key] = fn }, null, null, { getPath: () => dir });
  return { handlers, commands };
}

test("DNS secundário inválido não é descartado silenciosamente", async t => {
  const { handlers, commands } = network(t);
  const res = await handlers["network:set-dns"]({}, { ifIndex: 2, primary: "192.0.2.1", secondary: "192.0.2.999" });
  assert.equal(res.ok, false);
  assert.deepEqual(commands, []);
});

for (const scenario of ["IPv6 divergente", "saída truncada", "IPv6 equivalente"]) {
  test("confirmação do DNS: " + scenario, async t => {
    const snapshot = {
      ifIndex: 2, guid: "11111111-1111-1111-1111-111111111111",
      isDhcp: true, auto6: true, servers: [], serversIpv6: []
    };
    const primary = "192.0.2.1";
    const match = scenario === "IPv6 equivalente";
    const response = scenario === "saída truncada" ? "{" : JSON.stringify({
      ok: true, appliedServers: [primary],
      appliedServersIpv6: [match ? "2001:0db8:0:0:0:0:0:1" : "2001:db8::2"]
    });
    const { handlers, commands } = network(t, [
      JSON.stringify(snapshot), response, JSON.stringify({ ok: true, mode: "previous", appliedServers: [] })
    ]);
    const result = await handlers["network:set-dns"]({}, {
      ifIndex: 2, primary, primaryIpv6: "2001:db8::1", flushDns: false
    });
    assert.equal(result.ok, match);
    assert.equal(commands.some(cmd => cmd.includes("-ResetServerAddresses")), !match);
    if (!match) assert.equal(result.rolledBack, true);
  });
}

test("restauração de DNS sem confirmação não informa sucesso", async t => {
  const { handlers } = network(t, ["{}"]);
  const result = await handlers["network:restore-dns"]({}, { ifIndex: 2, mode: "auto" });
  assert.equal(result.ok, false);
});

test("uma reversão em curso ou concluída não é repetida", async () => {
  const entry = { id: 1, tweakId: "exemplo" };
  let runs = 0;
  const undo = load("undo", {
    "./changeLog.cjs": {
      getChangeLog: async () => [entry],
      markReverted: async () => { entry.reverted = true; }
    },
    "./optimization.cjs": { getSnapshotDir: () => "snapshots" },
    "./_runner.cjs": { runPowerShell() {
      runs++;
      return { promise: Promise.resolve({ ok: true, code: 0 }) };
    } }
  });
  const handlers = {};
  undo.registerUndoHandlers({ handle: (key, fn) => handlers[key] = fn });
  const revert = () => handlers.undo_change({}, { id: 1 });
  const results = await Promise.all([revert(), revert()]);
  assert.equal(results.filter(r => r.ok).length, 1);
  assert.equal((await revert()).ok, false);
  assert.equal(runs, 1);
});

test("impede duas alterações simultâneas do mesmo serviço", async () => {
  const s = services();
  const results = await Promise.all([s.set(), s.set()]);
  assert.equal(results.filter(r => r.ok).length, 1);
  assert.equal(s.runs, 1);
});

test("serviço alterado com falha no histórico retorna aviso sem repetir a operação", async () => {
  const s = services();
  s.logFailure = true;
  const result = await s.set();
  assert.equal(result.ok, true);
  assert.match(result.message, /histórico/i);
  assert.equal(s.runs, 1);
});
