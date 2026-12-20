const test=require("node:test");
const assert=require("node:assert/strict");
const path=require("node:path");
const fs=require("node:fs/promises");
const os=require("node:os");
const {makeRecovery,validSnapshot,report,concerns}=require("../src/electron/handlers/recovery.cjs");
const sample={
  disable_gamebar:["HKCU:\\Software\\Microsoft\\GameBar","UseNexusForGameBarEnabled"],
  disable_mpo:["HKLM:\\SOFTWARE\\Microsoft\\Windows\\Dwm","OverlayTestMode"],
  disable_transparency:["HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize","EnableTransparency"]
};
function build(id) {
  const [path,name]=sample[id];
  return {tweak:id,registry:[{path,name,exists:true,kind:"DWord",value:1}]};
}
async function state(t) {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),"recovery-qa-"));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const statuses=new Map([...Object.keys(sample),"disable_nic_interrupt_moderation","disable_sysmain"].map(id=>[id,"applied"]));
  const dir=path.join(root,"backups","snapshots");
  await fs.mkdir(dir,{recursive:true});
  const save=async(id,content=build(id))=>fs.writeFile(path.join(dir,id+".snapshot.json"),JSON.stringify(content));
  for(const id of Object.keys(sample)) await save(id);
  const calls=[];
  const cfg={root,readFull:async()=>[],readStatus:async()=>new Map(statuses),execute:async({ids,action})=>{
    assert.equal(action,"revert");
    assert.equal(ids.length,1);
    calls.push(ids[0]);
    statuses.set(ids[0],"not-applied");
    return {ok:true,results:[{ok:true}]};
  }};
  const api=makeRecovery(cfg);
  const items=(await api.review()).items.filter(i=>i.canRestore&&i.group==="fps");
  return {api,cfg,save,root,statuses,calls,args:{group:"fps",confirmed:true,items}};
}
test("restaurar FPS preserva rede, serviços e aparência",async t=>{
  const {api,args,calls,statuses}=await state(t);
  assert.equal(args.items.length,2);
  const res=await api.restore(args);
  assert.ok(res.ok);
  assert.deepEqual(calls.sort(),["disable_gamebar","disable_mpo"]);
  assert.equal(statuses.get("disable_nic_interrupt_moderation"),"applied");
  assert.equal(statuses.get("disable_sysmain"),"applied");
  assert.equal(statuses.get("disable_transparency"),"applied");
});
test("sem confirmação, grupo cruzado ou tentativa de rede não chegam ao executor",async t=>{
  const {api,args,calls}=await state(t);
  for(const other of [{confirmed:false},{group:"sistema"},{items:[]},{items:[args.items[0],args.items[0]]},
    {group:"rede",items:[{id:"disable_nagle",digest:"a".repeat(64)}]}]) {
    await assert.rejects(api.restore({...args,...other}));
  }
  assert.deepEqual(calls,[]);
});
test("cópia mudada ou estado divergente aborta lote antes da primeira alteração",async t=>{
  const {api,args,calls,save,statuses}=await state(t);
  const last=args.items.at(-1).id;
  await save(last,{...build(last),capturedAt:"2026-12-18"});
  assert.equal((await api.restore(args)).ok,false);
  await save(last);
  statuses.set(last,"unknown");
  assert.equal((await api.restore(args)).ok,false);
  assert.deepEqual(calls,[]);
});
test("cópia truncada, tipo errado, chave externa e valores extras são bloqueados",()=>{
  const id="disable_gamebar",snap=build(id);
  assert.ok(validSnapshot(id,snap));
  for (const patch of [{path:"H"},{name:"K"},{kind:"String"},{value:"1"},{path:"HKCU:\\Other"}]){
    assert.equal(validSnapshot(id,{...snap,registry:[{...snap.registry[0],...patch}]}),false);
  }
  assert.equal(validSnapshot(id,{...snap,registry:snap.registry.concat(snap.registry)}),false);
});
test("o relatório exporta eventos filtrados sem dados de máquina, caminhos ou conteúdo livre",async t=>{
  const {api,root}=await state(t);
  const folder=path.join(root,"optimization-backups");
  await fs.mkdir(folder);
  const row={timestamp:new Date().toISOString(),tweakId:"disable_mpo",action:"apply",status:1,message:"abc@example.com",tweakTitle:"192.0.2.1"};
  await fs.writeFile(path.join(folder,"tweaks-audit.jsonl"),JSON.stringify(row)+"\n{invalid");
  const view=await api.review();
  assert.ok(view.incomplete);
  assert.equal(view.history.length,1);
  assert.equal(view.history[0].group,"fps");
  assert.doesNotMatch(report(view),/abc@example|192\.0\.2\.1|digest|HKCU|recovery-qa-/);
});
test("uma gravação sem confirmação real não é marcada como restaurada",async t=>{
  const {cfg,args}=await state(t);
  const api=makeRecovery({...cfg,execute:async()=>({ok:true,results:[{ok:true}]})});
  assert.equal((await api.restore(args)).ok,false);
  const messages=concerns(["disable_fse","dxgi_flip_model"].map(id=>({id,state:"applied"})));
  assert.ok(messages.some(x=>x.includes("Tela cheia")));
});
