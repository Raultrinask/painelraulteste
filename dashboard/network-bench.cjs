// Execute com node dashboard/network-bench.cjs.
const { spawnSync } = require("node:child_process");
if (!process.versions.electron) {
  const result = spawnSync(require("electron"), [__filename, ...process.argv.slice(2)], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, stdio: "inherit",
  });
  if (result.error) throw result.error;
  process.exit(result.status ?? 1);
}
const { summarize } = require("../src/electron/handlers/networkMonitor.cjs");
const rows = Array.from({length:30}, (_,i) => ({
  ping: i%7 === 0 ? null : 15+i%5, gateway: 1+i%3,
  mbps: 2, at: 0, medium: "Ethernet",
}));
const times = [];
let checksum = 0;
for (let batch=0; batch<65; batch++) {
  const start=performance.now();
  for (let i=0; i<1000; i++) {
    rows[29].ping=i%101;
    const s=summarize(rows);
    for (const m of [s.local,s.remote]) {
      for (const value of [m.median,m.p95,m.jitter,m.loss,m.last]) checksum+=Math.round(value*10);
    }
  }
  if (batch>=5) times.push(performance.now()-start);
}
times.sort((a,b)=>a-b);
console.log(`Electron ${process.versions.electron} n=60 p50=${times[29].toFixed(4)} us p95=${times[56].toFixed(4)} us checksum=${checksum}`);
