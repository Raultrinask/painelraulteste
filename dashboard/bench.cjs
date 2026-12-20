// Execute o handler real no runtime Node distribuído com o Electron.
const { spawnSync } = require("node:child_process");
if (!process.versions.electron) {
  const result = spawnSync(require("electron"), [__filename], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, stdio: "inherit",
  });
  if (result.error) throw result.error;
  process.exit(result.status ?? 1);
}
const { Module, createRequire } = require("node:module");
const { setTimeout: wait } = require("node:timers/promises");
const file = require.resolve("../src/electron/handlers/system.cjs");
const local = createRequire(file);
const mod = new Module(file, module);
const handlers = {};
// Exclui o diretório do perfil e o teste de privilégios da medição.
mod.require = key => {
  if (key === "electron") return { app: { getPath: () => "" } };
  if (key === "./_runner.cjs") return { checkIsAdmin: async () => false };
  return local(key);
};
mod.load(file);
mod.exports.registerSystemHandlers({ handle: (name, fn) => handlers[name] = fn });
async function run() {
  const times = [];
  for (let i = 0; i < 65; i++) {
    await wait(300);
    const start = performance.now();
    const result = await handlers["system:info"]();
    const elapsed = performance.now() - start;
    if (i >= 5) {
      if (!Number.isFinite(result.cpuLoad) || !result.totalMem) throw Error("Amostra inválida");
      times.push(elapsed);
    }
  }
  times.sort((a,b) => a-b);
  console.log(`Electron ${process.versions.electron} n=60 p50=${times[29].toFixed(4)} ms p95=${times[56].toFixed(4)} ms`);
}
run().catch(err => { console.error(err); process.exitCode = 1; });
