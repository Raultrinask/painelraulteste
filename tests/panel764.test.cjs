const { test, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");

let read, drop, peek, calls;
beforeEach(async () => {
  const cache = await import("../src/lib/panelReads.mjs");
  cache.clearPanelReads();
  read = cache.panelRead;
  drop = cache.dropRead;
  peek = cache.peekPanelRead;
  calls = 0;
  global.window = { api: { invoke: async () => ++calls } };
});
afterEach(() => { delete global.window; });

test("Voltar à aba reutiliza consultas pendentes e recentes", async () => {
  const a = read("apps:list");
  const b = read("apps:list");
  assert.deepEqual(await Promise.all([a, b]), [1, 1]);
  assert.equal(await read("apps:list"), 1);
  assert.equal(await read("apps:list", { force: true }, true), 2);
  drop("apps:list");
  assert.equal(await read("apps:list"), 3);
});

test("Atualizar prevalece mesmo quando a consulta antiga termina por último", async () => {
  let resolveOld;
  window.api.invoke = () => ++calls === 1 ? new Promise(resolve => { resolveOld = resolve; }) : 2;
  const old = read("services:list");
  assert.equal(await read("services:list", undefined, true), 2);
  resolveOld(1);
  await old;
  assert.equal(await read("services:list"), 2);
});

test("Consultas vencidas são refeitas", async t => {
  const start = Date.now();
  t.mock.method(Date, "now", () => start);
  assert.equal(await read("memory:usage"), 1);
  Date.now.mock.mockImplementation(() => start + 501);
  assert.equal(await read("memory:usage"), 2);
});

test("Falhas não ficam salvas para a próxima abertura", async () => {
  window.api.invoke = async () => {
    if (++calls === 1) throw new Error("sem resposta");
    if (calls === 2) return { ok: false };
    return [];
  };
  await assert.rejects(read("drivers:scan"), /sem resposta/);
  assert.deepEqual(await read("drivers:scan"), { ok: false });
  assert.deepEqual(await read("drivers:scan"), []);
});

test("Nenhum comando de alteração passa pelo cache", async () => {
  assert.throws(() => read("memory:compression", "enable"), TypeError);
  assert.throws(() => read("memory:standbylist", "clear"), TypeError);
  assert.throws(() => read("services:set"), TypeError);
  assert.equal(calls, 0);
});

test("peekPanelRead expõe o último valor válido para abertura imediata (SWR)", async t => {
  const start = Date.now();
  t.mock.method(Date, "now", () => start);
  assert.equal(peek("services:list"), null);
  assert.equal(await read("services:list"), 1);
  assert.equal(peek("services:list"), 1);
  Date.now.mock.mockImplementation(() => start + 20_000);
  assert.equal(peek("services:list"), 1);
  drop("services:list");
  assert.equal(peek("services:list"), null);
});
