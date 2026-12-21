// Compare as mesmas entradas em memória sem escrever no Registro do Windows.
const assert = require("node:assert/strict");
const { TWEAKS } = require("../src/electron/handlers/optimization.cjs");
const { validSnapshot } = require("../src/electron/handlers/tweakSnapshots.cjs");
const catalog = require("../src-tauri/src/optimization/catalog.json");
const separate = ["disable_wsearch", "disable_sysmain", "disable_reserved_storage"];
assert.deepEqual(catalog.map(({ rules, ...item }) => item), TWEAKS.filter(t => !separate.includes(t.id)));
const data = catalog.filter(t => t.rules.length).map(({ id, rules }) => ({
  tweak: id, manualGameBar: false,
  registry: rules.map(({ path, name, value }) => ({
    path, name, value, exists: true, kind: typeof value === "string" ? "String" : "DWord",
  })),
}));
assert.equal(data.length, 27);
const times = [];
for (let batch = 0; batch < 25; batch++) {
  let accepted = 0;
  const start = performance.now();
  for (let i = 0; i < 1000; i++) {
    for (const entry of data) if (validSnapshot(entry.tweak, entry)) accepted++;
  }
  const us = performance.now() - start;
  assert.equal(accepted, 27000);
  if (batch >= 4) times.push(us);
}
times.sort((a,b) => a-b);
console.log(process.versions.electron, "27 backups us", times[10]);
