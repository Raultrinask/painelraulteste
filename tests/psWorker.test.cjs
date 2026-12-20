const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const { runPersistentPs, disposePsWorker } = require("../src/electron/handlers/_psWorker.cjs");

after(() => {
  disposePsWorker();
});

test("runPersistentPs executa consultas sequenciais com UTF-8 e sem erro", async () => {
  if (process.platform !== "win32") return;
  const r1 = await runPersistentPs("Write-Output 'ok-1'", 8000);
  const r2 = await runPersistentPs("Write-Output 'ação-2'", 8000);
  assert.equal(r1.ok, true);
  assert.equal(r1.stdout.trim(), "ok-1");
  assert.equal(r2.ok, true);
  assert.equal(r2.stdout.trim(), "ação-2");
});

test("runPersistentPs isola exceções e mantém o worker utilizável na próxima chamada", async () => {
  if (process.platform !== "win32") return;
  const bad = await runPersistentPs("throw 'falha simulada'", 8000);
  assert.equal(bad.ok, true);
  assert.match(bad.stderr, /falha simulada/i);
  const next = await runPersistentPs("Write-Output 'recuperado'", 8000);
  assert.equal(next.stdout.trim(), "recuperado");
});
