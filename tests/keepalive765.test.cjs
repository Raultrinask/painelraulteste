const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const {execFileSync}=require("node:child_process");
const {getPowerShellPath}=require("../src/electron/handlers/_powershell.cjs");
const {TWEAKS}=require("../src/electron/handlers/optimization.cjs");
const {validSnapshot,inspectBackup}=require("../src/electron/handlers/tweakSnapshots.cjs");
const root=path.resolve(__dirname,"..");
const skip=process.platform!=="win32";
// Executa o corpo real de optimize.ps1 com powercfg e placas de rede simulados.
const load=String.raw`
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$source=(Get-Content resources/scripts/optimize.ps1 -Raw -Encoding UTF8).Replace([string][char]13,'')
$SnapshotDir=$env:SNAPSHOT_TEST
$first=$source.IndexOf('function Get-SnapshotFilePath')
$switch=$source.IndexOf('try {'+[char]10+'if ($Action -eq "revert"')
if($first -lt 0 -or $switch -lt 0){throw 'blocos de teste ausentes'}
. ([scriptblock]::Create($source.Substring($first,$switch-$first)))
$body=[scriptblock]::Create($source.Substring($switch).Replace('exit 1','throw').Replace('exit 0','return'))
`;
function run(t,script){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"raul-765-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return {dir,out:execFileSync(getPowerShellPath(),["-NoProfile","-NonInteractive","-Command",load+script],
    {cwd:root,env:{...process.env,SNAPSHOT_TEST:dir},windowsHide:true,timeout:30000,encoding:"utf8"})};
}
const A="10101010-0000-4000-8000-000000000001", B="10101010-0000-4000-8000-000000000002";
const usb=String.raw`
$A='${A}'; $B='${B}'
$script:plans=@{$A=@(1,1);$B=@(1,1)}; $script:current=$A
function powercfg.exe {
  $global:LASTEXITCODE=0
  switch ($args[0]) {
    '/qh' { $v=$script:plans[$script:current]; return "GUID: $script:current","AC: 0x0000000$($v[0])","DC: 0x0000000$($v[1])" }
    '/list' { return @($script:plans.Keys) }
    '/SETACVALUEINDEX' { $script:plans[$args[1]][0]=[int]$args[4] }
    '/SETDCVALUEINDEX' { $script:plans[$args[1]][1]=[int]$args[4] }
  }
}
if ((Get-Command powercfg.exe).CommandType -ne 'Function') {throw 'simulação ausente'}
$Tweak='disable_usb_selective_suspend'
$Action='apply'; & $body | Out-Null
if (($script:plans[$A] -join ',') -ne '0,0') {throw 'aplicação inicial'}
$script:current=$B
`;
test("suspensão USB acompanha a troca do plano de energia e devolve o plano antigo",{skip},t=>{
  run(t,usb+String.raw`
  & $body | Out-Null
  if (($script:plans[$A] -join ',') -ne '1,1') {throw 'plano antigo não restaurado'}
  if (($script:plans[$B] -join ',') -ne '0,0') {throw 'plano atual sem ajuste'}
  if ((Load-TweakSnapshot).plan -ne $B) {throw 'backup do plano atual'}
  `);
});
test("reverter USB após trocar de plano não fica bloqueado nem altera o plano atual",{skip},t=>{
  run(t,usb+String.raw`
  $Action='revert'; & $body | Out-Null
  if (($script:plans[$A] -join ',') -ne '1,1' -or ($script:plans[$B] -join ',') -ne '1,1') {throw 'reversão'}
  if (Load-TweakSnapshot) {throw 'backup restante'}
  `);
});
for (const tweak of ["disable_nic_interrupt_moderation","disable_nic_eee"]) {
  test(tweak+" pode ser reaplicado após o driver voltar ao padrão, mantendo o primeiro backup",{skip},t=>{
    const {dir}=run(t,String.raw`
    $script:value='3'; $script:guid='{aaa}'
    function Get-NetAdapter { [pscustomobject]@{Name='Ethernet';Status='Up';InterfaceGuid=$script:guid} }
    function Get-NetAdapterAdvancedProperty { [pscustomobject]@{RegistryValue=@($script:value)} }
    function Set-NetAdapterAdvancedProperty { param($Name,$RegistryKeyword,$RegistryValue) $script:value=[string]$RegistryValue }
    $Tweak='${tweak}'; $Action='apply'
    & $body | Out-Null
    $script:value='1'
    & $body | Out-Null
    if ($script:value -ne '0') {throw 'não reaplicou'}
    if ((@((Load-TweakSnapshot).adapters)[0].value -join ',') -ne '3') {throw 'backup original perdido'}
    $script:value='1'; $script:guid='{bbb}'; $blocked=$false
    try { & $body | Out-Null } catch { $blocked=$true }
    if (!$blocked -or $script:value -ne '1') {throw 'aceitou outra placa'}
    `);
    assert.equal(inspectBackup(dir,tweak).backup,"valid");
  });
}
test("aviso de tela cheia não anuncia conflito fixo e aponta para o ajuste sobreposto",()=>{
  const fse=TWEAKS.find(t=>t.id==="disable_fse");
  assert.doesNotMatch(fse.warning,/conflito/i);
  assert.ok(TWEAKS.some(t=>t.id===fse.overlapsWith));
  assert.equal(validSnapshot("disable_fse",{}),false);
});
