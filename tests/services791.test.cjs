const {test}=require("node:test");
const assert=require("node:assert/strict");
const load=()=>import("../src/features/services/services.mjs");
const {SERVICES}=require("../src/electron/handlers/services.cjs");
const svc=(startupType,recommendation="manual",more={})=>({id:"X",name:"X",startupType,recommendation,isInstalled:true,...more});

test("serviço já desativado não vira pendente nem volta para Manual",async()=>{
  const {needsChange}=await load();
  assert.equal(needsChange(svc("disabled","manual")),false);
  assert.equal(needsChange(svc("disabled","disabled")),false);
  assert.equal(needsChange(svc("manual","manual")),false);
  assert.equal(needsChange(svc("automatic","manual")),true);
  assert.equal(needsChange(svc("manual","disabled")),true);
});
test("serviço ausente ou sem leitura nunca entra no lote",async()=>{
  const {needsChange}=await load();
  assert.equal(needsChange(svc("unknown")),false);
  assert.equal(needsChange(svc("not_installed","disabled",{isInstalled:false})),false);
});
test("cada serviço aparece em um grupo só",async()=>{
  const {groupServices}=await load();
  const list=[svc("automatic"),svc("disabled"),svc("manual"),svc("unknown"),svc("not_installed","disabled",{isInstalled:false})];
  const g=groupServices(list);
  assert.deepEqual([g.pending.length,g.done.length,g.missing.length],[1,3,1]);
});
test("a busca acha pelo código do serviço e ignora acentos",async()=>{
  const {groupServices}=await load();
  const list=SERVICES.map(s=>({...s,startupType:"automatic",isInstalled:true}));
  assert.deepEqual(groupServices(list,"sysmain").pending.map(s=>s.id),["SysMain"]);
  assert.deepEqual(groupServices(list,"localizacao").pending.map(s=>s.id),["lfsvc"]);
});
test("avisa quando um serviço desativado pode fazer falta",async()=>{
  const {mayBeMissed}=await load();
  const xbox=SERVICES.find(s=>s.id==="XboxGipSvc");
  assert.equal(mayBeMissed({...xbox,startupType:"disabled"}),true);
  assert.equal(mayBeMissed({...xbox,startupType:"manual"}),false);
  assert.equal(mayBeMissed(svc("disabled")),false);
});
