const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { runStability, metrics, historyStore } = require("../src/electron/handlers/dnsStability.cjs");
const backup = require("../src/electron/handlers/dnsBackup.cjs");
const { getMemoryPressure, getMemoryCompressionRecommendation } = require("../src/electron/handlers/memoryPolicy.cjs");
const configure = require("../src/electron/handlers/panelRendering.cjs");
const providers = Array.from({length:10}, (_,i)=>({
  id:"p"+i, name:"Provider "+i, primary:"192.0.2."+(2*i+1), secondary:"192.0.2."+(2*i+2)
}));
const run = opts => runStability({providers, local:"192.0.2.100", signal:new AbortController().signal,
  delay:0, query:async()=>null, tcp:async()=>1, ...opts});
function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),"panel-test-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}

test("400 consultas DNS, TCP separado e falhas por endereço", async()=>{
  let count=0, slow=0, tcp=0, progress;
  const r = await run({
    current:[providers[0].primary],
    progress:p=>{progress=p;},
    query:async(ip,local)=>{
      assert.equal(local,"192.0.2.100");
      count++;
      if(ip===providers[0].secondary && ++slow<=2) return null;
      return ip===providers[1].secondary || ip===providers[1].primary ? 9 : 1;
    }, tcp:async()=>{tcp++;return null;}
  });
  assert.equal(count,400);
  assert.equal(progress.done,400);
  assert.equal(tcp,80);
  assert.equal(r.windows[0].successes,20);
  assert.equal(r.results.find(p=>p.id==="p0").eligible,false);
  assert.equal(r.recommended.median,1);
  assert.equal(r.recommended.tcp.successes,0);
  assert.equal(r.recommended.failures,0);
});

test("latência, cancelamento e ausência de DNS estável", async()=>{
  assert.equal(metrics(Array.from({length:20},(_,i)=>i+1)).p95,19);
  assert.equal(metrics([3,null,5]).median,4);
  assert.equal(metrics([3,null,5]).jitter,2);
  assert.equal((await run()).recommended,null);
  const controller=new AbortController();
  await assert.rejects(run({signal:controller.signal,progress:()=>controller.abort()}), {name:"AbortError"});
});

test("19/20 por IP e preferência por menos falhas, mesmo se for mais lento",async()=>{
  let k=0;
  const r=await run({providers:providers.slice(0,2),query:async ip=>{
    if(ip===providers[0].primary && !k++) return null;
    return ip===providers[1].primary ? 20 : 1;
  }});
  assert.equal(r.recommended.id,"p1");
  assert.equal(r.results[1].eligible,true);
});

test("dez medições por interface, sem misturar redes", t=>{
  const dir=temp(t), store=historyStore(dir,"a");
  for(let i=0;i<14;i++) store.append({measuredAt:i,results:[]});
  assert.deepEqual(store.read().map(r=>r.measuredAt),[13,12,11,10,9,8,7,6,5,4]);
  assert.deepEqual(historyStore(dir,"b").read(),[]);
});

test("restauração independente por família e validação antes da escrita",t=>{
  const file=path.join(temp(t),"prev.json");
  const data={guid:"defabc12-1def-4cab-8acd-112233445566",ifIndex:4,isDhcp:true,auto6:false,servers:[],serversIpv6:["2001:db8::2"]};
  backup.save(file,4,data);
  const script=backup.restore(4,JSON.parse(fs.readFileSync(file)));
  assert.match(script,/\$v4 -ResetServerAddresses/);
  assert.match(script,/\$v6 -ServerAddresses @\('2001:db8::2'\)/);
  assert.match(script,/Get-DnsClientNrptPolicy/);
  assert.throws(()=>backup.restore(5,data));
  assert.throws(()=>backup.save(file,4,{...data,serversIpv6:["x'"]}));
  assert.deepEqual(JSON.parse(fs.readFileSync(file)).serversIpv6,data.serversIpv6);
});

test("memória, pressão, histórico limitado e crescimento sustentado",async()=>{
  const { growingApps, recordSample, MiB }=await import("../src/features/memory/trends.mjs");
  const GiB=1024*MiB;
  for (const size of [4,8,16,32]) {
    assert.equal(getMemoryPressure(size*GiB,500*MiB),"high");
    assert.equal(getMemoryPressure(size*GiB,size*GiB/2),"normal");
    assert.equal(getMemoryCompressionRecommendation(size),size<=8?"enable":"keep");
  }
  const points=[1,2,3,4].map(i=>({at:i*30000,apps:[{name:"A",bytes:40*MiB*i}]}));
  assert.equal(growingApps(points).has("A"),true);
  assert.equal(growingApps(points.slice(1)).size,0);
  assert.equal(recordSample(points,{at:430000}).length,1);
});

test("menu com 19 ferramentas, busca, ocultação, favoritos e ordem",async()=>{
  const { normalizeMenu, visibleMenu, reorder }=await import("../src/config/menu.mjs");
  const prefs=normalizeMenu();
  assert.equal(prefs.order.length,19);
  const [main,apps]=visibleMenu(prefs);
  assert.deepEqual(main.items.map(i=>i.label),["Início","FPS Boost","Limpeza","Memória RAM","Rede e Ping"]);
  const changed=normalizeMenu({hidden:["/","/memoria","bad"], pinned:[apps.items[0].path]});
  assert.deepEqual(changed.hidden,["/memoria"]);
  assert.equal(visibleMenu(changed,"memoria")[0].items[0].path,"/memoria");
  assert.equal(visibleMenu(changed)[0].items[0].path,apps.items[0].path);
  assert.equal(visibleMenu(reorder(prefs,main.items,2,-1))[0].items[1].label,"Limpeza");
});

test("modo leve persiste e só altera a renderização no próximo início",t=>{
  const dir=temp(t), api={};
  let disabled=0;
  const start=()=>configure({getPath:()=>dir, disableHardwareAcceleration:()=>disabled++})((key,fn)=>api[key]=fn);
  start();
  assert.equal(api["panel:set-render-mode"](null,"false").ok,false);
  assert.equal(api["panel:set-render-mode"](null,false).active,true);
  start();
  assert.equal(disabled,1);
  assert.equal(api["panel:render-mode"]().active,false);
});

test("um perfil filtrado permanece protegido mesmo no DNS secundário", async()=>{
  const pair=[providers[0],{...providers[1],id:"opendns-family"}];
  const result=await run({providers:pair,current:[pair[0].primary,pair[1].secondary],
    query:async ip => ip===pair[1].primary ? 50 : 1});
  assert.equal(result.restricted,true);
  assert.equal(result.recommended.id,pair[1].id);
});
