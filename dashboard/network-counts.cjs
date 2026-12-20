// Reprodução sem tráfego real. Contabiliza chamadas ao execFile no monitor anterior.
const { Module, createRequire } = require("node:module");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs/promises");
const os = require("node:os");
const file = require.resolve("../src/electron/handlers/networkMonitor.cjs");
const original = createRequire(file);
const mod = new Module(file, module);
const counts = {};
let time = 100000;
const mocks = {
  "node:os": { networkInterfaces: () => ({Ethernet: [{address: "192.0.2.2"}]}) },
  "node:dns/promises": { Resolver: class { async resolve4() { return ["198.51.100.1"]; } } },
  "node:child_process": { execFile(bin, args, options, done) {
    const name = path.basename(bin);
    counts[name] = (counts[name] || 0) + 1;
    const stdout = {
      "route.exe": "0.0.0.0 0.0.0.0 192.0.2.1 192.0.2.2 10",
      "ping.exe": "time=12ms TTL=56",
      "netstat.exe": "Bytes 123 456",
    }[name];
    done(null, { stdout });
  } },
};
mod.require = key => mocks[key] || original(key);
mod.load(file);
async function run() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "network-counts-"));
  const clock = Date.now;
  try {
    Date.now = () => time;
    const monitor = mod.exports.createMonitor({dir: () => dir});
    for (let i = 0; i < 100; i++, time += 2200) {
      const result = await monitor.sample({gameId: "cs2", regionId: "sa-sp", sessionId: "test"});
      assert.equal(result.ok, true);
      assert.equal(result.summary.remote.last, 12);
    }
    console.log(counts);
  } finally {
    Date.now = clock;
    await fs.rm(dir, { recursive: true, force: true });
  }
}
run().catch(err => { console.error(err); process.exitCode = 1; });
