const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {
  metrics,summarize,createMonitor,readBytes,rtt,routeFor,registerNetworkMonitor
}=require("../src/electron/handlers/networkMonitor.cjs");

const query={gameId:"cs2",regionId:"sa-sp",sessionId:"qa"};
function fixture(t) {
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),"network750-"));
  t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));
  let time=0;
  let identity="ethernet";
  const monitor=createMonitor({
    dir:()=>folder,
    clock:()=>time,
    measure:async region=>({
      at:time,ping:20,gateway:1,medium:"Ethernet",
      bytes:[time*125,0],identity:identity+region.host
    })
  });
  return {monitor,folder,
    change:()=>{identity="wifi";},
    sample(input=query,ms=2000) {time+=ms;return monitor.sample(input);}
  };
}

test("mediana, jitter e perda não inventam disponibilidade em bloqueios ICMP",()=>{
  assert.deepEqual(metrics([10,15,null,40,30]),{n:4,attempts:5,last:30,median:22.5,p95:40,jitter:7.5,loss:20});
  const blocked=metrics([null,null]);
  assert.equal(blocked.loss,null);
  assert.equal(blocked.jitter,null);
  assert.equal(blocked.median,null);
  assert.equal(metrics([2,null,20]).jitter,null);
});
test("interpreta respostas ICMP e contadores de bytes sem usar o resumo do comando",()=>{
  assert.equal(rtt("Resposta de 192.0.2.5: bytes=32 tempo<1ms TTL=56"),1);
  assert.equal(rtt("Reply from 192.0.2.5: bytes=32 time=23ms TTL=122"),23);
  assert.equal(rtt("Tempo limite esgotado.\nMédia = 80ms"),null);
  assert.equal(rtt("Destino inacessível"),null);
  assert.deepEqual(readBytes("     Recebido       Enviado\r\nBytes       12345      2100\r\nPacotes  22 55"),[12345,2100]);
  assert.equal(readBytes("Sem dados"),null);
});
test("a rota usada considera prefixo mais específico, métrica e VPN sem roteador IPv4",()=>{
  const table="0.0.0.0 0.0.0.0 26.0.0.1 26.2.2.2 9000\n"+
    "0.0.0.0 0.0.0.0 192.168.1.1 192.168.1.5 30\n"+
    "203.0.113.0 255.255.255.0 No vínculo 26.2.2.2 100";
  const adapters={"Wi-Fi":[{address:"192.168.1.5"}],"VPN":[{address:"26.2.2.2"}]};
  const primary=routeFor(table,"198.51.100.20",adapters);
  assert.equal(primary.medium,"Wi-Fi");
  assert.equal(primary.gateway,"192.168.1.1");
  assert.equal(routeFor(table,"203.0.113.10",adapters).gateway,null);
});
test("congestionamento exige correlação, alerta de Wi-Fi exige resposta do roteador",()=>{
  const rows=Array.from({length:10},(_,i)=>({at:i,medium:"Wi-Fi",ping:i<7?15:75,gateway:i%2===0?1:22,mbps:i<7?1:7}));
  assert.equal(summarize(rows).congestion,true);
  assert.equal(summarize(rows).localAlert,true);
  const unknown=summarize(rows.map(x=>({...x,gateway:null,mbps:null})));
  assert.equal(unknown.localAlert,false);
  assert.equal(unknown.congestion,false);
});
test("somente jogos e regiões cadastrados e uma consulta de cada vez",async()=>{
  const api={};
  registerNetworkMonitor({handle:(name,fn)=>api[name]=fn});
  assert.deepEqual(Object.keys(api),["network:monitor-sample","network:monitor-history","network:lowest-ping"]);
  assert.equal((await api["network:monitor-history"](null,{gameId:"../abc"})).ok,false);
  assert.equal((await api["network:monitor-sample"](null,{...query,regionId:"meu-servidor"})).ok,false);
  let releases;
  const monitor=createMonitor({measure:()=>new Promise(resolve=>{releases=resolve;})});
  const first=monitor.sample(query);
  assert.equal((await monitor.sample(query)).retry,true);
  releases({ping:8,at:1});
  assert.equal((await first).ok,true);
  assert.equal((await monitor.sample(query)).retry,true);
});
test("histórico por jogo, até dez sessões e 30 medições, sem destino nem endereço local",async t=>{
  const {sample,monitor,folder}=fixture(t);
  let result;
  for(let i=0;i<11;i++) for(let j=0;j<3;j++) result=await sample({...query,sessionId:"session_"+i});
  assert.equal(result.history.length,10);
  assert.equal(result.summary.mbps,1);
  assert.equal((await monitor.history("valorant")).rows.length,0);
  assert.equal((await monitor.history("cs2")).rows.length,10);
  assert.equal(fs.readFileSync(path.join(folder,"cs2.json"),"utf8").includes("steamstatic"),false);
  for(let i=0;i<35;i++) result=await sample();
  assert.equal(result.series.length,30);
  assert.equal(result.history[0].attempts,30);
});
test("troca de interface ou pausa longa reinicia a janela de amostras",async t=>{
  const {sample,change}=fixture(t);
  await sample();
  assert.equal((await sample()).series.length,2);
  change();
  const switched=await sample();
  assert.equal(switched.series.length,1);
  assert.equal(switched.summary.mbps,null);
  await sample();
  assert.equal((await sample(query,16000)).series.length,1);
});
