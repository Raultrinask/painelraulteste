const {test,after}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"), path=require("node:path"), {pathToFileURL}=require("node:url");
const {execFileSync}=require("node:child_process");
const root=path.join(__dirname,"..");
const read=p=>fs.readFileSync(path.join(root,p),"utf8");
const windows={skip:process.platform!=="win32"};
after(()=>require("../src/electron/handlers/_psWorker.cjs").disposePsWorker());

let copy=0;
async function reads(invoke) {
  global.window={api:{invoke}};
  return import(pathToFileURL(path.join(root,"src/lib/panelReads.mjs")).href+"?t="+(++copy));
}

test("as leituras adiantadas rodam no máximo duas por vez e servem a aba sem nova consulta",async()=>{
  let running=0,peak=0; const calls=[];
  const m=await reads(async key=>{calls.push(key);peak=Math.max(peak,++running);await new Promise(r=>setTimeout(r,5));running--;return {ok:true,key};});
  await m.warmPanelReads();
  assert.equal(peak,2);
  assert.equal(calls[0],"uninstaller:scan");
  assert.equal(new Set(calls).size,calls.length);
  const before=calls.length;
  assert.equal((await m.panelRead("uninstaller:scan")).key,"uninstaller:scan");
  assert.equal(calls.length,before);
  assert.equal(m.peekPanelRead("drivers:scan").key,"drivers:scan");
});

test("uma leitura adiantada que falha não atrapalha as outras e sair da conta interrompe a fila",async()=>{
  const calls=[];
  const m=await reads(async key=>{calls.push(key);if(key==="uninstaller:scan")throw Error("falhou");return {ok:true};});
  await m.warmPanelReads();
  assert.ok(calls.includes("software:scan"));
  assert.equal(m.peekPanelRead("uninstaller:scan"),null);
  const later=[]; let release;
  const n=await reads(key=>{later.push(key);return new Promise(r=>{(release??=[]).push(r);});});
  const task=n.warmPanelReads();
  await new Promise(r=>setImmediate(r));
  n.clearPanelReads();
  release.forEach(r=>r({ok:true}));
  await task;
  assert.equal(later.length,2);
});

test("enquanto uma aba espera uma leitura, a fila adiantada não começa outra",async()=>{
  const calls=[],release={};
  const m=await reads(key=>{calls.push(key);return new Promise(r=>{release[key]=()=>r({ok:true});});});
  const tick=()=>new Promise(r=>setTimeout(r,2));
  const mine=m.panelRead("hardware:info");
  const warm=m.warmPanelReads();
  await tick();
  assert.deepEqual(calls,["hardware:info"]);
  release["hardware:info"]();
  await mine; await tick();
  assert.equal(calls.length,3);
  while (Object.keys(release).length) { for (const k of Object.keys(release)) {release[k]();delete release[k];} await tick(); }
  await warm;
  assert.ok(calls.includes("software:scan"));
});

test("a lista de programas não espera pelos discos",()=>{
  const page=read("src/pages/ProgramUninstaller.jsx");
  assert.doesNotMatch(page,/Promise\.all\(/);
  assert.doesNotMatch(page,/await panelRead\("disk:list"/);
});

test("telas de abertura de aba têm limite de 3 segundos e a do programa fica entre 3 e 5",async()=>{
  const max=Number(read("src/components/TabLoading.jsx").match(/TAB_LOADING_MAX = (\d+)/)[1]);
  assert.ok(max<=3000);
  assert.match(read("src/hooks/useTabReady.js"),/timeoutMs = TAB_LOADING_MAX/);
  const app=read("src/App.jsx");
  assert.match(app,/SPLASH_MIN = 3000;/);
  assert.match(app,/SPLASH_MAX = 5000;/);
  for (const page of ["Apps","Benchmark","BiosOptimization","Debloater","Drivers","GameProfiles","ProgramUninstaller","ServicesPage","SoftwareUpdater","WindowsComponents"])
    assert.match(read(`src/pages/${page}.jsx`),/<TabLoading[^>]*?\sheading="/,page);
});

test("consulta que estoura o tempo não é repetida na fila",windows,async()=>{
  const {runPersistentPs}=require("../src/electron/handlers/_psWorker.cjs");
  await runPersistentPs("1",20000);
  const t=Date.now();
  await assert.rejects(runPersistentPs("Start-Sleep 30",2000),/timeout/);
  assert.ok(Date.now()-t<3500);
  assert.equal((await runPersistentPs("'ok'",20000)).stdout.trim(),"ok");
});

test("os discos saem iguais aos do WMI, sem depender dele",windows,async()=>{
  const handlers=new Map();
  require("../src/electron/handlers/disk.cjs").registerDiskHandlers({handle:(c,f)=>handlers.set(c,f)});
  const list=await handlers.get("disk:list")(null,{force:true});
  const ps=require("../src/electron/handlers/_powershell.cjs").getPowerShellPath();
  const wmi=JSON.parse(execFileSync(ps,["-NoProfile","-Command","ConvertTo-Json -Compress -InputObject @(Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | Select-Object DeviceID,VolumeName,@{n='SizeGB';e={[math]::Round($_.Size/1GB,1)}})"],{encoding:"utf8"}));
  assert.deepEqual(list.map(d=>[d.DeviceID,d.VolumeName||"",d.SizeGB]),wmi.map(d=>[d.DeviceID,d.VolumeName||"",d.SizeGB]));
  assert.ok(list.find(d=>d.DeviceID==="C:").FreeGB>0);
  assert.doesNotMatch(read("src/electron/handlers/disk.cjs"),/Win32_LogicalDisk/);
});

test("a leitura rápida do registro acha os mesmos programas do provedor do PowerShell",windows,()=>{
  const ps=require("../src/electron/handlers/_powershell.cjs").getPowerShellPath();
  const base="HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\RaulTeste772";
  const add=(k,n,t,v)=>execFileSync("reg.exe",["add",k,"/v",n,"/t",t,"/d",v,"/f"]);
  try {
    add(base,"DisplayName","REG_SZ","Programa de Teste 772");
    add(base,"InstallLocation","REG_EXPAND_SZ","%SystemRoot%\\Teste772");
    add(base,"EstimatedSize","REG_DWORD","2048");
    add(base+"b","DisplayName","REG_SZ","Oculto 772");
    add(base+"b","SystemComponent","REG_DWORD","1");
    const list=JSON.parse(execFileSync(ps,["-NoProfile","-ExecutionPolicy","Bypass","-File",path.join(root,"resources/scripts/scan-uninstaller.ps1")],{encoding:"utf8",maxBuffer:1e7}));
    const mine=list.find(p=>p.name==="Programa de Teste 772");
    assert.equal(mine.size,2048);
    assert.equal(mine.key,"HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\RaulTeste772");
    assert.equal(mine.installLocation.toLowerCase(),(process.env.SystemRoot+"\\Teste772").toLowerCase());
    assert.ok(!list.some(p=>p.name==="Oculto 772"));
    const old=JSON.parse(execFileSync(ps,["-NoProfile","-Command",String.raw`[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
      $r=Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*','HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*','HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' -EA SilentlyContinue |
        Where-Object { $_.DisplayName -and $_.SystemComponent -ne 1 -and -not $_.ParentKeyName } | ForEach-Object { "$($_.DisplayName)".Trim()+'|'+"$($_.DisplayVersion)".Trim() }
      ConvertTo-Json -Compress -InputObject @($r | Sort-Object -Unique)`],{encoding:"utf8",maxBuffer:1e7}));
    const key=s=>s.toLowerCase();
    assert.deepEqual([...new Set(list.map(p=>key(p.name+"|"+p.version)))].sort(),[...new Set(old.map(key))].sort());
  } finally {
    for (const k of [base,base+"b"]) try{execFileSync("reg.exe",["delete",k,"/f"],{stdio:"ignore"});}catch{}
  }
});
