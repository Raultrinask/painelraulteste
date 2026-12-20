const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const {execFileSync}=require("node:child_process");
const {expected,withBackup,inspectBackup}=require("../src/electron/handlers/tweakSnapshots.cjs");
const {getPowerShellPath}=require("../src/electron/handlers/_powershell.cjs");
function temp(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"raul-761-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}
const id="disable_gamebar";
test("estado ativo não comprova origem, backup vazio ou incompleto não permite reversão",t=>{
  const dir=temp(t), row={id,status:"applied"};
  assert.equal(withBackup(dir,row).canRestore,false);
  const file=path.join(dir,id+".snapshot.json");
  for(const raw of ["{}", "{",JSON.stringify({tweak:id,registry:[{path:"H",name:"K",exists:false}]})]){
    fs.writeFileSync(file,raw);
    assert.equal(withBackup(dir,row).backup,"invalid");
    assert.equal(withBackup(dir,row).canRestore,false);
  }
  assert.equal(withBackup(dir,{id:"disable_hpet",status:"applied"}).canRestore,false);
  assert.equal(withBackup(dir,{id:"disable_reserved_storage",status:"applied"}).canRestore,true);
});
test("aplicar, verificar e restaurar os ajustes de registro sem tocar no Windows",t=>{
  const dir=temp(t);
  const script=String.raw`
  $ErrorActionPreference='Stop'
  $source=(Get-Content resources/scripts/optimize.ps1 -Raw -Encoding UTF8).Replace([string][char]13,'')
  $SnapshotDir=$env:SNAPSHOT_TEST
  $isAdmin=$true
  $first=$source.IndexOf('function Restore-RegSnapshotEntry')
  $switch=$source.IndexOf('try {'+[char]10+'if ($Action -eq "revert"')
  if($first -lt 0 -or $switch -lt 0){throw 'blocos de teste ausentes'}
  . ([scriptblock]::Create($source.Substring($first,$switch-$first)))
  $body=[scriptblock]::Create($source.Substring($switch).Replace('exit 1','throw').Replace('exit 0','return'))
  $status=Get-Content resources/scripts/optimization-status.ps1 -Raw -Encoding UTF8
  $start=$status.IndexOf('function Get-TweakStatus')
  $end=$status.IndexOf('if ($OnlyIds)')
  . ([scriptblock]::Create($status.Substring($start,$end-$start)))
  $fake=@{}
  function Get-RegSnapshotEntry($path,$name){
    if($fake.ContainsKey("$path|$name")) {return $fake["$path|$name"]}
    return @{path=$path;name=$name;exists=$false}
  }
  function Set-Reg($path,$name,$type,$value){$fake["$path|$name"]=@{path=$path;name=$name;exists=$true;kind=$type;value=$value}}
  function Remove-Reg($path,$name){$fake.Remove("$path|$name")}
  function Test-RegistryValue($path,$name,$expected,$type) {
    $e=Get-RegSnapshotEntry $path $name
    return $e.exists -and $e.kind -eq $type -and $e.value -eq $expected
  }
  $Tweak='disable_gamebar'
  $game='HKCU:\Software\Microsoft\GameBar'
  Set-Reg $game 'UseNexusForGameBarEnabled' DWord 0
  $Action='enableShortcut'
  & $body
  if (!(Load-TweakSnapshot).manualGameBar -or (Get-TweakStatus $Tweak) -ne 'not-applied'){throw 'atalho'}
  $Action='revert'
  & $body
  if ((Get-TweakStatus $Tweak) -ne 'applied' -or (Load-TweakSnapshot)){throw 'desfazer atalho'}
  $fake.Clear()
  foreach($Tweak in $env:TEST_IDS.Split(',')){
    $Action='apply'
    & $body
    if ((Get-TweakStatus $Tweak) -ne 'applied'){throw "estado: $Tweak"}
    Copy-Item -LiteralPath (Get-SnapshotFilePath) -Destination "$SnapshotDir\$Tweak.copy"
    $Action='revert'
    & $body
    if ($fake.Count -or (Load-TweakSnapshot)){throw "reversao: $Tweak"}
  }
`;
  const ids=Object.keys(expected).filter(id=>id!=="dxgi_flip_model");
  execFileSync(getPowerShellPath(),["-NoProfile","-NonInteractive","-Command",script],{
    cwd:path.resolve(__dirname,".."),env:{...process.env,SNAPSHOT_TEST:dir,TEST_IDS:ids.join(",")},timeout:30000
  });
  for(const key of ids){
    fs.renameSync(path.join(dir,key+".copy"),path.join(dir,key+".snapshot.json"));
    assert.equal(inspectBackup(dir,key).backup,"valid",key);
  }
});
test("IPC rejeita reversão sem cópia e detecta sucesso falso do executável", async t=>{
  const dir=temp(t),before=process.env.APPDATA;
  process.env.APPDATA=dir;
  const runner=require("../src/electron/handlers/_runner.cjs");
  const file=require.resolve("../src/electron/handlers/optimization.cjs");
  const original=runner.runPowerShell, cached=require.cache[file];
  t.after(()=>{runner.runPowerShell=original;delete require.cache[file];if(cached)require.cache[file]=cached;
    if(before===undefined)delete process.env.APPDATA;else process.env.APPDATA=before;});
  delete require.cache[file];
  const calls=[];
  runner.runPowerShell=(name,args)=>{
    calls.push([name,args]);
    return {promise:Promise.resolve({ok:true,code:0,stdout:JSON.stringify({ok:true,checks:[{id,status:"not-applied"}]})})};
  };
  const api={};
  require(file).registerOptimizationHandlers({handle:(k,f)=>api[k]=f});
  const result=await api["opt:revert"](null,{ids:[id]});
  assert.equal(result.ok,false);
  assert.match(result.error,/Sem backup/);
  assert.equal(calls.length,0);
  const activation=await api["opt:apply"](null,{ids:[id]});
  assert.equal(activation.ok,false);
  assert.equal(activation.results[0].check.status,"not-applied");
  assert.deepEqual(calls[1],["optimization-status.ps1",["-OnlyIds",id]]);
});
