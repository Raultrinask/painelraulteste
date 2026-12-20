const test=require("node:test");
const assert=require("node:assert/strict");
const {GAME_TARGETS}=require("../src/electron/handlers/smartRouting.cjs");
const {runStability}=require("../src/electron/handlers/dnsStability.cjs");
const {targets,compareRegions,registerLowestPing}=require("../src/electron/handlers/networkLowestPing.cjs");
const game=id=>GAME_TARGETS.find(g=>g.id===id);
const providers=[
  {id:"fast",primary:"192.0.2.1",secondary:"192.0.2.2"},
  {id:"steady",primary:"192.0.2.3",secondary:"192.0.2.4"}
];
function dns({criterion,loss=1,restricted=false}) {
  let remaining=loss;
  return runStability({
    providers:restricted ? [providers[0],{...providers[1],id:"opendns-family"}] : providers,
    local:"192.0.2.20",criterion,current:restricted?[providers[1].primary]:[],delay:0,
    signal:new AbortController().signal,tcp:async()=>3,
    query:async ip=>ip===providers[0].secondary && remaining-- > 0?null:
      ip===providers[0].primary || ip===providers[0].secondary?5:18
  });
}
test("DNS simples seleciona pela mediana de pares elegíveis e preserva a ordem avançada",async()=>{
  const quick=await dns({criterion:"median"}), advanced=await dns({});
  assert.equal(quick.recommended.id,"fast");
  assert.equal(quick.recommended.endpoints[1].successes,19);
  assert.equal(advanced.recommended.id,"steady");
  assert.deepEqual(quick.results.map(p=>p.id),advanced.results.map(p=>p.id));
  assert.equal((await dns({criterion:"median",loss:2})).recommended.id,"steady");
});
test("DNS simples preserva filtro familiar e rejeita dois endereços instáveis",async()=>{
  const quick=await dns({criterion:"median",restricted:true});
  assert.equal(quick.restricted,true);
  assert.equal(quick.recommended.id,"opendns-family");
  const bad=await runStability({providers,delay:0,signal:new AbortController().signal,criterion:"median",query:async()=>null,tcp:async()=>1});
  assert.equal(bad.recommended,null);
});
test("regiões usam apenas referências verificadas, nunca portal genérico, host livre ou CDN",()=>{
  assert.deepEqual(targets(game("fortnite")).map(x=>x.host),["ping-sao.ds.on.epicgames.com","ping-va.ds.on.epicgames.com","ping-de.ds.on.epicgames.com"]);
  for (const g of GAME_TARGETS) {
    const points=targets(g);
    assert.ok(new Set(points.map(d=>d.method)).size<=1);
    for(const point of points) {
      assert.match(point.host,/^(?:ec2\.[a-z-]+-\d\.amazonaws\.com|ping-(sao|de|va)\.ds\.on\.epicgames\.com)$/);
      assert.ok(g.regions.some(r=>r.id===point.regionId));
    }
  }
  assert.equal(targets(game("roblox")).length,0);
});
test("compara seis pings por região, rejeita 4/6 e ordena mediana sem misturar técnicas",async()=>{
  const counters=new Map();
  const result=await compareRegions(game("fortnite"),{delay:0,resolve:async host=>host,ping:async host=>{
    const i=counters.get(host)||0;
    counters.set(host,i+1);
    if (host.includes("sao.")) return i<4 ? 1 : null;
    if (host.includes("-va.")) return [10,10,11,11,800,null][i];
    return 50;
  }});
  assert.deepEqual([...counters.values()],[6,6,6]);
  assert.equal(result.best.city,"Virgínia");
  assert.equal(result.best.median,11);
  assert.equal(result.rows[0].eligible,false);
});
test("sem duas referências distintas e elegíveis não há vencedor",async()=>{
  const options={delay:0,resolve:async host=>host,handshake:async host=>host.includes("sa-east")?8:null};
  assert.equal((await compareRegions(game("cs2"),options)).best,null);
  assert.equal((await compareRegions(game("cs2"),{...options,resolve:async()=>"192.0.2.15",handshake:async()=>10})).best,null);
  assert.equal((await compareRegions(game("roblox"),options)).ok,false);
  assert.equal((await compareRegions(game("cs2"),{...options,resolve:async()=>null})).best,null);
});
test("protege comparação de regiões por catálogo e VIP",async()=>{
  const api={};
  registerLowestPing({handle:(k,f)=>api[k]=f},{catalog:game,allowed:()=>false});
  const invoke=api["network:lowest-ping"];
  assert.equal((await invoke(null,{gameId:"arbitrario"})).ok,false);
  assert.equal((await invoke(null,{gameId:"cs2"})).vipRequired,true);
});
