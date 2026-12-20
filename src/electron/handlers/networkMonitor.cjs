const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const net = require("node:net");
const { randomUUID } = require("node:crypto");
const { Resolver } = require("node:dns/promises");
const exec = require("node:util").promisify(require("node:child_process").execFile);
const { GAME_TARGETS } = require("./smartRouting.cjs");

const round = n => Math.round(n * 10) / 10;
const catalog = id => GAME_TARGETS.find(game => game.id === id);
const windowSize = 30;

function metrics(series) {
  const sorted = series.filter(Number.isFinite).sort((a,b)=>a-b);
  const n = sorted.length;
  let count=0, sum=0;
  for (let i=1;i<series.length;i++) {
    if (Number.isFinite(series[i]) && Number.isFinite(series[i-1])) {
      sum += Math.abs(series[i]-series[i-1]);
      count++;
    }
  }
  return {
    n, attempts:series.length, last:series.at(-1)??null,
    median:n ? round((sorted[Math.floor((n-1)/2)]+sorted[Math.floor(n/2)])/2) : null,
    p95:n ? sorted[Math.ceil(n*.95)-1] : null,
    jitter:count ? round(sum/count) : null,
    // Um destino que não responde a ICMP não comprova perda da conexão.
    loss:n ? round(100*(1-n/series.length)) : null
  };
}

function summarize(rows) {
  const remote=metrics(rows.map(x=>x.ping));
  const local=metrics(rows.filter(x=>x.gateway!==undefined).map(x=>x.gateway));
  const last=rows.at(-1);
  const localAlert=local.attempts>=6 && local.n>=3 && (local.loss>=15 || local.jitter>=10);
  const earlier=rows.slice(0,-3);
  const normal=metrics(earlier.map(x=>x.ping));
  const load=metrics(earlier.map(x=>x.mbps));
  // Sinal de correlação. Não gera tráfego de carga nem presume capacidade contratada.
  const congestion=normal.n>=6 && load.n>=5 && rows.slice(-3).every(x=>
    Number.isFinite(x.ping) && x.ping>=normal.median+20 && x.ping>=normal.median*1.5 &&
    Number.isFinite(x.mbps) && x.mbps>=Math.max(2,load.median*2)
  );
  return { remote, local, localAlert, congestion, medium:last.medium, mbps:last.mbps, at:last.at };
}

function rtt(text) {
  const reply=String(text).split(/\r?\n/).find(line=>/\bTTL\s*=\s*\d+/i.test(line));
  if (!reply) return null;
  const match=/([=<])\s*(\d+(?:[.,]\d+)?)\s*ms/i.exec(reply);
  if (!match) throw Error("Formato de ping desconhecido.");
  return match[1]==="<" ? 1 : Number(match[2].replace(",","."));
}
function readBytes(text) {
  // Primeira linha com duas colunas numéricas em netstat -e: bytes recebidos/enviados.
  const found=/^\s*\D+?\s+(\d+)\s+(\d+)\s*$/m.exec(text);
  return found ? [Number(found[1]),Number(found[2])] : null;
}
const asInt=ip=>ip.split(".").reduce((n,x)=>(n<<8)|Number(x),0);
function routeFor(text,ip,interfaces=os.networkInterfaces()) {
  const routes=[];
  for (const line of text.split(/\r?\n/)) {
    const cols=line.trim().split(/\s+/);
    if (cols.length<5 || !net.isIPv4(cols[0]) || !net.isIPv4(cols[1]) || !net.isIPv4(cols.at(-2)) || !/^\d+$/.test(cols.at(-1))) continue;
    const mask=asInt(cols[1]);
    if ((asInt(ip)&mask)!==asInt(cols[0])) continue;
    const address=cols.at(-2);
    const name=Object.keys(interfaces).find(k=>interfaces[k]?.some(row=>row.address===address));
    const medium=/wi[- ]?fi|wireless|wlan|sem fio|802\.11/i.test(name||"") ? "Wi-Fi" :
      /ethernet/i.test(name||"") ? "Ethernet" : "Rede";
    routes.push({gateway:net.isIPv4(cols[2]) && cols[2]!=="0.0.0.0"?cols[2]:null,medium,address,mask:mask>>>0,metric:Number(cols.at(-1))});
  }
  return routes.sort((a,b)=>b.mask-a.mask||a.metric-b.metric)[0] || {medium:"Rede"};
}

const system=path.join(process.env.SystemRoot || "C:\\Windows","System32");
async function run(name,args) {
  const {stdout}=await exec(path.join(system,name),args,{windowsHide:true,timeout:2200,maxBuffer:512*1024});
  return stdout;
}
async function ping(ip) {
  try {
    const stdout=await run("ping.exe",["-4","-n","1","-w","1100",ip]);
    return rtt(stdout);
  } catch (err) {
    if (err.code===1 && err.stdout) return null;
    throw err;
  }
}
async function probe(region,cache) {
  const now=Date.now();
  if (!cache.ip || cache.expires<now) {
    const resolver=new Resolver({timeout:1300,tries:1});
    const cancel=setTimeout(()=>resolver.cancel(),2000);
    let ip;
    try { [ip]=await resolver.resolve4(region.host); }
    finally { clearTimeout(cancel); }
    if (!net.isIPv4(ip)) throw Error("Destino sem IPv4.");
    cache.ip=ip;
    cache.expires=now+60000;
    cache.checked=0;
  }
  if (!cache.checked || now-cache.checked>10000) {
    cache.route=routeFor(await run("route.exe",["print","-4"]),cache.ip);
    cache.checked=now;
  }
  const {gateway,medium,address}=cache.route;
  const [remote,local,bytes]=await Promise.allSettled([
    ping(cache.ip),gateway ? ping(gateway) : undefined,
    run("netstat.exe",["-e"]).then(readBytes)
  ]);
  if (remote.status==="rejected") throw remote.reason;
  return {at:now,ping:remote.value,gateway:local.value,medium,bytes:bytes.value,identity:[cache.ip,address,gateway].join("|")};
}

function createMonitor({dir,measure=probe,clock=Date.now}) {
  let busy=false, current=null, last=-Infinity;
  const file=id=>path.join(dir(),id+".json");
  async function history(id) {
    if (!catalog(id)) return {ok:false,error:"Jogo inválido."};
    try {
      const data=JSON.parse(await fs.readFile(file(id),"utf8"));
      if (!Array.isArray(data)) throw Error();
      const rows=data.filter(x=>x && Number.isFinite(x.at) && typeof x.id==="string" &&
        catalog(id).regions.some(r=>r.id===x.regionId) &&
        [x.median,x.jitter,x.loss,x.p95].every(y=>y===null || Number.isFinite(y)) &&
        Number.isInteger(x.attempts) && Number.isInteger(x.n));
      return {ok:true,rows:rows.slice(0,10)};
    } catch (err) {
      if (err.code==="ENOENT") return {ok:true,rows:[]};
      return {ok:false,error:"Histórico local indisponível."};
    }
  }
  async function sample(input) {
    const {gameId,regionId,sessionId}=input||{};
    const region=catalog(gameId)?.regions.find(r=>r.id===regionId);
    if (!region || typeof sessionId!=="string" || !/^[\w-]{1,64}$/.test(sessionId)) return {ok:false,error:"Selecione um jogo e uma região."};
    if (busy || clock()-last<1200) return {ok:false,retry:true};
    busy=true;
    last=clock();
    try {
      const key=[gameId,regionId,sessionId].join("/");
      if (current?.key!==key || clock()-current.previous?.at>12000) {
        current={key,id:randomUUID(),rows:[],cache:{}};
      }
      const next=await measure(region,current.cache);
      const previous=current.previous;
      if (previous && previous.identity!==next.identity) {
        current.rows=[];
        current.id=randomUUID();
      }
      let mbps=null;
      if (current.rows.length && previous?.bytes && next.bytes && next.at>previous.at &&
          next.bytes.every((n,i)=>n>=previous.bytes[i])) {
        mbps=round((next.bytes[0]-previous.bytes[0]+next.bytes[1]-previous.bytes[1])*8/((next.at-previous.at)*1000));
      }
      current.previous=next;
      current.rows.push({at:next.at,ping:next.ping,gateway:next.gateway,medium:next.medium,mbps});
      current.rows=current.rows.slice(-windowSize);
      const summary=summarize(current.rows);
      const response={ok:true,summary,series:current.rows.map(x=>x.ping)};
      if (current.rows.length>=3) {
        try {
          const item={id:current.id,at:next.at,regionId,...summary.remote};
          const prev=await history(gameId);
          if (!prev.ok) throw Error();
          const rows=[item,...prev.rows.filter(x=>x.id!==item.id)].slice(0,10);
          const output=file(gameId);
          await fs.mkdir(path.dirname(output),{recursive:true});
          await fs.writeFile(output+".tmp",JSON.stringify(rows));
          await fs.rename(output+".tmp",output);
          response.history=rows;
        } catch {response.warning="Sem acesso ao histórico local. A leitura continua.";}
      }
      return response;
    } catch {
      return {ok:false,error:"Não foi possível consultar este destino. Verifique sua conexão ou escolha outra região."};
    } finally {busy=false;}
  }
  return {sample,history};
}

function registerNetworkMonitor(ipcMain) {
  const monitor=createMonitor({dir:()=>path.join(require("electron").app.getPath("userData"),"network-monitor")});
  ipcMain.handle("network:monitor-sample",(_e,p)=>monitor.sample(p));
  ipcMain.handle("network:monitor-history",(_e,p)=>monitor.history(p?.gameId));
  require("./networkLowestPing.cjs").registerLowestPing(ipcMain,{catalog,ping});
}
module.exports={ registerNetworkMonitor,createMonitor,routeFor,readBytes,rtt,metrics,summarize };
