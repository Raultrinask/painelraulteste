// Execute com node dashboard/diagnostic-bench.cjs.
const { spawnSync } = require("node:child_process");
if (!process.versions.electron) {
  const result = spawnSync(require("electron"), [__filename, ...process.argv.slice(2)], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, stdio: "inherit",
  });
  if (result.error) throw result.error;
  process.exit(result.status ?? 1);
}
const { analyze, diagnose } = require("../src/electron/handlers/diagnostic.cjs");
if (process.argv.includes("--live")) {
  if (process.platform !== "win32") throw Error("O diagnóstico completo do Electron requer o Windows.");
  const start = performance.now();
  diagnose().then(r => {
    console.log(`Electron ${(performance.now()-start).toFixed(2)} ms; CPU=${r.cpu.count} RAM=${r.ram.count} GPU=${r.gpu.count} disco=${r.disk.count} grupos=${r.apps.length} paginação=${r.pageMiB != null}`);
  }).catch(err => { console.error(err); process.exitCode = 1; });
  return;
}
const gib = 2 ** 30;
const rows = Array.from({ length: 4 }, () => ({cpu: 92, gpu: 96, available: gib}));
rows[3] = {cpu: 50, gpu: null, available: 4 * gib};
const input = {
  rows, total: 16 * gib, groups: [],
  volume: { blocks: 500, bavail: 40, bsize: gib },
  counters: { pageMiB: 250, samples: [10, 10, 10, 98].map(disk => ({disk, gpu: null})) },
};
const times = [];
let checksum = 0;
for (let batch = 0; batch < 65; ++batch) {
  const start = performance.now();
  for (let i = 0; i < 10000; ++i) {
    rows[0].cpu = i % 101;
    const r = analyze(input);
    checksum += r.cpu.avg + r.ram.avg + r.gpu.avg + r.disk.avg + r.storage.percent + Number(r.ram.high);
  }
  if (batch >= 5) times.push((performance.now() - start) / 10);
}
times.sort((a,b) => a-b);
console.log(`Electron ${process.versions.electron} n=60 p50=${times[29].toFixed(4)} us p95=${times[56].toFixed(4)} us checksum=${checksum}`);
