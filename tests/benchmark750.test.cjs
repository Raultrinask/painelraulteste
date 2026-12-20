const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const os=require("node:os");
const {metrics,createFrames,createStore}=require("../src/electron/handlers/benchmarkMetrics.cjs");
const {registerBenchmarkHandlers}=require("../src/electron/handlers/benchmark.cjs");

function store(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"raul-bench-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return createStore(dir,new Set(["a.exe","b.exe"]));
}
test("FPS médio usa tempo acumulado, preserva travamentos e calcula lows sobre os quadros mais lentos",()=>{
  const values=metrics([...Array(990).fill(10),...Array(9).fill(50),1200]);
  assert.equal(values.avgFps,86.58);
  assert.equal(values.p1Low,6.06);
  assert.equal(values.p01Low,0.83);
  assert.equal(values.frameMs,11.55);
  assert.equal(metrics(Array(100).fill(10)).p01Low,null);
});
test("CSV aceita BOM, seleciona a cadeia principal e recusa amostra incompleta ou coluna ausente",()=>{
  const frames=createFrames("a.exe");
  frames.push("\uFEFFApplication,ProcessID,SwapChainAddress,MsBetweenPresents");
  for (let i=0;i<6000;i++) {
    frames.push("A.exe,123,0x1,10");
    frames.push("b.exe,222,0x1,30");
    if (i%10===0) frames.push("a.exe,123,0x2,40");
  }
  assert.equal(frames.finish(60).samples,6000);
  assert.equal(frames.live().liveFps,100);
  assert.throws(()=>frames.finish(90),/incompleta/);
  const bad=createFrames("a.exe");
  bad.push("Application,ProcessID,OtherColumn");
  assert.throws(()=>bad.finish(60),/compatíveis/);
});
test("pares são isolados por executável, base e duração; VIP arquiva somente as capturas autorizadas",async t=>{
  const db=store(t);
  const payload={exe:"a.exe",slot:"antes",duration:60};
  const before=db.add(payload,{avgFps:300,p1Low:160},false);
  assert.equal(db.read().history.length,0);
  const next={...payload,slot:"depois"};
  assert.throws(()=>db.add({...next,exe:"b.exe"},{},true));
  assert.throws(()=>db.add({...next,duration:10},{},true));
  const after=db.add(next,{avgFps:200,p1Low:145},true);
  const {compare}=await import("../src/features/benchmark/compare.mjs");
  assert.equal(compare(before,after).regression,true);
  assert.equal(compare(before,{...after,avgFps:301,p1Low:140}).regression,true);
  assert.equal(compare(before,{...after,avgFps:299,p1Low:161}).regression,false);
  assert.equal(compare(before,{...after,exe:"b.exe"}),null);
  const fresh=db.add(payload,{avgFps:190},true);
  assert.equal(compare(fresh,after),null);
  assert.equal(db.read().pairs["a.exe"].after,null);
  db.clear("a.exe");
  assert.equal(db.read().pairs["a.exe"],undefined);
  assert.equal(db.read().history.length,2);
});
test("o IPC rejeita comandos, nomes fora do catálogo e duração inválida antes de executar",async()=>{
  const api={};
  registerBenchmarkHandlers({handle:(k,f)=>api[k]=f});
  for (const payload of [null,{exe:"anything.exe"},{exe:"cs2.exe",duration:-1},{exe:"cs2.exe",slot:"force"}]) {
    const r=await api["benchmark:start-presentmon"]({},payload);
    assert.equal(r.success,false);
  }
});
