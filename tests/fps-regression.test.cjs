const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const test=require("node:test");
const assert=require("node:assert/strict");
const {execFileSync}=require("node:child_process");
const {getPowerShellPath}=require("../src/electron/handlers/_powershell.cjs");
const {createProfiles}=require("../src/electron/handlers/gamePreferences.cjs");
const {validate,backups}=require("../src/electron/handlers/fpsReview.cjs");
const {registerOptimizationHandlers,TWEAKS}=require("../src/electron/handlers/optimization.cjs");
const basic=require("../src/electron/handlers/batchTweaks.json");
function temp(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"fps-test-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}
test("aplicação em lote bloqueia alterações de rede, vídeo e escalonamento antes da execução",async()=>{
  const api={};
  registerOptimizationHandlers({handle:(k,f)=>api[k]=f});
  assert.equal(basic.length,6);
  for (const id of ["disable_hpet","disable_fse","disable_mpo","disable_nagle","disable_nic_interrupt_moderation","system_profile_games","disable_sysmain","disable_usb_selective_suspend","dxgi_flip_model"]) {
    assert.ok(TWEAKS.some(t=>t.id===id));
    assert.ok(!basic.includes(id));
    const res=await api["opt:apply"](null,{ids:[basic[0],id]});
    assert.equal(res.ok,false);
    assert.equal(res.results.length,0);
  }
});
test("mediana de FPS rejeita leituras incompletas e calcula a queda de 300 para 200",async()=>{
  const {compareFps}=await import("../src/features/performance/fpsMath.mjs");
  assert.deepEqual(compareFps("305 300 296","200, 199, 206"),{before:300,after:200,percent:-33.3});
  assert.equal(compareFps("10 20","2 4 6"),null);
  assert.equal(compareFps("0 0 0","1 2 3"),null);
});
test("perfil de GPU restaura mesmo após reiniciar e não sobrescreve alteração externa",async t=>{
  const dir=temp(t),game={id:"cs2",executables:["cs2.exe"]};
  let value="saving", picked=0;
  const make=()=>createProfiles({dir:()=>dir,choose:async()=>{picked++;return "C:\\Jogos\\cs2.exe";},
    gpu:async mode=>({preference:mode==="read"?value:(value=mode)})});
  await make().change(game,"apply");
  assert.equal(value,"performance");
  value="system";
  await assert.rejects(make().change(game,"revert"));
  assert.equal(value,"system");
  value="performance";
  await make().change(game,"revert");
  assert.equal(value,"saving");
  assert.equal(picked,1);
  assert.equal(make().saved(game),false);
});
test("falha de vídeo preserva o backup e evita remover outras propriedades",async t=>{
  const dir=temp(t),g={id:"cs2",executables:["cs2.exe"]};
  const p=createProfiles({dir:()=>dir,choose:async()=>"C:\\cs2.exe",gpu:async()=>({preference:"system"})});
  await assert.rejects(p.change(g,"apply"));
  assert.equal(p.saved(g),true);
  const code=fs.readFileSync(path.resolve("src/electron/handlers/gameProfiles.cjs"),"utf8");
  assert.doesNotMatch(code,/Remove-Item|Set-ItemProperty|DISABLEDXMAXIMIZEDWINDOWEDMODE/);
});
test("perfis antigos exigem jogo, ação e campo conhecidos",()=>{
  const row={exe:"cs2.exe",field:"cpu",action:"pause"};
  assert.ok(validate(row));
  for(const x of [{exe:"javaw.exe"},{exe:"explorer.exe"},{field:"unknown"},{action:"apply"}])assert.ok(!validate({...row,...x}));
});
test("não considera cópia truncada ou ilegível como reversível",t=>{
  const dir=temp(t),id="visualfx_performance";
  fs.writeFileSync(path.join(dir,id+".snapshot.json"),JSON.stringify({tweak:id,registry:[{path:"H",name:"K",exists:false}]}));
  assert.equal(backups(dir)[0].valid,false);
});
test("PowerShell conserva os pares completos, verifica o backup e recusa restauração inválida", {skip:process.platform!=="win32"},t=>{
  const dir=temp(t);
  const ps=String.raw`
  $ErrorActionPreference='Stop'
  $source=Get-Content -LiteralPath 'resources/scripts/optimize.ps1' -Raw -Encoding UTF8
  $start=$source.IndexOf('function Get-SnapshotFilePath')
  $end=$source.IndexOf('function Get-TcpInterfacePaths')
  . ([scriptblock]::Create($source.Substring($start,$end-$start)))
  $SnapshotDir=$env:TEST_FOLDER
  $Tweak='simulado'
  function Get-RegSnapshotEntry($path,$name) {return @{path=$path;name=$name;exists=$false}}
  function Restore-RegSnapshotEntry($entry) { $script:n+=1 }
  $script:n=0
  Capture-RegistryEntries @(@('HKCU:\Teste','Opcao'))
  $s=Load-TweakSnapshot
  if ($s.registry.Count -ne 1 -or $s.registry[0].name -ne 'Opcao' -or $s.registry[0].path -ne 'HKCU:\Teste') {throw 'par truncado'}
  Restore-RegistryFromSnapshotOrFallback {throw 'fallback'}
  if ($script:n -ne 1) {throw 'falha ao restaurar'}
  Capture-RegistryEntries @(@('HKCU:\Teste','A'),@('HKCU:\Teste','B'))
  if ((Load-TweakSnapshot).registry.Count -ne 2) {throw 'lista truncada'}
  $bad=@{tweak=$Tweak;registry=@(@{path='H';name='K';exists=$false})}
  $bad | ConvertTo-Json -Depth 4 | Out-File -LiteralPath (Get-SnapshotFilePath) -Encoding utf8
  $blocked=$false
  try { Restore-RegistryFromSnapshotOrFallback {} } catch { $blocked=$true }
  if (!$blocked -or $script:n -ne 1) {throw 'aceitou backup truncado'}
  Write-Output 'OK'
  `;
  const result=execFileSync(getPowerShellPath(),["-NoProfile","-NonInteractive","-Command",ps],{env:{...process.env,TEST_FOLDER:dir},windowsHide:true,encoding:"utf8"});
  assert.equal(result.trim(),"OK");
});
test("falha no diagnóstico do assistente não vaza o comando PowerShell",async()=>{
  const cp=require("node:child_process");
  const old=cp.execFile;
  const runner=require("../src/electron/handlers/_runner.cjs");
  const admin=runner.checkIsAdmin;
  const file=require.resolve("../src/electron/handlers/systemSecurity.cjs");
  try {
    delete require.cache[file];
    runner.checkIsAdmin=async()=>true;
    cp.execFile=(file,args,opts,cb)=>cb(Object.assign(new Error("PowerShell segredo"),{killed:true}));
    const security=require(file);
    const report=await security.getFullDiagnostic(true);
    assert.equal(report.partial,true);
    assert.doesNotMatch(JSON.stringify(report),/segredo|Get-CimInstance/);
    const audit=await security.getSecurityAudit();
    assert.equal(audit.canProceed,false);
  } finally {delete require.cache[file];cp.execFile=old;runner.checkIsAdmin=admin;}
});

test("teste isolado pausa um valor, guarda os demais e recusa conflitos", {skip:process.platform!=="win32"},t=>{
  const dir=temp(t);
  const ps=String.raw`
  $ErrorActionPreference='Stop'
  $source=Get-Content 'resources/scripts/fps-profile.ps1' -Raw -Encoding UTF8
  $start=$source.IndexOf('$defs=')
  $end=$source.IndexOf('$list=@(')
  $source=$source.Substring($start,$end-$start)
  $source=$source.Substring(0,$source.LastIndexOf('try {'))
  $selector='$key=$hive.OpenSubKey($subkey,$true)'
  if (!$source.Contains($selector)) {throw 'isolamento inválido'}
  $source=$source.Replace($selector,'$key=$script:fake')
  if ($source.Contains('.OpenSubKey(')) {throw 'escopo inválido'}
  . ([scriptblock]::Create($source))
  $script:fake=[pscustomobject]@{props=@{CpuPriorityClass=3;PagePriority=5}}
  $script:fake | Add-Member ScriptMethod GetValue {param($n) $this.props[$n]}
  $script:fake | Add-Member ScriptMethod GetValueNames { @($this.props.Keys) }
  $script:fake | Add-Member ScriptMethod GetValueKind { [Microsoft.Win32.RegistryValueKind]::DWord }
  $script:fake | Add-Member ScriptMethod DeleteValue {param($n) $this.props.Remove($n)}
  $script:fake | Add-Member ScriptMethod SetValue {param($n,$v) $this.props[$n]=$v}
  $script:fake | Add-Member ScriptMethod Dispose {}
  $file=Join-Path $env:TEST_FOLDER 'tmp.json'
  $Mode='pause'
  Change-Value 'cs2.exe' 'cpu' $file @([pscustomobject]@{name='CpuPriorityClass';value=3})
  if ($script:fake.props.CpuPriorityClass -or $script:fake.props.PagePriority -ne 5 -or !(Test-Path $file)) {throw 'pausa incorreta'}
  $Mode='restore'
  $script:fake.props.CpuPriorityClass=6
  $blocked=$false
  try { Change-Value 'cs2.exe' 'cpu' $file @() } catch { $blocked=$true }
  if (!$blocked -or $script:fake.props.CpuPriorityClass -ne 6 -or !(Test-Path $file)) {throw 'conflito ignorado'}
  $script:fake.props.Remove("CpuPriorityClass")
  Change-Value 'cs2.exe' 'cpu' $file @()
  if ($script:fake.props.CpuPriorityClass -ne 3 -or $script:fake.props.PagePriority -ne 5 -or (Test-Path $file)) {throw 'reposição incorreta'}
  Write-Output 'OK'
  `;
  const value=execFileSync(getPowerShellPath(),["-NoProfile","-NonInteractive","-Command",ps],{env:{...process.env,TEST_FOLDER:dir},windowsHide:true,encoding:"utf8"});
  assert.equal(value.trim(),"OK");
});
