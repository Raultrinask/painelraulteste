const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs/promises");
const os=require("node:os");
const path=require("node:path");
const crypto=require("node:crypto");
const {presets,parse,validate,createConfig}=require("../src/electron/handlers/fortniteSettings.cjs");
const {recommend}=require("../src/electron/handlers/fortnite.cjs");
const policy=require("../src/electron/handlers/startupPolicy.cjs");
const {Database}=require("../backend/src/db/database.js");
const {startServer}=require("../backend/src/server.js");
const ini=[
  "\uFEFF[/Script/FortniteGame.FortGameUserSettings]","bUseVSync=True","NeverUpscaledResolutionQuality=75.000000","FrameRateLimit=300.00000",
  "[ScalabilityGroups]","sg.ResolutionQuality=75","sg.ShadowQuality=2","sg.EffectsQuality=2",
  "sg.TextureQuality=2","sg.ViewDistanceQuality=2","[Controles]","Exemplo=ação","sg.ShadowQuality=3",""
].join("\r\n");

async function folder(t){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),"raul-graphics-"));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  return dir;
}
async function make(t){
  const dir=await folder(t);
  const file=path.join(dir,"GameUserSettings.ini");
  await fs.writeFile(file,ini);
  let open=false;
  const manager=createConfig({file,dir,running:async()=>open});
  return {file,...manager,play:v=>{open=v;}};
}

test("Fortnite preserva controles, BOM, CRLF, limite de FPS e o primeiro backup",async t=>{
  const m=await make(t);
  let state=await m.inspect();
  for (const settings of Object.values(presets)) {
    assert.ok(validate(settings));
    state=await m.change({action:"apply",settings,hash:state.hash});
    assert.equal(Number(state.values.resolution),settings.resolution);
    const result=await fs.readFile(m.file,"utf8");
    assert.ok(result.includes("[Controles]\r\nExemplo=ação\r\nsg.ShadowQuality=3"));
    assert.ok(result.includes("FrameRateLimit=300.00000"));
  }
  const final=await m.change({action:"restore",hash:state.hash});
  assert.equal(final.backup,null);
  assert.equal(await fs.readFile(m.file,"utf8"),ini);
});

test("Fortnite impede sobrescrita após mudança externa ou com o jogo aberto",async t=>{
  const m=await make(t);
  const input={action:"apply",settings:presets.extreme,hash:(await m.inspect()).hash};
  m.play(true);await assert.rejects(m.change(input),/Feche/);
  m.play(false);await assert.rejects(m.change({...input,settings:{...input.settings,extra:"a"}}));
  await m.change(input);
  await assert.rejects(m.change(input),/alterou/);
  const current=(await fs.readFile(m.file,"utf8")).replace("ResolutionQuality=60\r","ResolutionQuality=60.000000\r");
  await fs.writeFile(m.file,current);
  assert.equal((await m.inspect()).conflicts.length,0);
  await fs.writeFile(m.file,current.replace("sg.TextureQuality=0","sg.TextureQuality=1"));
  const state=await m.inspect();
  assert.deepEqual(state.conflicts,["texture"]);
  await assert.rejects(m.change({action:"restore",hash:state.hash}),/fora do painel/);
  assert.ok((await m.inspect()).backup);
});
test("Fortnite recusa seções duplicadas ou ausentes e sugere perfis conforme os recursos",()=>{
  assert.throws(()=>parse(ini.replace("sg.ViewDistanceQuality=2","sg.TextureQuality=3")));
  assert.throws(()=>parse("outro"));
  assert.equal(recommend({ram:4,threads:8}),"extreme");
  assert.equal(recommend({ram:32,threads:16,video:{total:4096}}),"competitive");
  assert.equal(recommend({ram:32,threads:16,video:{total:8192}}),"balanced");
});

test("inicialização guarda o original antes da pausa e não sobrescreve uma alteração do app",async()=>{
  const def={id:"app",startupPatterns:[/^App$/]};
  const entries={App:{type:"REG_EXPAND_SZ",value:"%USERPROFILE%\\Aplicativo.exe"},Other:{value:"x"}};
  const state={backups:{}};
  let saved=false;
  const io={save:async s=>{saved=s.backups.app.startup[0].type==="REG_EXPAND_SZ";},read:async()=>entries,
    remove:async k=>{assert.ok(saved);delete entries[k];return true;},
    restore:async(k,value,type)=>{entries[k]={value,type};return true;}};
  assert.equal(await policy.update(def,state,true,io),true);
  assert.equal(entries.App,undefined);
  entries.App={type:"REG_SZ",value:"outro"};
  await policy.update(def,state,false,io);
  assert.equal(entries.App.value,"outro");
  entries.App={type:"REG_EXPAND_SZ",value:"%APPDATA%\\app.exe"};
  await policy.update(def,state,true,io);
  await policy.update(def,state,false,io);
  assert.equal(entries.App.type,"REG_EXPAND_SZ");
  assert.equal(entries.Other.value,"x");
});

test("portal 7.5 exige sessão VIP e separa as preferências por conta",async t=>{
  const dbPath=path.join(await folder(t),"db.json");
  const db=new Database(dbPath);
  const {privateKey}=crypto.generateKeyPairSync("ed25519");
  const srv=await startServer(0,db,{host:"127.0.0.1",disableRateLimit:true,privateKeyPem:privateKey.export({format:"pem",type:"pkcs8"})});
  t.after(()=>srv.close());
  const url="http://127.0.0.1:"+srv.address().port+"/api/account/game-profiles";
  const users=["A","B","C"].map((username,index)=>db.createUser({username,plan:index===2?"FREE":"VIP"}));
  users.forEach(u=>db.createSession({token:"token-750-"+u.id,userId:u.id}));
  const req=async(i,input)=>fetch(url,{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer token-750-"+users[i]?.id},body:JSON.stringify(input)});
  const entry={action:"save",name:"Competitivo 1",settings:presets.competitive};
  assert.equal((await req(9,entry)).status,401);
  assert.equal((await req(2,entry)).status,403);
  assert.equal((await req(0,{...entry,settings:{...presets.extreme,unknown:1}})).status,400);
  const res=await req(0,{...entry,userId:users[1].id});
  assert.equal(res.status,200);
  const first=(await res.json()).profiles[0];
  assert.equal(first.name,entry.name);
  assert.equal(new Database(dbPath).data.game_profiles[users[0].id].length,1);
  assert.deepEqual((await (await req(1,{action:"list"})).json()).profiles,[]);
  assert.equal((await req(1,{action:"delete",id:first.id})).status,400);
  assert.equal((await req(0,{action:"delete",id:first.id})).status,200);
});
