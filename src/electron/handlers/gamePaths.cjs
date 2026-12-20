const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const dns = require("node:dns").promises;
const { randomInt, randomUUID } = require("node:crypto");
const { promisify } = require("node:util");
const exec = promisify(require("node:child_process").execFile);
const { getPowerShellPath } = require("./_powershell.cjs");
const { getScriptPath } = require("./_runner.cjs");

function publicV4(ip) {
  if (!net.isIPv4(ip)) return false;
  const [a,b,c] = ip.split(".").map(Number);
  return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 168 || (b === 0 && [0,2].includes(c)))) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113));
}

function scorePath({ name, samples }) {
  const count = samples.length;
  const avg = count ? samples.reduce((a,b) => a+b,0) / count : null;
  const jitter = count >= 2 ? samples.slice(1).reduce((s,x,i) => s + Math.abs(x-samples[i]),0)/(count-1) : null;
  return { name, count, avg, jitter, score: count >= 3 ? avg + jitter + 50 * (4-count) : null };
}

async function execute(action, record) {
  const args = ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File",
    getScriptPath("game-path.ps1"), "-Action", action, "-Address", record.ip, "-Port", String(record.port)];
  if (action !== "probe") args.push("-Index", String(record.index), "-Gateway", record.gateway, "-Metric", String(record.metric));
  const { stdout } = await exec(getPowerShellPath(), args, { windowsHide: true, timeout: 45000, encoding: "utf8" });
  const response = JSON.parse(stdout.trim());
  if (response.error) throw new Error(response.error);
  return response;
}

function registerGamePaths(ipc, app, sanitize, run = execute) {
  let recent;
  let busy = false;
  const file = () => path.join(app.getPath("userData"), "game-path.json");
  function handle(key, action) {
    ipc.handle("routing:" + key, async (_, payload = {}) => {
      if (busy) return { ok: false, error: "Aguarde a operação de rede atual." };
      busy = true;
      try { return { ok: true, ...await action(payload) }; }
      catch (err) { return { ok: false, error: err.message }; }
      finally { busy = false; }
    });
  }
  function readRecord() {
    if (!fs.existsSync(file())) return null;
    const r = JSON.parse(fs.readFileSync(file(), "utf8"));
    if (!publicV4(r.ip) || !net.isIPv4(r.gateway) || !Number.isInteger(r.index) || r.index <= 0 ||
        !Number.isInteger(r.metric) || r.metric < 1000 || r.metric >= 4000 ||
        !Number.isInteger(r.port) || r.port < 1 || r.port > 65535) throw new Error("Registro de rota inválido.");
    return r;
  }
  async function status() {
    const record = readRecord();
    if (!record) return { active: null };
    if (!(await run("status", record)).active) {
      fs.unlinkSync(file());
      return { active: null };
    }
    return { active: { ip: record.ip, name: record.name, expires: record.expires } };
  }
  handle("path-status", status);
  handle("paths", async ({ host, port }) => {
    recent = null;
    const target = sanitize(host);
    if (!target || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Confira o destino e a porta TCP.");
    const { address: ip } = await dns.lookup(target, { family: 4 });
    if (!publicV4(ip)) throw new Error("Selecione um servidor de jogo com IPv4 público.");
    const { paths } = await run("probe", { ip, port });
    const options = new Map();
    const rows = paths.map(p => {
      const row = scorePath(p);
      const key = randomUUID();
      if (row.score !== null) options.set(key, { name: p.name, ip, index: p.index, gateway: p.gateway, port });
      return { ...row, key };
    }).sort((a,b) => (a.score ?? Infinity) - (b.score ?? Infinity));
    recent = { at: Date.now(), options };
    return { rows, ip, port };
  });
  handle("pin-path", async ({ key }) => {
    const option = recent?.options.get(key);
    if (!option || Date.now() - recent.at > 120000) throw new Error("Faça uma nova comparação antes de aplicar.");
    if ((await status()).active) throw new Error("Restaure a rota anterior primeiro.");
    const record = { ...option, metric: randomInt(1000,4000), expires: Date.now()+1800000 };
    fs.writeFileSync(file(), JSON.stringify(record), { flag: "wx" });
    // Em caso de interrupção o registro permite reencontrar a rota. O Windows também expira a regra.
    const applied = await run("pin", record);
    if (!applied.active) throw new Error("O Windows não confirmou a rota.");
    recent = null;
    return { active: { ip: record.ip, name: record.name, expires: record.expires } };
  });
  handle("restore-path", async () => {
    const record = readRecord();
    if (record) {
      await run("restore", record);
      fs.unlinkSync(file());
    }
    return { active: null };
  });
}
module.exports = { registerGamePaths, publicV4, scorePath };
