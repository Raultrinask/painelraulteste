// Aba Apps e Inicialização: regras da pausa e, no Windows, o registro de verdade.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {execFileSync}=require("node:child_process");

// Pastas falsas: o painel enxerga os programas como instalados sem tocar nos reais.
const root=fs.mkdtempSync(path.join(os.tmpdir(),"raul-apps-"));
const folder=(...parts)=>{const dir=path.join(root,...parts);fs.mkdirSync(dir,{recursive:true});return dir;};
Object.assign(process.env,{LOCALAPPDATA:folder("Local"),APPDATA:folder("Roaming"),ProgramFiles:folder("PF"),"ProgramFiles(x86)":folder("PF86"),
  ProgramData:folder("PD"),USERPROFILE:folder("José Usuário"),HOME:folder("José Usuário")});
const apps=require("../src/electron/handlers/apps.cjs");
const policy=require("../src/electron/handlers/startupPolicy.cjs");
test.after(()=>fs.rmSync(root,{recursive:true,force:true}));

const def={id:"app",name:"App",startupPatterns:[/^App/]};
function fake(entries) {
  return {entries,read:async()=>({...entries}),save:async()=>{},remove:async k=>delete entries[k],
    restore:async(k,value,type)=>{entries[k]={value,type};return true;}};
}
const sz=value=>({type:"REG_SZ",value});

test("app atualizado depois da pausa pode ser pausado de novo e volta com o valor novo",async()=>{
  const io=fake({App:sz("v1")}),state={backups:{}};
  assert.equal(await policy.update(def,state,true,io),true);
  io.entries.App=sz("v2");
  assert.deepEqual(policy.list([def],state,io.entries).map(i=>[i.enabled,i.conflict]),[[true,false]]);
  assert.equal(await policy.update(def,state,true,io),true);
  assert.equal(io.entries.App,undefined);
  assert.equal(await policy.update(def,state,false,io),true);
  assert.equal(io.entries.App.value,"v2");
  assert.equal(state.backups.app.startup,undefined);
});

test("restaurar respeita a entrada que o app já recriou",async()=>{
  const io=fake({App:sz("v1")}),state={backups:{}};
  await policy.update(def,state,true,io);
  io.entries.App=sz("v2");
  assert.equal(await policy.update(def,state,false,io),true);
  assert.equal(io.entries.App.value,"v2");
});

test("entrada vazia ou de outro tipo não impede a pausa das demais",async()=>{
  const io=fake({App:sz("v1"),App2:sz(""),App3:{type:"unknown",value:"x"}}),state={backups:{}};
  assert.equal(await policy.update(def,state,true,io),true);
  assert.deepEqual(Object.keys(io.entries),["App2","App3"]);
});

const win=process.platform==="win32";
const RUN="HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
const reg=(...args)=>execFileSync("reg.exe",args,{encoding:"utf8",stdio:["ignore","pipe","pipe"]});
const has=(key,name)=>{try{reg("query",key,"/v",name);return true;}catch{return false;}};
const put=(name,value,type="REG_SZ")=>reg("add",RUN,"/v",name,"/t",type,"/d",value,"/f");
const NAMES={ea:"EADM",discord:"Discord",whatsapp:"WhatsApp",chrome:"GoogleChromeAutoLaunch_ABC",edge:"MicrosoftEdgeAutoLaunch_ABC",
  brave:"BraveAutoLaunch_ABC",steam:"Steam",epic:"EpicGamesLauncher",spotify:"Spotify",riot:"RiotClient",roblox:"RobloxPlayerBeta",
  battlenet:"Battle.net",telegram:"Telegram",ubisoft:"Uplay"};
const DIRS={ea:["Local","Electronic Arts","EA Desktop"],nvidia:["Local","NVIDIA"],discord:["Local","Discord"],whatsapp:["Local","WhatsApp"],
  chrome:["Local","Google","Chrome"],edge:["Local","Microsoft","Edge"],brave:["Local","BraveSoftware","Brave-Browser"],steam:["Local","Steam"],
  epic:["Local","EpicGamesLauncher"],spotify:["Local","Spotify"],riot:["Local","Riot Games"],obs:["PF","obs-studio","bin","64bit"],
  roblox:["Local","Roblox"],battlenet:["Local","Battle.net"],telegram:["Local","Telegram Desktop"],ubisoft:["Local","Ubisoft Game Launcher"]};
const one=async id=>(await apps.buildAppsList(true)).apps.find(a=>a.id===id);

test("Windows: todo app do catálogo otimiza, reverte e otimiza de novo após uma atualização",{skip:!win},async t=>{
  for(const dir of Object.values(DIRS)) folder(...dir);
  fs.writeFileSync(path.join(root,...DIRS.obs,"obs64.exe"),"");
  t.after(()=>{for(const n of Object.values(NAMES)) try{reg("delete",RUN,"/v",n,"/f");}catch{}});
  for(const id of Object.keys(DIRS)) await t.test(id,async()=>{
    const name=NAMES[id];
    const value=v=>`"C:\\Users\\José Usuário\\${id}\\${v}\\app.exe" --start "a b" %1`;
    if(name) put(name,value("1.0"));
    assert.equal((await one(id)).optimized,false);
    let r=await apps.optimizeApp(id);
    assert.equal(r.ok,true,r.error);
    if(name) assert.equal(has(RUN,name),false);
    assert.equal((await one(id)).optimized,true);
    if(name) {
      put(name,value("2.0"));
      r=await apps.optimizeApp(id);
      assert.equal(r.ok,true,r.error);
      assert.equal(has(RUN,name),false);
    }
    r=await apps.revertApp(id);
    assert.equal(r.ok,true,r.error);
    if(name) assert.equal((await one(id)).startupVal,value("2.0"));
    assert.equal((await one(id)).optimized,false);
  });
});

test("Windows: app que não inicia com o Windows não gera erro",{skip:!win},async()=>{
  folder(...DIRS.discord);
  const app=await one("discord");
  assert.equal(app.optimized,true);
  assert.equal(app.canRevert,false);
  assert.equal(app.tweaks.find(t=>t.id==="startup").locked,true);
  const r=await apps.toggleAppTweak("discord","startup",true);
  assert.equal(r.ok,true,r.error);
});

test("Windows: reverter o HAGS devolve o valor original, inclusive quando não existia",{skip:!win},async t=>{
  const key="HKLM\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers";
  const drop=()=>{try{reg("delete",key,"/v","HwSchMode","/f");}catch{}};
  t.after(drop);
  drop();
  assert.equal((await apps.optimizeApp("nvidia")).ok,true);
  assert.match(reg("query",key,"/v","HwSchMode"),/0x2/);
  assert.equal((await apps.revertApp("nvidia")).ok,true);
  assert.equal(has(key,"HwSchMode"),false);
  reg("add",key,"/v","HwSchMode","/t","REG_DWORD","/d","1","/f");
  await apps.toggleAppTweak("nvidia","hags",true);
  await apps.toggleAppTweak("nvidia","hags",false);
  assert.match(reg("query",key,"/v","HwSchMode"),/0x1/);
});

test("Windows: OBS fora da pasta padrão é encontrado e sobra de configuração não conta como instalado",{skip:!win},async t=>{
  fs.rmSync(path.join(root,"PF","obs-studio"),{recursive:true,force:true});
  folder("Roaming","obs-studio");
  assert.equal((await one("obs")).installed,false);
  const key="HKLM\\SOFTWARE\\OBS Studio";
  const dir=folder("Outro Disco","OBS");
  folder("Outro Disco","OBS","bin","64bit");
  fs.writeFileSync(path.join(dir,"bin","64bit","obs64.exe"),"");
  reg("add",key,"/ve","/t","REG_SZ","/d",dir,"/f");
  t.after(()=>reg("delete",key,"/f"));
  assert.equal((await one("obs")).installed,true);
  const r=await apps.optimizeApp("obs");
  assert.equal(r.ok,true,r.error);
  assert.equal(has("HKCU\\Software\\Microsoft\\DirectX\\UserGpuPreferences",path.join(dir,"bin","64bit","obs64.exe")),true);
  assert.equal((await apps.revertApp("obs")).ok,true);
});
