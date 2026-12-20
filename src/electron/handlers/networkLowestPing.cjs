const { Resolver }=require("node:dns/promises");
const { performance }=require("node:perf_hooks");
const net=require("node:net");
const {setTimeout:wait}=require("node:timers/promises");

// Referências oficiais de teste ou geográficas, nunca portais, CDNs ou IPs enviados pelo renderer.
// https://www.epicgames.com/help/c-35761596/a22355516?lang=en-US
// https://docs.aws.amazon.com/general/latest/gr/ec2-service.html
const references=new Map([
  ["sa-sp",["São Paulo","sa-east-1","sao"]],
  ["na-east",["Virgínia","us-east-1","va"]],
  ["na-south",["Virgínia","us-east-1"]],
  ["na-west",["Oregon","us-west-2"]],
  ["eu-central",["Frankfurt","eu-central-1"]],
  ["eu-west",["Alemanha","eu-central-1","de"]],
]);

function targets(game) {
  const epic=game.id==="fortnite";
  const seen=new Set();
  const result=[];
  for (const region of game.regions) {
    const ref=references.get(region.id);
    if (!ref || (epic&&!ref[2])) continue;
    const [city,aws,endpoint]=ref;
    const host=epic?"ping-"+endpoint+".ds.on.epicgames.com":"ec2."+aws+".amazonaws.com";
    if (seen.has(host)) continue;
    seen.add(host);
    result.push({regionId:region.id,city,host,method:epic?"ICMP":"TCP 443"});
  }
  return result;
}

async function ipv4(host) {
  const resolver=new Resolver({tries:1,timeout:1400});
  const timer=setTimeout(()=>resolver.cancel(),2000);
  try {
    const ips=await resolver.resolve4(host);
    return ips.find(ip=>net.isIPv4(ip) && !/^(?:127\.|10\.|0\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(ip));
  } finally {clearTimeout(timer);}
}

function connect(ip) {
  return new Promise(resolve=>{
    const socket=new net.Socket();
    const start=performance.now();
    const timer=setTimeout(()=>finish(null),1200);
    function finish(elapsed) {
      clearTimeout(timer);
      socket.destroy();
      resolve(elapsed);
    }
    socket.once("error",()=>finish(null));
    socket.connect(443,ip,()=>finish(performance.now()-start));
  });
}

function classify(dest,readings) {
  const sorted=readings.filter(v=>Number.isFinite(v)&&v>=0).sort((a,b)=>a-b);
  const n=sorted.length;
  const median=n ? Math.round((sorted[Math.floor((n-1)/2)]+sorted[Math.floor(n/2)])*5)/10 : null;
  return {...dest,median,attempts:readings.length,successes:n,eligible:readings.length===6 && n>=5};
}

async function compareRegions(game,{ping,handshake=connect,resolve=ipv4,delay=200,closed=()=>false}) {
  const destinations=targets(game);
  if (destinations.length<2) return {ok:false,error:"Este jogo não tem duas referências regionais verificadas. Consulte os destinos individuais nos detalhes."};
  const addresses=await Promise.all(destinations.map(d=>resolve(d.host).catch(()=>null)));
  const probes=destinations.map(()=>[]);
  for (let round=0;round<6;round++) {
    if (closed()) return {ok:false,error:"Medição interrompida."};
    await Promise.all(destinations.map(async(d,i)=>{
      const ip=addresses[i];
      if (!ip) return;
      const test=d.method==="ICMP" ? ping : handshake;
      try {probes[i].push(await test(ip));} catch {probes[i].push(null);}
    }));
    if (delay && round!==5) await wait(delay);
  }
  const rows=destinations.map((d,i)=>classify(d,probes[i]));
  const valid=rows.filter(r=>r.eligible).sort((a,b)=>a.median-b.median || b.successes-a.successes);
  const distinct=new Set(addresses.filter(Boolean));
  const best=valid.length>=2 && distinct.size===addresses.filter(Boolean).length ? valid[0] : null;
  return {ok:true,gameId:game.id,rows,best,ignored:game.regions.length-rows.length,measuredAt:Date.now()};
}

function registerLowestPing(ipcMain,{catalog,ping,allowed=()=>{
  const {checkEntitlement}=require("./entitlements.cjs");
  return checkEntitlement("network.multi_path_benchmark",require("electron").app)?.allowed===true;
}}) {
  let busy=false;
  ipcMain.handle("network:lowest-ping",async(event,payload)=>{
    const game=catalog(payload?.gameId);
    if (!game) return {ok:false,error:"Selecione um jogo do catálogo."};
    if (busy) return {ok:false,error:"Já há uma comparação em andamento."};
    try {
      if (!allowed()) return {ok:false,vipRequired:true,error:"Comparação de regiões disponível para assinantes VIP."};
    } catch { return {ok:false,error:"Não foi possível confirmar o plano."}; }
    busy=true;
    try {return await compareRegions(game,{ping,closed:()=>event?.sender?.isDestroyed?.()});}
    catch {return {ok:false,error:"Falha ao consultar as regiões. Repita o teste."};}
    finally {busy=false;}
  });
}
module.exports={registerLowestPing,compareRegions,targets,classify};
