const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {execFileSync,spawn}=require("node:child_process");
const {createBoost,validate}=require("../src/electron/handlers/gameBoost.cjs");
const {createSaver,closeApp,nativeCall}=require("../src/electron/handlers/memorySaver.cjs");
const session=require("../src/electron/handlers/matchSession.cjs");
const {pcProfile}=require("../src/electron/handlers/pcProfile.cjs");
const {createDisplay,fpsCap,describe}=require("../src/electron/handlers/displayMode.cjs");
const {summarize,linkWarning}=require("../src/electron/handlers/networkProof.cjs");
const {createFrames,bottleneck}=require("../src/electron/handlers/benchmarkMetrics.cjs");
const windows={skip:process.platform!=="win32"};
const script=name=>path.resolve(__dirname,"../resources/scripts",name);
function tmp(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"p780-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}
const wait=ms=>new Promise(r=>setTimeout(r,ms));

test("Modo Partida grava o que vai mudar antes de mudar e restaura uma única vez",async t=>{
  const file=path.join(tmp(t),"match.json");
  const calls=[];
  const call=async(mode,data)=>{
    calls.push([mode,data]);
    if (mode==="inspect") return {ok:true,search:true,defrag:false};
    if (mode==="apply") assert.deepEqual(JSON.parse(fs.readFileSync(file)),{search:true,defrag:false,qos:true});
    return {ok:true,limited:data.executables?.length};
  };
  const make=()=>session.createMatchSession({file,call,isAdmin:async()=>true});
  await make().start({pause:true,uploadLimit:2,apps:["chrome","discord","spotify","widgets"]});
  assert.deepEqual(calls[1][1].executables,["chrome.exe"],"voz e música não recebem limite");
  const reopened=make();
  assert.equal(reopened.pending(),true);
  await reopened.restore();await reopened.restore();
  assert.deepEqual(calls.slice(2),[["restore",{search:true,defrag:false,qos:true}]]);
  assert.equal(reopened.pending(),false);
});
test("Modo Partida sem administrador ou sem opções não toca no Windows",async t=>{
  const call=()=>assert.fail("não deveria chamar");
  const file=path.join(tmp(t),"m.json");
  const s=session.createMatchSession({file,call,isAdmin:async()=>false});
  await s.start({pause:true});
  assert.match(s.notes()[0],/administrador/);
  await session.createMatchSession({file,call,isAdmin:async()=>true}).start({});
});
test("falha ao restaurar mantém o diário para tentar de novo e não prende os apps",async t=>{
  const dir=tmp(t);
  let broken=true;
  const running=new Map([["chrome",5],["cs2",9]]);
  const list=async()=>[...running].map(([key,pid])=>({key,name:key,pids:[pid],bytes:1,count:1}));
  const saver=createSaver({list,file:path.join(dir,"p.json"),call:async(mode,rows)=>rows.map(r=>mode==="inspect"
    ?{...r,original:5,cls:32,ctl:0,eco:0,started:"133456789012345678"}:{...r,state:"changed"})});
  const match=session.createMatchSession({file:path.join(dir,"m.json"),isAdmin:async()=>true,call:async mode=>{
    if (mode==="restore" && broken) throw Error("serviço ocupado");
    return {ok:true,search:true,defrag:true,limited:0};
  }});
  const b=createBoost({file:path.join(dir,"b.json"),list,get:()=>saver,session:match,apps:new Map([["chrome","Chrome"]])});
  const status=await b.save({enabled:true,games:["cs2"],apps:["chrome"],efficiency:true,pause:true,uploadLimit:0});
  assert.deepEqual(status.session.notes,["Indexação pausada","Desfragmentação adiada"]);
  assert.equal(saver.automated()[0].eff,true);
  running.delete("cs2");
  assert.match((await b.tick()).error,/ocupado/);
  assert.equal(saver.automated().length,0);
  assert.equal(match.pending(),true);
  assert.equal(b.needsWork(),true);
  broken=false;
  assert.equal((await b.tick()).error,"");
  assert.equal(match.pending(),false);
});
test("perfil antigo continua valendo e opções desconhecidas são recusadas",()=>{
  const apps=new Map([["chrome","Chrome"]]);
  const old={enabled:true,games:["cs2"],apps:["chrome"]};
  assert.deepEqual(validate(old,apps),{...old,efficiency:false,pause:false,power:false,cores:false,wifi:false,uploadLimit:0});
  assert.throws(()=>validate({...old,uploadLimit:3},apps));
  assert.throws(()=>validate({...old,pause:"sim"},apps));
});
test("recomendação muda com o hardware",()=>{
  const GB=1024**3;
  const weak=pcProfile({threads:4,total:7.8*GB}),strong=pcProfile({threads:32,total:63.7*GB});
  assert.equal(weak.lowRam && weak.weakCpu,true);
  assert.equal(weak.recommended.uploadLimit,1);
  assert.equal(strong.lowRam || strong.weakCpu,false);
  assert.equal(strong.ram,64);
  assert.ok(session.LIMITS.includes(strong.recommended.uploadLimit));
});
test("fechar app só aceita o catálogo e informa quando ele continua aberto",async()=>{
  const asked=[];
  const group={key:"chrome",pids:[3,4],bytes:900};
  let open=true;
  const opts={wait:0,list:async()=>open?[group]:[],ask:async pids=>{asked.push(pids);}};
  await assert.rejects(closeApp("explorer",opts));
  assert.deepEqual(await closeApp("chrome",opts),{ok:true,closed:false,freed:0});
  opts.ask=async()=>{open=false;};
  assert.deepEqual(await closeApp("chrome",opts),{ok:true,closed:true,freed:900});
  assert.deepEqual(asked,[[3,4]]);
});
test("limpeza automática respeita o cache quando há RAM de sobra",()=>{
  const code=fs.readFileSync(path.resolve(__dirname,"../src/lib/standbyAuto.js"),"utf8");
  const shouldPurge=Function(code.match(/export (function shouldPurge[\s\S]*?\n})/)[1]+";return shouldPurge")();
  const GB=1024**3;
  assert.equal(shouldPurge({total:15.9*GB,pressure:"normal"}),false);
  assert.equal(shouldPurge({total:32*GB,pressure:"high"}),true);
  assert.equal(shouldPurge({total:8*GB,pressure:"normal"}),true);
  assert.equal(shouldPurge(null),true);
});

test("monitor: detecta frequência errada e calcula o limite de FPS",()=>{
  assert.deepEqual([60,144,240].map(fpsCap),[57,138,224]);
  assert.equal(describe({hz:60,rates:[59,60,120,144]}).wrong,true);
  assert.equal(describe({hz:59,rates:[59,60]}).wrong,false);
});
test("monitor: sem confirmação volta sozinho, com confirmação salva",async()=>{
  const calls=[];
  const call=async(mode,args)=>{
    if (mode!=="list") calls.push([mode,args?.[3]]);
    return {ok:true,displays:[{device:"D1",hz:60,rates:[60,144]}]};
  };
  const d=createDisplay({call,wait:30});
  await assert.rejects(d.set({device:"D1",hz:165}));
  await d.set({device:"D1",hz:144});
  await assert.rejects(d.set({device:"D1",hz:144}),/Confirme/);
  await wait(80);
  assert.deepEqual(calls,[["test","144"],["test","60"]]);
  await assert.rejects(d.confirm(true),/tempo acabou/);
  await d.set({device:"D1",hz:144});
  await d.confirm(true);
  await wait(60);
  assert.deepEqual(calls.slice(2),[["test","144"],["save","144"]]);
});

test("rede: resumo, veredito e aviso de cabo",async()=>{
  const s=summarize([...Array(18).fill(10),null,30]);
  assert.equal(s.loss,5);
  assert.equal(s.sent,20);
  assert.equal(summarize([1,2,null]),null);
  const {compareQuality}=await import("../src/features/network/proof.mjs");
  const base={avg:20,jitter:2,loss:0};
  assert.equal(compareQuality(base,{avg:21,jitter:3,loss:0}).verdict,"same");
  assert.equal(compareQuality(base,{avg:12,jitter:9,loss:0}).verdict,"worse");
  assert.equal(compareQuality(base,{avg:15,jitter:2,loss:0}).verdict,"better");
  assert.ok(linkWarning({wired:true,gigabit:true,mbps:100}));
  for (const ok of [{wired:true,gigabit:true,mbps:1000},{wired:true,gigabit:false,mbps:100},{wired:false,gigabit:false,mbps:72}])
    assert.equal(linkWarning(ok),null);
});

test("gargalo: lê o tempo de GPU do PresentMon e separa vídeo de processador",async()=>{
  const {bottleneckText,verdict}=await import("../src/features/benchmark/compare.mjs");
  const run=active=>{
    const f=createFrames("cs2.exe");
    f.push("Application,ProcessID,SwapChainAddress,msBetweenPresents,msGPUActive");
    for (let i=0;i<1000;i++) f.push("cs2.exe,1,0x1,10,"+active);
    return f.finish(10);
  };
  assert.equal(run(9.8).limit,"gpu");
  assert.equal(run(4).limit,"cpu");
  assert.equal(run(4).gpuBusy,40);
  assert.equal(run("").limit,"unknown");
  assert.equal(bottleneck([10],[9]).limit,"unknown");
  const GB=1024**3;
  assert.equal(bottleneckText({limit:"gpu",gpuBusy:99,ramTotal:8*GB,ramPeak:7.8*GB})[0],"Memória RAM");
  assert.equal(bottleneckText({limit:"unknown",ramTotal:8*GB,ramPeak:4*GB}),null);
  assert.equal(verdict({delta:{avgFps:4,p1Low:-6}}),"worse");
  assert.equal(verdict({delta:{avgFps:1,p1Low:2}}),"same");
  assert.equal(verdict({delta:{avgFps:3.2,p1Low:0}}),"better");
});

// ---- Windows de verdade ----
const ps=code=>execFileSync("powershell.exe",["-NoProfile","-NonInteractive","-Command",code],{encoding:"utf8",windowsHide:true,timeout:60000}).trim();
const file=(name,...args)=>JSON.parse(execFileSync("powershell.exe",["-NoProfile","-NonInteractive","-ExecutionPolicy","Bypass","-File",script(name),...args],{encoding:"utf8",windowsHide:true,timeout:90000}).trim().split(/\r?\n/).pop());

test("Windows: modo eficiência é aplicado e desfeito em um processo real",windows,async t=>{
  const child=spawn("ping.exe",["-n","120","127.0.0.1"],{stdio:"ignore",windowsHide:true});
  t.after(()=>child.kill());
  await wait(1000);
  // O executor do GitHub roda com prioridade de processador e de memória reduzidas, e o filho herda as duas.
  require("node:os").setPriority(child.pid,0);
  ps("Add-Type -Namespace T -Name P -MemberDefinition '[DllImport(\"kernel32.dll\")] public static extern bool SetProcessInformation(IntPtr h,int k,ref uint d,uint s);'; $v=[uint32]5; if(![T.P]::SetProcessInformation((Get-Process -Id "+child.pid+").Handle,0,[ref]$v,4)){throw 'prioridade'}");
  const priority=()=>ps("(Get-Process -Id "+child.pid+").PriorityClass");
  const name=script("memory-priority.ps1");
  const [row]=await nativeCall(name,"inspect",[{key:"ping",pid:child.pid}]);
  assert.equal(row.state,"read");
  console.log("processo de teste:",JSON.stringify(row));
  assert.deepEqual([row.cls,row.original],[32,5]);
  const target={...row,eff:true};
  assert.equal((await nativeCall(name,"apply",[target]))[0].state,"changed");
  assert.equal(priority(),"BelowNormal");
  const [during]=await nativeCall(name,"inspect",[{key:"ping",pid:child.pid}]);
  assert.deepEqual([during.ctl,during.eco],[1,1]);
  assert.equal((await nativeCall(name,"undo",[target]))[0].state,"changed");
  assert.equal(priority(),"Normal");
  const [after]=await nativeCall(name,"inspect",[{key:"ping",pid:child.pid}]);
  assert.deepEqual([after.ctl,after.eco,after.original],[row.ctl,row.eco,row.original]);
});
test("Windows: pausa, limite de envio e restauração completos",windows,async()=>{
  const name=script("match-session.ps1");
  const search=()=>ps("$s=Get-Service WSearch -ErrorAction SilentlyContinue; if($s){[string]$s.Status}");
  const policies=()=>ps("@(Get-NetQosPolicy -PolicyStore ActiveStore -ErrorAction SilentlyContinue | Where-Object Name -like 'RaulPartida_*').Count");
  const rate=()=>ps("(Get-NetQosPolicy -PolicyStore ActiveStore | Where-Object Name -eq 'RaulPartida_chrome.exe').ThrottleRateAction");
  const task=()=>ps("[string](Get-ScheduledTask -TaskPath '\\Microsoft\\Windows\\Defrag\\' -TaskName ScheduledDefrag -ErrorAction SilentlyContinue).State");
  // A máquina do GitHub vem com os dois desligados; liga para exercitar a pausa de verdade.
  if (process.env.GITHUB_ACTIONS) ps("Set-Service WSearch -StartupType Manual; Start-Service WSearch; Enable-ScheduledTask -TaskPath '\\Microsoft\\Windows\\Defrag\\' -TaskName ScheduledDefrag | Out-Null");
  const before=await session.nativeCall(name,"inspect",{});
  const original=[search(),task()];
  if (process.env.GITHUB_ACTIONS) assert.deepEqual([before.search,before.defrag],[true,true]);
  const journal={search:before.search,defrag:before.defrag,qos:true};
  try {
    const applied=await session.nativeCall(name,"apply",{...journal,mbps:2,executables:["chrome.exe","steam.exe"]});
    assert.equal(applied.limited,2);
    assert.equal(policies(),"2");
    assert.match(rate(),/2000000/);
    if (before.search) assert.equal(search(),"Stopped");
    if (before.defrag) assert.equal(task(),"Disabled");
  } finally { await session.nativeCall(name,"restore",journal); }
  assert.equal(policies(),"0");
  assert.deepEqual([search(),task()],original);
  console.log("estado original:",original,JSON.stringify(before));
});
test("Windows: mouse sem aceleração aplica na hora e volta ao que era",windows,async t=>{
  const dir=tmp(t);
  const live=()=>ps("Add-Type -Namespace T -Name M -MemberDefinition '[DllImport(\"user32.dll\")] public static extern bool SystemParametersInfo(uint a,uint b,int[] c,uint d);'; $v=[int[]]@(9,9,9); [T.M]::SystemParametersInfo(3,0,$v,0)|Out-Null; $v -join ','");
  const reg=()=>ps("$m=Get-ItemProperty 'HKCU:\\Control Panel\\Mouse'; @($m.MouseThreshold1,$m.MouseThreshold2,$m.MouseSpeed) -join ','");
  const run=action=>execFileSync("powershell.exe",["-NoProfile","-ExecutionPolicy","Bypass","-File",script("optimize.ps1"),"-Tweak","disable_mouse_acceleration","-Action",action,"-SnapshotDir",dir],{encoding:"utf8",windowsHide:true});
  const original=reg();
  run("apply");
  assert.equal(reg(),"0,0,0");
  assert.equal(live(),"0,0,0");
  const status=file("optimization-status.ps1","-OnlyIds","disable_mouse_acceleration");
  assert.equal(status.checks[0].status,"applied");
  const {inspectBackup}=require("../src/electron/handlers/tweakSnapshots.cjs");
  assert.equal(inspectBackup(dir,"disable_mouse_acceleration").backup,"valid");
  run("revert");
  assert.equal(reg(),original);
  assert.equal(live(),original);
});
test("Windows: leituras de monitor e rede respondem no formato esperado",windows,()=>{
  const display=file("display-mode.ps1","-Mode","list");
  assert.equal(display.ok,true,display.error);
  assert.ok(Array.isArray(display.displays));
  for (const d of display.displays) assert.ok(d.hz>=1 && Array.isArray(d.rates) && d.width>0);
  const bad=file("display-mode.ps1","-Mode","test","-Device","\\\\.\\NADA","-Hz","144");
  assert.equal(bad.ok,false);
  const link=file("network-proof.ps1","-Mode","link");
  assert.equal(link.ok,true,link.error);
  assert.ok(link.adapters.every(a=>typeof a.wired==="boolean" && typeof a.gigabit==="boolean"));
  const ping=file("network-proof.ps1","-Mode","ping");
  assert.equal(ping.ok,true,ping.error);
  // Sem nenhuma resposta (ping bloqueado na rede), para depois de 5 tentativas.
  assert.equal(ping.internet.length,ping.internet.some(Number.isFinite)?50:5);
  console.log("monitor:",JSON.stringify(display.displays),"rede:",JSON.stringify(link.adapters),"respostas:",ping.internet.filter(Number.isFinite).length);
});
