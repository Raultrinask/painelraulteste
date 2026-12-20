const { Resolver } = require("node:dns").promises;
const net = require("node:net");
const { setTimeout: pause } = require("node:timers/promises");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const DOMAINS = ["microsoft.com","cloudflare.com","google.com","wikipedia.org","mozilla.org","github.com","apple.com","amazon.com","ubuntu.com","bing.com"];
const ROUNDS = 20;
const round = n => Math.round(n*10)/10;
function metrics(values) {
  const times = values.filter(Number.isFinite);
  const sorted = [...times].sort((a,b) => a-b);
  const n = times.length;
  return {
    attempts: values.length, successes: n, failures: values.length - n,
    median: n ? round((sorted[Math.floor((n-1)/2)]+sorted[Math.floor(n/2)])/2) : null,
    p95: n ? round(sorted[Math.ceil(n*.95)-1]) : null,
    jitter: n>1 ? round(times.slice(1).reduce((v,x,i)=>v+Math.abs(x-times[i]),0)/(n-1)) : null,
  };
}
function summarize(sample) {
  return { ...metrics(sample.dns), tcp:metrics(sample.tcp), series:sample.dns.map(t=>t===null ? null : round(t)) };
}

function score(provider, samples) {
  const a = samples.get(provider.primary), b = samples.get(provider.secondary);
  const endpoints = [summarize(a),summarize(b)];
  const stats = metrics([...a.dns,...b.dns]);
  const variations = endpoints.map(x=>x.jitter).filter(Number.isFinite);
  const jitter = variations.length ? round(variations.reduce((s,x)=>s+x,0)/variations.length) : null;
  const eligible = endpoints.every(e => e.attempts===ROUNDS && e.successes>=19);
  const tcp = metrics([...a.tcp,...b.tcp]);
  return { ...provider, ...stats, jitter, endpoints, eligible, tcp,
    total:stats.median, dnsTime:stats.median, routePing:tcp.median,
    status:!stats.successes ? "offline" : eligible ? "online" : "unstable" };
}

function compare(a,b) {
  for (const field of ["failures","p95","median","jitter"]) {
    const x = a[field] ?? Infinity, y = b[field] ?? Infinity;
    if (x!==y) return x-y;
  }
  return a.id.localeCompare(b.id);
}

async function resolveTime(ip, local, domain, signal) {
  const resolver = new Resolver({timeout:1500,tries:1});
  resolver.setServers([ip]);
  resolver.setLocalAddress(local);
  const cancel = () => resolver.cancel();
  signal.addEventListener("abort",cancel,{once:true});
  const start = performance.now();
  try {
    const addresses = await resolver.resolve4(domain);
    return addresses.some(addr => net.isIPv4(addr) && addr !== "0.0.0.0" && !addr.startsWith("127.")) ? performance.now()-start : null;
  } catch { return null; }
  finally { signal.removeEventListener("abort",cancel); }
}

function tcpTime(ip, local, signal) {
  return new Promise(resolve => {
    const sock = new net.Socket();
    const start = performance.now();
    const fail = () => finish(null);
    function finish(ms) {
      signal.removeEventListener("abort",fail);
      sock.destroy();
      resolve(ms);
    }
    signal.addEventListener("abort", fail, {once:true});
    sock.once("error",fail);
    sock.setTimeout(1200,fail);
    sock.connect({host:ip,localAddress:local,port:53,family:4},()=>finish(performance.now()-start));
  });
}

async function runStability({ providers, local, current = [], criterion = "stability", signal, progress = () => {}, query = resolveTime, tcp = tcpTime, delay = 450 }) {
  const ips = [...new Set([...providers.flatMap(p=>[p.primary,p.secondary]),...current.slice(0,2)].filter(net.isIPv4))];
  const samples = new Map(ips.map(ip=>[ip,{dns:[],tcp:[]}]));
  const total = ROUNDS*ips.length;
  let done=0;
  // Todos os servidores recebem o mesmo domínio em cada rodada, com saída alternada.
  for (let i=0; i<ROUNDS; i++) {
    signal.throwIfAborted();
    const start=performance.now();
    let cursor=0;
    async function worker() {
      while (cursor<ips.length) {
        signal.throwIfAborted();
        const ip = ips[(cursor++ + i) % ips.length];
        const sample = samples.get(ip);
        const withTcp = i%5===0;
        const [dnsMs,tcpMs] = await Promise.all([
          query(ip,local,DOMAINS[i%DOMAINS.length],signal),
          withTcp ? tcp(ip,local,signal) : null,
        ]);
        signal.throwIfAborted();
        sample.dns.push(dnsMs);
        if (withTcp) sample.tcp.push(tcpMs);
        done++;
        if (done%5===0 || done===total) progress({done,total,round:i+1,rounds:ROUNDS});
      }
    }
    await Promise.all(Array.from({ length:Math.min(6,ips.length) }, worker));
    const wait = delay - (performance.now()-start);
    if (i<ROUNDS-1 && wait>0) await pause(wait,null,{signal});
  }
  const results = providers.map(p=>score(p,samples)).sort(compare);
  const windows = current.filter(ip=>samples.has(ip)).slice(0,2).map(ip=>summarize(samples.get(ip)));
  // Não sugerir troca automática de perfil em redes com filtragem configurada.
  const filtered = new Set(["opendns-family","opendns","cloudflare-sec","quad9","adguard","nextdns"]);
  const currentProfile = providers.find(p=>filtered.has(p.id) && (current.includes(p.primary) || current.includes(p.secondary)));
  const restricted = Boolean(currentProfile);
  const candidates=results.filter(p=>p.eligible && (!restricted || p.id===currentProfile.id));
  const byMedian=criterion==="median";
  if (byMedian) candidates.sort((a,b)=>a.median-b.median || compare(a,b));
  return {results, recommended:candidates[0]||null, criterion:byMedian?"median":"stability",
    windows, restricted, measuredAt:Date.now()};
}

function historyStore(dir, guid) {
  const key = createHash("sha256").update(String(guid)).digest("hex").slice(0,20);
  const filename=path.join(dir,"dns-history-"+key+".json");
  function read() {
    if (!fs.existsSync(filename)) return [];
    try {
      const data=JSON.parse(fs.readFileSync(filename,"utf8"));
      return Array.isArray(data) ? data.filter(row=>Number.isFinite(row?.measuredAt) && Array.isArray(row.results)).slice(0,10) : [];
    } catch { return []; }
  }
  return { read, append(entry) {
    const history=[entry,...read()].slice(0,10);
    fs.writeFileSync(filename+".tmp",JSON.stringify(history),"utf8");
    fs.renameSync(filename+".tmp",filename);
    return history;
  } };
}
module.exports={runStability,historyStore,compare,metrics};
