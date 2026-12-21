// Mesma sessão, 500 processos, 50 grupos e duas candidaturas. Sem acesso a processos.
const { groupsFromCsv, createSaver } = require("../src/electron/handlers/memorySaver.cjs");
const assert = require("node:assert/strict");
const path = require("node:path");
const os = require("node:os");
const { randomUUID } = require("node:crypto");
const csv = Array.from({ length: 500 }, (_, i) => {
  const n = i % 50;
  const name = ["chrome", "discord"][n] || "app" + n;
  return ['"'+name+'.exe"', '"'+(10+i)+'"', '"Console"', '"1"', '"'+(1000+i)+' K"'].join(",");
}).join("\r\n");

async function run() {
  const saver = createSaver({
    list: async () => groupsFromCsv(csv, 10),
    file: path.join(os.tmpdir(), randomUUID(), "priorities.json"),
    call: () => assert.fail("Alteração inesperada"),
  });
  const times = [];
  for (let batch = 0; batch < 25; batch++) {
    const start = performance.now();
    let sum = 0;
    for (let i = 0; i < 200; i++) {
      const result = await saver.snapshot();
      sum += result.apps[0].bytes;
      assert.equal(result.candidates.length, 2);
    }
    const us = (performance.now() - start) * 1000 / 200;
    assert.equal(sum, 12740 * 1024 * 200);
    if (batch >= 4) times.push(us);
  }
  times.sort((a,b) => a-b);
  console.log(process.versions.electron, "us min/median/max", times[0], times[10], times[20]);
}
run().catch(error => { console.error(error); process.exitCode = 1; });
