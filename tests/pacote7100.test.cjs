const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {execFileSync,spawn}=require("node:child_process");
const {createPowerSession,combine}=require("../src/electron/handlers/powerSession.cjs");
const {createManager}=require("../src/electron/handlers/powerManager.cjs");
const {pcProfile}=require("../src/electron/handlers/pcProfile.cjs");
const {advise,mouseRate,latencyTip}=require("../src/electron/handlers/pcAdvisor.cjs");
const {wifiInfo}=require("../src/electron/handlers/networkProof.cjs");
const windows={skip:process.platform!=="win32"};
const script=name=>path.resolve(__dirname,"../resources/scripts",name);
function tmp(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"p7100-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return path.join(dir,"power.json");
}
const NORMAL="381b4222-f694-41f0-9685-ff5bb260df2e", RAUL="11111111-2222-4333-8444-555555555555", OTHER="a1841308-3541-4fab-bc81-f71556f20b4a";
function fakePower(active=NORMAL) {
  const log=[];
  const plans=()=>[NORMAL,RAUL,OTHER].map(guid=>({guid,name:guid,active:guid===active,raul:guid===RAUL}));
  return {log,use:guid=>{active=guid;},active:()=>active,getPlans:async()=>plans(),
    activateRaul:async()=>{log.push("raul");active=RAUL;return {ok:true};},
    setPlan:async guid=>{log.push(guid);active=guid;return {ok:true};}};
}

test("plano de desempenho liga na partida e o anterior volta mesmo após queda do painel",async t=>{
  const file=tmp(t),manager=fakePower();
  const make=()=>createPowerSession({file,manager,onBattery:()=>false});
  await make().start({power:true});
  assert.equal(manager.active(),RAUL);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)),{before:NORMAL});
  const reopened=make();
  assert.equal(reopened.pending(),true);
  await reopened.restore();await reopened.restore();
  assert.equal(manager.active(),NORMAL);
  assert.deepEqual(manager.log,["raul",NORMAL]);
});
test("plano escolhido pela pessoa durante a partida é mantido",async t=>{
  const manager=fakePower(),s=createPowerSession({file:tmp(t),manager,onBattery:()=>false});
  await s.start({power:true});
  manager.use(OTHER);
  await s.restore();
  assert.equal(manager.active(),OTHER);
  assert.equal(s.pending(),false);
});
test("bateria, X3D de dois blocos e opção desligada não trocam o plano",async t=>{
  const file=tmp(t),manager=fakePower();
  let battery=true;
  const s=createPowerSession({file,manager,onBattery:()=>battery});
  await s.start({power:true});
  assert.match(s.notes()[0],/bateria/);
  await s.start({});
  await createPowerSession({file,manager,onBattery:()=>false,dualCcd:()=>true}).start({power:true});
  assert.deepEqual(manager.log,[]);
  battery=false;
  await s.start({power:true});
  battery=true;
  await s.check();
  assert.equal(manager.active(),NORMAL,"tirou da tomada: volta ao plano normal");
});
test("falha em uma parte da partida não impede as outras",async()=>{
  const done=[];
  const part=(name,bad)=>({start:async()=>{if(bad)throw Error("falhou");done.push(name);},restore:async()=>{if(bad)throw Error("preso");done.push("-"+name);},
    pending:()=>true,notes:()=>[name]});
  const all=combine([part("a",true),part("b")]);
  await assert.rejects(all.start({}),/falhou/);
  await assert.rejects(all.restore(),/preso/);
  await all.check();
  assert.deepEqual(done,["b","-b"]);
  assert.deepEqual(all.notes(),["a","b"]);
});
test("recomendação não força energia em X3D de dois blocos",()=>{
  assert.equal(pcProfile({cpu:"AMD Ryzen 9 9950X3D 16-Core Processor"}).recommended.power,false);
  assert.equal(pcProfile({cpu:"AMD Ryzen 7 9800X3D 8-Core Processor"}).recommended.power,true);
});

const facts={build:26100,gameBar:true,xboxApp:true,gameMode:true,capture:false,vcache:null,running:[],freeGb:500};
const tips=(cpu,name,total,extra={})=>Object.fromEntries(advise({cpu,video:{name,total},facts:{...facts,...extra}}).map(t=>[t.id,t]));
test("dicas mudam conforme processador, placa, memória de vídeo e disco",()=>{
  const x3d=tips("AMD Ryzen 9 7950X3D","NVIDIA GeForce RTX 4090",24564);
  assert.equal(x3d.x3d.level,"warn");
  assert.match(x3d.x3d.steps.join(),/chipset/);
  assert.equal(tips("AMD Ryzen 9 7950X3D","NVIDIA GeForce RTX 4090",24564,{vcache:"Running"}).x3d.level,"ok");
  assert.equal(tips("AMD Ryzen 9 7950X3D","x",0,{vcache:"Running",gameBar:false}).x3d.level,"warn");
  assert.match(x3d.cache.steps.join(),/100 GB/);
  const old=tips("Intel Core i5-7400","NVIDIA GeForce GTX 1050 Ti",4096,{freeGb:20,build:19045});
  assert.equal(old.x3d,undefined);assert.equal(old.shaders,undefined);
  assert.equal(old.vram.level,"warn");
  assert.match(old.vram.steps.join(),/FSR/);
  assert.match(old.cache.text,/20 GB livres/);
  const amd=tips("AMD Ryzen 5 5600","AMD Radeon RX 6600",8176,{build:22631});
  assert.equal(amd.cache,undefined);
  assert.match(amd.shaders.text,/24H2/);
  assert.equal(tips("x","AMD Radeon RX 580 Series",8192).shaders,undefined);
  assert.ok(tips("x","AMD Radeon RX 9070 XT",16384).shaders);
  assert.ok(tips("x","Intel(R) Arc(TM) B580 Graphics",12288).shaders);
  assert.equal(tips("x","Intel(R) Arc(TM) A750 Graphics",8192).shaders,undefined);
  assert.equal(advise({cpu:undefined,video:null,facts}).length,1);
});
test("sobreposições só contam com prova e Discord aberto vira conferência",()=>{
  const one=tips("x","x",0,{running:["Discord","steam","RTSS"]}).overlays;
  assert.equal(one.level,"ok");
  assert.equal(one.steps.length,2);
  const many=tips("x","x",0,{running:["Medal","MedalEncoder","NVIDIA Overlay"],capture:true}).overlays;
  assert.equal(many.level,"warn");
  assert.match(many.text,/^3 ativas/);
});
test("baixa latência prefere a opção do jogo e respeita a placa",()=>{
  assert.match(latencyTip("cs2","NVIDIA GeForce RTX 3060"),/Reflex/);
  assert.match(latencyTip("cs2","AMD Radeon RX 6600"),/Anti-Lag 2/);
  assert.match(latencyTip("lol","AMD Radeon RX 6600"),/AMD Software/);
  assert.match(latencyTip("minecraft","NVIDIA GeForce GTX 1650"),/Ultra/);
  assert.equal(latencyTip("cs2","Intel(R) UHD Graphics 630"),null);
  assert.equal(latencyTip("cs2",undefined),null);
});
test("taxa do mouse descarta pico isolado e aconselha pelo processador",()=>{
  const run=(per,threads)=>mouseRate({bucketMs:250,devices:[{buckets:[2,per,per-3,900000>per?per*3:per]},{buckets:[1,1,1,1]}]},threads);
  assert.equal(run(248,8).hz,1000);
  assert.equal(run(248,8).level,"ok");
  assert.equal(run(1990,8).hz,8000);assert.equal(run(1990,8).level,"warn");
  assert.equal(run(1990,24).level,"info");
  assert.equal(run(31,24).hz,125);assert.equal(run(31,24).level,"warn");
  assert.equal(mouseRate({bucketMs:250,devices:[]},8).ok,false);
});
test("faixa do Wi-Fi sai do texto em português, inglês e Windows 10",()=>{
  assert.equal(wifiInfo("    Banda                  : 2,4 GHz\n    Canal                  : 6\n    Sinal                  : 90%").ghz,2.4);
  const five=wifiInfo("    Band                   : 5 GHz\n    Channel                : 36\n    Signal                 : 45%");
  assert.equal(five.ghz,5);assert.match(five.warning,/45%/);
  assert.equal(wifiInfo("Band : 6 GHz\nChannel : 5\nSignal : 80%").warning,null);
  assert.equal(wifiInfo("Canal : 44\nSinal : 99%").ghz,5);
  assert.equal(wifiInfo("Canal : 11\nSinal : 99%").ghz,2.4);
  assert.match(wifiInfo("").warning,/Localização/);
  assert.equal(wifiInfo(null),null);
});
test("guia do roteador só aparece com ping alto e calcula 85%",async()=>{
  const {routerPlan}=await import("../src/features/network/proof.mjs");
  assert.equal(routerPlan({worstDeltaMs:12,download:{mbps:100},upload:{mbps:50}}),null);
  assert.match(routerPlan({worstDeltaMs:90,download:{mbps:100},upload:{mbps:50}}).join(),/85 Mb\/s de download e 42 Mb\/s de envio/);
  assert.doesNotMatch(routerPlan({worstDeltaMs:90,download:{mbps:0},upload:{mbps:0}}).join(),/ 1 Mb/);
});

const file=(name,...args)=>JSON.parse(execFileSync("powershell.exe",["-NoProfile","-NonInteractive","-ExecutionPolicy","Bypass","-File",script(name),...args],{encoding:"utf8",windowsHide:true,timeout:90000}).trim().split(/\r?\n/).pop());
test("Windows: leitura do PC responde no formato das dicas",windows,()=>{
  const data=file("gaming-facts.ps1");
  assert.equal(data.ok,true,data.error);
  console.log("fatos:",JSON.stringify(data));
  assert.ok(data.build>10000 && data.freeGb>0 && Array.isArray(data.running));
  assert.equal(typeof data.gameMode,"boolean");
  assert.ok(advise({cpu:os.cpus()[0].model,video:null,facts:data}).length>=1);
});
test("Windows: medição do mouse conta movimentos de verdade",windows,async t=>{
  const mover=spawn("powershell.exe",["-NoProfile","-Command","Add-Type -Namespace T -Name I -MemberDefinition '[DllImport(\"user32.dll\")] public static extern void mouse_event(uint f,int x,int y,uint d,UIntPtr e);'; $c=[Diagnostics.Stopwatch]::StartNew(); $d=1; while($c.Elapsed.TotalSeconds -lt 25){ [T.I]::mouse_event(1,$d,0,0,[UIntPtr]::Zero); $d=-$d; [Threading.Thread]::Sleep(1) }"],{stdio:"ignore",windowsHide:true});
  t.after(()=>mover.kill());
  await new Promise(r=>setTimeout(r,4000));
  const data=file("mouse-rate.ps1","-Seconds","3");
  assert.equal(data.ok,true,data.error);
  console.log("mouse:",JSON.stringify(data));
  assert.equal(data.devices[0].buckets.length,12);
  assert.equal(mouseRate(data,8).ok,true);
});
test("Windows: energia da partida troca o plano real e volta",windows,async t=>{
  const manager=createManager();
  const active=async()=>(await manager.getPlans()).find(p=>p.active).guid;
  const before=await active();
  const s=createPowerSession({file:tmp(t),manager,onBattery:()=>false});
  await s.start({power:true});
  assert.equal((await manager.getPlans()).find(p=>p.active).raul,true);
  await s.restore();
  assert.equal(await active(),before);
});
