const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {execFileSync,spawn}=require("node:child_process");
const {backgroundSets}=require("../src/electron/handlers/coreSets.cjs");
const {createSaver,nativeCall}=require("../src/electron/handlers/memorySaver.cjs");
const {createWifiSession}=require("../src/electron/handlers/wifiSession.cjs");
const {driverReport,createMsi,createHags,eligible}=require("../src/electron/handlers/advancedTools.cjs");
const {advancedGuides}=require("../src/electron/handlers/advancedGuides.cjs");
const {moderationAdvice}=require("../src/electron/handlers/networkProof.cjs");
const {pcProfile}=require("../src/electron/handlers/pcProfile.cjs");
const windows={skip:process.platform!=="win32"};
const script=name=>path.resolve(__dirname,"../resources/scripts",name);
function tmp(t,name="x.json") {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"p7110-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return path.join(dir,name);
}
// cores físicos com dois threads cada
const cpu=(cores,eff=()=>0,smt=()=>2)=>Array.from({length:cores},(_,c)=>Array.from({length:smt(c)},(_,t)=>({id:256+c*2+t,group:0,core:c*2,eff:eff(c)}))).flat();

test("apps de fundo só mudam de núcleo quando sobra processador",()=>{
  for (const n of [2,4,6]) assert.deepEqual(backgroundSets(cpu(n)),[]);
  assert.deepEqual(backgroundSets(cpu(8)),[268,269,270,271]);
  assert.equal(backgroundSets(cpu(16)).length,8);
  // 6P + 8E: só os núcleos E, sem SMT.
  assert.deepEqual(backgroundSets(cpu(14,c=>c<6?1:0,c=>c<6?2:1)),[268,270,272,274,276,278,280,282]);
  assert.deepEqual(backgroundSets(cpu(4,c=>c<2?1:0)),[]);
  assert.deepEqual(backgroundSets([]),[]);
  assert.deepEqual(backgroundSets([{id:1,group:1,core:0,eff:0}]),[]);
  assert.equal(pcProfile({threads:16,cpu:"AMD Ryzen 7 5800X"}).recommended.cores,true);
  assert.equal(pcProfile({threads:32,cpu:"AMD Ryzen 9 9950X3D"}).recommended.cores,false);
});
test("núcleos escolhidos ficam gravados antes e voz não entra",async t=>{
  const file=tmp(t),group=(key,pid)=>({key,name:key,pids:[pid],count:1,bytes:1});
  const list=async()=>[group("chrome",10),group("discord",11)];
  let seen;
  const call=async(mode,rows)=>{
    if (mode==="topology") return cpu(8);
    if (mode==="apply") {seen=rows;assert.deepEqual(JSON.parse(fs.readFileSync(file)),rows);}
    return rows.map(r=>({...r,started:"133445678901234567",original:5,cls:32,ctl:0,eco:0,sets:r.sets||[],state:mode==="inspect"?"read":"changed"}));
  };
  const saver=createSaver({list,call,file});
  await saver.change("apply",["chrome","discord"],"boost",null,true,true);
  assert.deepEqual(seen.map(r=>[r.key,r.sets.length]),[["chrome",4],["discord",0]]);
  assert.equal((await saver.change("undo",["chrome","discord"],"boost")).pending,0);
});
test("Wi-Fi volta ao que era, mesmo se o painel cair",async t=>{
  const file=tmp(t),item={id:"11111111-2222-4333-8444-555555555555",scan:true,stream:false},log=[];
  const call=async(mode,items)=>{log.push([mode,items]);return {items:[item]};};
  const hold=async items=>{assert.deepEqual(JSON.parse(fs.readFileSync(file)),items);return {changed:1,release:async()=>log.push(["release"])};};
  const s=createWifiSession({file,call,hold});
  await s.start({});assert.equal(log.length,0);
  await s.start({wifi:true});
  assert.equal(s.pending(),true);
  await createWifiSession({file,call,hold}).restore();
  assert.deepEqual(log.at(-1),["restore",[item]]);
  assert.equal(s.pending(),false);
  const refuse=createWifiSession({file,call,hold:async()=>({changed:0,release:async()=>{}})});
  await refuse.start({wifi:true});
  assert.equal(refuse.pending(),false);assert.match(refuse.notes()[0],/não aceita/);
  const cable=createWifiSession({file,call:async()=>({items:[]}),hold:()=>assert.fail()});
  await cable.start({wifi:true});assert.equal(cable.pending(),false);
});
test("driver só é acusado quando a espera se repete",()=>{
  const row=(driver,maxUs,over1000)=>({driver,maxUs,over1000,over100:0,count:9,totalMs:1});
  assert.equal(driverReport({seconds:15,drivers:[row("ndis.sys",1500,1),row("ntoskrnl.exe",4000,9)]}).level,"ok");
  const bad=driverReport({seconds:15,drivers:[row("nvlddmkm.sys",2500,6),row("estranho.sys",1200,2)]});
  assert.equal(bad.level,"warn");
  assert.deepEqual(bad.guilty.map(d=>d.name),["Placa de vídeo NVIDIA","estranho.sys"]);
  assert.throws(()=>driverReport({drivers:[]}));
});
test("MSI exige compatibilidade, confirmação, administrador e ponto de restauração",async t=>{
  const file=tmp(t),id="PCI\\VEN_10DE&DEV_1\\1",old={id,name:"GPU",support:3,active:"line",value:null},log=[];
  assert.equal(eligible(old),true);
  for (const x of [{active:"msi"},{active:"unknown"},{support:1},{support:0},{value:1}]) assert.equal(eligible({...old,...x}),false);
  let point=false;
  const make=(admin=true)=>createMsi({file,isAdmin:async()=>admin,restorePoint:async()=>({available:point,message:"desativada"}),
    script:async(_n,args)=>{log.push(args.join(" "));return {devices:[old]};}});
  await assert.rejects(make().change({id,action:"on"}),/Confirme/);
  await assert.rejects(make(false).change({id,action:"on",confirmed:true}),/administrador/);
  await assert.rejects(make().change({id,action:"on",confirmed:true}),/nada mudou/);
  assert.equal(fs.existsSync(file),false);
  assert.ok(!log.some(l=>/-Mode on/.test(l)));
  point=true;
  await make().change({id,action:"on",confirmed:true});
  assert.deepEqual(JSON.parse(fs.readFileSync(file)),{[id]:null});
  assert.equal((await make().list()).devices[0].changed,true);
  await make().change({id,action:"restore",confirmed:true});
  assert.equal(log.at(-1),"-Mode restore -Id "+id);
});
test("HAGS guarda o valor original uma vez e respeita o driver",async t=>{
  const file=tmp(t),log=[];
  let state={supported:false,enabled:false,preference:null};
  const h=createHags({file,isAdmin:async()=>true,script:async(_n,a)=>{log.push(a.join(" "));return {ok:true,...state};}});
  await assert.rejects(h.set("apply"),/não aceita/);
  state={supported:true,enabled:true,preference:2};
  await h.set("apply");
  assert.equal(log.at(-1),"-Mode set -Value 1");
  state={supported:true,enabled:false,preference:1};
  await h.set("apply");
  await h.set("revert");
  assert.equal(log.at(-1),"-Mode set -Value 2");
  await assert.rejects(h.set("revert"));
});
test("guias avançados seguem as peças e poupam notebook",()=>{
  const ids=x=>advancedGuides(x).map(g=>g.id).join();
  assert.equal(ids({cpu:"AMD Ryzen 5 5600 6-Core Processor",gpu:"AMD Radeon RX 6600",brand:"amd"}),"xmp,pbo,gpu");
  assert.equal(ids({cpu:"AMD Ryzen 7 5800X3D 8-Core Processor",brand:"nvidia"}),"xmp,x3d,gpu");
  assert.equal(ids({cpu:"AMD Ryzen 7 9800X3D 8-Core Processor",brand:null}),"xmp,pbo,x3d");
  assert.equal(ids({cpu:"13th Gen Intel(R) Core(TM) i7-13700K",brand:"nvidia"}),"xmp,intel,gpu");
  assert.equal(ids({cpu:"12th Gen Intel(R) Core(TM) i5-12400F",brand:"intel",gpu:"Intel(R) UHD Graphics 730"}),"xmp");
  assert.equal(ids({cpu:"13th Gen Intel(R) Core(TM) i7-13700H",brand:"nvidia",laptop:true}),"gpu");
});
test("moderação da rede depende de cabo, velocidade e processador",()=>{
  const wire=mbps=>[{wired:true,mbps}];
  assert.equal(moderationAdvice(wire(1000),16).recommended,true);
  assert.equal(moderationAdvice(wire(1000),8).recommended,false);
  assert.equal(moderationAdvice(wire(2500),16).recommended,false);
  assert.equal(moderationAdvice([{wired:false,mbps:800}],16).recommended,false);
  assert.equal(moderationAdvice([],16),null);
});
test("vigia avisa só o que o painel ligou e voltou atrás",async()=>{
  const {undoneTweaks,buildTasks}=await import("../src/features/dashboard/dashboard.mjs");
  const tweaks=["a","b","c","d","e"].map(id=>({id}));
  const s={a:{status:"not-applied",backup:"valid"},b:{status:"applied",backup:"valid"},c:{status:"not-applied",backup:"missing"},
    d:{status:"not-applied",backup:"valid",manualGameBar:true},e:{status:"unknown",backup:"valid"}};
  assert.deepEqual(undoneTweaks(tweaks,s).map(t=>t.id),["a"]);
  assert.deepEqual(undoneTweaks(tweaks,s,["a"]),[]);
  assert.equal(buildTasks({undone:2}).find(t=>t.id==="undone").title,"2 ajustes voltaram atrás");
});

const run=(name,...args)=>JSON.parse(execFileSync("powershell.exe",["-NoProfile","-NonInteractive","-ExecutionPolicy","Bypass","-File",script(name),...args],{encoding:"utf8",windowsHide:true,timeout:120000,input:""}).trim().split(/\r?\n/).pop());
test("Windows: núcleos de um processo mudam e voltam",windows,async t=>{
  const cpus=await nativeCall(script("memory-priority.ps1"),"topology",[]);
  console.log("núcleos:",JSON.stringify(cpus));
  assert.equal(cpus.length,os.cpus().length);
  const child=spawn("ping.exe",["-t","127.0.0.1"],{stdio:"ignore",windowsHide:true});
  t.after(()=>child.kill());
  await new Promise(r=>setTimeout(r,1000));
  const call=(mode,row)=>nativeCall(script("memory-priority.ps1"),mode,[row]).then(r=>r[0]);
  const count=()=>Number(execFileSync("powershell.exe",["-NoProfile","-Command",`Add-Type -Namespace T -Name C -MemberDefinition '[DllImport("kernel32.dll")] public static extern bool GetProcessDefaultCpuSets(IntPtr h,uint[] i,uint c,out uint n);'; $n=[uint32]0; [void][T.C]::GetProcessDefaultCpuSets((Get-Process -Id ${child.pid}).Handle,$null,0,[ref]$n); $n`],{encoding:"utf8"}).trim());
  let row=await call("inspect",{pid:child.pid,key:"ping"});
  assert.equal(row.state,"read");
  execFileSync("powershell.exe",["-NoProfile","-Command",`$s='[DllImport("kernel32.dll")] public static extern bool SetProcessInformation(IntPtr h,int k,ref uint d,uint s);'; Add-Type -Namespace T -Name P -MemberDefinition $s; $v=[uint32]5; [void][T.P]::SetProcessInformation((Get-Process -Id ${child.pid}).Handle,0,[ref]$v,4)`]);
  row={...await call("inspect",{pid:child.pid,key:"ping"}),sets:[cpus.at(-1).id]};
  assert.equal((await call("apply",row)).state,"changed");
  assert.equal(count(),1);
  assert.equal((await call("undo",row)).state,"changed");
  assert.equal(count(),0);
});
test("Windows: medição de drivers lê eventos reais e acha os nomes",windows,()=>{
  const data=run("driver-latency.ps1","-Seconds","4");
  assert.equal(data.ok,true,data.error);
  console.log("drivers:",JSON.stringify(data.drivers.slice(0,8)));
  assert.ok(data.drivers.length>2);
  assert.ok(data.drivers.some(d=>/^(ntoskrnl|hal|storport|ndis|tcpip|vmbus)/.test(d.driver)));
  assert.ok(data.drivers.every(d=>d.maxUs>=0 && d.maxUs<1e6 && d.count>0));
  assert.equal(driverReport(data).ok,true);
});
test("Windows: MSI lê os dispositivos e o registro vai e volta",windows,t=>{
  const read=()=>run("msi-mode.ps1","-Mode","inspect");
  const data=read();
  assert.equal(data.ok,true,data.error);
  console.log("msi:",JSON.stringify(data.devices));
  const d=data.devices[0];
  if (!d) return t.diagnostic("Sem placa PCI de rede ou vídeo nesta máquina");
  const back=()=>run("msi-mode.ps1","-Mode","restore","-Id",d.id,...(d.value===null?[]:["-Previous",String(d.value)]));
  try { assert.equal(run("msi-mode.ps1","-Mode","on","-Id",d.id).ok,true); assert.equal(read().devices.find(x=>x.id===d.id).value,1); }
  finally { assert.equal(back().ok,true); }
  assert.equal(read().devices.find(x=>x.id===d.id).value,d.value);
});
test("Windows: identificador inventado não toca no registro",windows,()=>{
  assert.equal(run("msi-mode.ps1","-Mode","on","-Id","PCI\\VEN_FFFF&DEV_FFFF\\0").ok,false);
  assert.equal(run("msi-mode.ps1","-Mode","on","-Id","..\\Services\\x").ok,false);
});
test("Windows: HAGS lê o driver, muda a preferência e devolve",windows,()=>{
  const before=run("gpu-scheduling.ps1");
  assert.equal(before.ok,true,before.error);
  console.log("hags:",JSON.stringify(before));
  const back=before.preference?["-Value",String(before.preference)]:[];
  try { assert.equal(run("gpu-scheduling.ps1","-Mode","set","-Value","1").preference,1); }
  finally { assert.equal(run("gpu-scheduling.ps1","-Mode","set",...back).ok,true); }
  assert.equal(run("gpu-scheduling.ps1").preference,before.preference);
});
test("Windows: PC sem Wi-Fi responde lista vazia sem erro",windows,()=>{
  const data=run("wifi-session.ps1","-Mode","inspect");
  assert.equal(data.ok,true,data.error);
  console.log("wifi:",JSON.stringify(data));
  assert.ok(Array.isArray(data.items));
});
