// Rodar com ELECTRON_RUN_AS_NODE=1. Só cria e remove dados descartáveis.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const assert = require("node:assert/strict");
const { safeCleanTempDir } = require("../src/electron/handlers/smartClean.cjs");

async function benchmark() {
  const times = [];
  for (let round = 0; round < 10; round++) {
    const parent = fs.mkdtempSync(path.join(os.tmpdir(), "cleanup-"));
    try {
      const root = path.join(parent, "local", "Temp");
      for (let d = 0; d < 30; d++) {
        const dir = path.join(root, String(d));
        fs.mkdirSync(dir, { recursive: true });
        for (let i = 0; i < 40; i++) fs.writeFileSync(path.join(dir, String(i)), Buffer.alloc(1024, 42));
      }
      const start = performance.now();
      const result = await safeCleanTempDir(root);
      const ms = performance.now() - start;
      assert.equal(result.deletedFiles, 1200);
      assert.deepEqual(fs.readdirSync(root), []);
      if (round) times.push(ms);
    } finally {
      fs.rmSync(parent, { recursive: true, force: true });
    }
  }
  times.sort((a, b) => a - b);
  console.log(process.versions.electron, times, "median", times[4], "ms");
}

benchmark().catch(error => { console.error(error); process.exitCode = 1; });
