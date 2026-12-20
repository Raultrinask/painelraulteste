const test=require("node:test");
const assert=require("node:assert/strict");
const path=require("node:path");
const os=require("node:os");
const fs=require("node:fs");
const {createSaver}=require("../src/electron/handlers/memorySaver.cjs");
const {createBoost}=require("../src/electron/handlers/gameBoost.cjs");
const {analyze}=require("../src/electron/handlers/diagnostic.cjs");
const cfg={enabled:true,games:["cs2","roblox","minecraft"],apps:["chrome","discord"]};
function setup(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"boost-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const running=new Map([["discord",17],["chrome",30]]);
  const list=async()=>[...running].map(([key,pid])=>({key,name:key,pids:[pid],bytes:10,count:1}));
  const calls=[];
  let fail=false;
  const call=async(mode,rows)=>{
    if (mode==="inspect") return rows.map(r=>({...r,original:5,started:"133456789012345678"}));
    calls.push([mode,rows.map(r=>r.key)]);
    return rows.map(r=>({...r,state:fail?"skipped":"changed"}));
  };
  const saver=createSaver({list,call,file:path.join(dir,"priorities.json")});
  const start=()=>createBoost({file:path.join(dir,"profile.json"),list,get:()=>saver,
    apps:new Map([["chrome","Chrome"],["discord","Discord"]])});
  return {start,saver,calls,running,b: start(),fail:v=>{fail=v;}};
}

test("Game Boost só atua nos jogos e apps escolhidos, até fechar o último jogo",async t=>{
  const {b,calls,running}=setup(t);
  running.set("cs2",35);
  await b.tick();
  assert.equal(calls.length,0);
  running.delete("cs2");running.set("javaw",40);running.set("r5apex",42);
  await b.save(cfg);
  assert.equal(calls.length,0);
  running.set("cs2",44);
  await b.tick();await b.tick();
  running.set("robloxplayerbeta",50);
  running.delete("cs2");
  await b.tick();
  assert.deepEqual(calls,[["apply",["discord","chrome"]]]);
  running.delete("robloxplayerbeta");
  const result=await b.tick();
  assert.equal(result.last.changed,2);
  assert.deepEqual(calls[1],["undo",["discord","chrome"]]);
});
test("mantém ajustes manuais separados e restaura ao encerrar o painel",async t=>{
  const {b,calls,saver,running}=setup(t);
  await saver.change("apply",["discord"]);
  running.set("cs2",44);
  await b.save(cfg);
  await b.stop();
  assert.deepEqual(calls,[["apply",["discord"]],["apply",["chrome"]],["undo",["chrome"]]]);
  assert.equal((await saver.snapshot()).managed,1);
});
test("retoma após interrupção, desfaz apps abertos durante a partida e tenta novamente",async t=>{
  const {start,b,calls,running,fail,saver}=setup(t);
  running.delete("chrome");
  running.set("cs2",44);
  await b.save(cfg);
  running.set("chrome",99);
  await b.tick();
  assert.deepEqual(calls[1],["apply",["chrome"]]);
  running.delete("cs2");
  const recovered=start();
  fail(true);
  assert.ok((await recovered.tick()).error);
  assert.equal(saver.automated().length,2);
  fail(false);
  assert.equal((await recovered.tick()).error,"");
  assert.equal(saver.automated().length,0);
});
test("rejeita alvos fora do catálogo e desativa imediatamente",async t=>{
  const {b,running,saver}=setup(t);
  for(const invalid of [{apps:["svchost"]},{games:["javaw"]},{games:[]},{apps:[]},{enabled:1}])
    await assert.rejects(b.save({...cfg,...invalid}));
  running.set("cs2",55);
  await b.save(cfg);
  await b.save({...cfg,enabled:false});
  assert.equal(saver.automated().length,0);
});
test("diagnóstico distingue pico, carga contínua e contador indisponível",()=>{
  const rows=[99,15,10,15].map(cpu=>({cpu,gpu:null,available:200*1048576}));
  const result=analyze({rows,counters:{samples:rows.map(()=>({gpu:99,disk:null}))},
    volume:{blocks:100,bavail:7,bsize:4096},total:4*1024**3,groups:[]});
  assert.equal(result.cpu.high,false);
  assert.equal(result.ram.high,true);
  assert.equal(result.gpu.high,true);
  assert.equal(result.disk.avg,null);
  assert.equal(result.storage.percent,7);
});
test("perfis de RAM e crescimento por app reiniciam após lacunas",async()=>{
  const {MiB,ramProfile,changeInMiB,growingApps}=await import("../src/features/memory/trends.mjs");
  const history=[1,2,3,4].map(i=>({at:i*60000,apps:[{name:"app",bytes:i*25*MiB}]}));
  const latest=history.at(-1).apps[0];
  assert.equal(changeInMiB(history,latest),75);
  for (const gb of [4,8,16,32]){
    const profile=ramProfile(gb*1024*MiB);
    assert.equal(growingApps(history,profile.threshold).has("app"),gb<=8);
  }
  history[2].apps=[];
  assert.equal(changeInMiB(history,latest),null);
});
