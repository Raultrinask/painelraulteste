param(
  [Parameter(Mandatory=$true)] [string]$ServiceId,
  [Parameter(Mandatory=$true)] [ValidateSet("disabled","manual","automatic")] [string]$State
)

[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
[System.Threading.Thread]::CurrentThread.CurrentCulture = [System.Globalization.CultureInfo]::InvariantCulture

if ($ServiceId -notmatch '^[A-Za-z0-9._-]{1,128}$') {
  Write-Host "[ERRO] Nome de serviço inválido: $ServiceId" -ForegroundColor Red
  exit 1
}

$criticalDenylist = @(
  'RpcSs','DcomLaunch','LSM','Wininit','EventLog','BFE','mpssvc','WinDefend',
  'CryptSvc','Dhcp','Dnscache','nsi','ProfSvc','SamSs','LanmanWorkstation',
  'Power','PlugPlay','BrokerInfrastructure','Schedule','SystemEventsBroker',
  'UserManager','gpsvc','AudioSrv','Winmgmt','TrustedInstaller','StateRepository'
)
if ($criticalDenylist -contains $ServiceId) {
  Write-Host "[ERRO] Serviço crítico do Windows protegido contra alteração: $ServiceId" -ForegroundColor Red
  exit 1
}

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
  Write-Host "[ERRO] Requer Administrador. Execute o painel como Administrador para alterar serviços." -ForegroundColor Red
  exit 2
}

$regPath = "HKLM:\SYSTEM\CurrentControlSet\Services\$ServiceId"
$serviceInstalled = (Test-Path -LiteralPath $regPath) -or ($null -ne (Get-Service -Name $ServiceId -ErrorAction SilentlyContinue))

if (-not $serviceInstalled) {
  Write-Host "[OK] Serviço $ServiceId não está instalado nesta versão do Windows (dispensado)." -ForegroundColor Yellow
  exit 0
}

$scVal = switch ($State) {
  "disabled"  { "disabled" }
  "manual"    { "demand" }
  "automatic" { "auto" }
}

$regVal = switch ($State) {
  "disabled"  { 4 }
  "manual"    { 3 }
  "automatic" { 2 }
}

$psVal = switch ($State) {
  "disabled"  { "Disabled" }
  "manual"    { "Manual" }
  "automatic" { "Automatic" }
}

Write-Host "[INFO] Alterando $ServiceId para $State..."

try {
  & sc.exe config $ServiceId start= $scVal 2>&1 | Out-Null
} catch {}

try {
  Set-ItemProperty -LiteralPath $regPath -Name "Start" -Value $regVal -Force -ErrorAction SilentlyContinue
} catch {}

try {
  Set-Service -Name $ServiceId -StartupType $psVal -ErrorAction SilentlyContinue
} catch {}

if ($State -eq "disabled") {
  try {
    Stop-Service -Name $ServiceId -Force -ErrorAction SilentlyContinue
  } catch {}
} elseif ($State -eq "automatic") {
  try {
    Start-Service -Name $ServiceId -ErrorAction SilentlyContinue
  } catch {}
}

$currentReg = (Get-ItemProperty -LiteralPath $regPath -ErrorAction SilentlyContinue).Start
if ($currentReg -eq $regVal) {
  Write-Host "[OK] Serviço $ServiceId -> $State verificado com sucesso."
  exit 0
}

$cim = Get-CimInstance Win32_Service -Filter "Name='$ServiceId'" -ErrorAction SilentlyContinue
$expectedStartMode = switch ($State) { "automatic" { "Auto" } "manual" { "Manual" } "disabled" { "Disabled" } }
if ($cim -and $cim.StartMode -eq $expectedStartMode) {
  Write-Host "[OK] Serviço $ServiceId verificado via CIM como $expectedStartMode."
  exit 0
}

Write-Host "[ERRO] Não foi possível alterar $ServiceId para $State. Verifique permissões de Administrador." -ForegroundColor Red
exit 1
