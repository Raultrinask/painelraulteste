param(
  [ValidateSet('registry','startup','security','performance','all')]
  [string]$Category = 'all'
)

[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'

function New-Issue {
  param([string]$Id,[string]$Category,[string]$Title,[string]$Path,[string]$Reason,[string]$Risk,[string]$Recommendation,[string]$Action='review-only',[bool]$Fixable=$false,[string]$ValueName='',[string]$ValueData='',[string]$RegistryPath='',[string]$Source='',[string]$Impact='Informativo',[string]$Publisher='')
  [PSCustomObject]@{ id=$Id; category=$Category; title=$Title; path=$Path; reason=$Reason; risk=$Risk; recommendation=$Recommendation; action=$Action; fixable=$Fixable; valueName=$ValueName; valueData=$ValueData; registryPath=$RegistryPath; source=$Source; impact=$Impact; publisher=$Publisher }
}

function Expand-CommandPath {
  param([string]$Command, [switch]$StripIconIndex)
  if ([string]::IsNullOrWhiteSpace($Command)) { return '' }
  $expanded = [Environment]::ExpandEnvironmentVariables($Command.Trim())
  if ($StripIconIndex) {
    $expanded = $expanded -replace ',\s*-?\d+\s*$', ''
  }
  $expanded = $expanded.Trim()
  if ($expanded -match '^"([^"]+)"') { return $Matches[1] }
  # Trata caminhos sem aspas contendo espaços (ex: C:\Program Files\App\app.exe /arg)
  if ($expanded -match '^([A-Za-z]:\\.+?\.(?:exe|msi|bat|cmd|ico|dll))(?:\s|$)') { return $Matches[1] }
  if ($expanded -match '^([^\s]+)') { return $Matches[1].Trim('"') }
  ''
}

function Get-SafeId {
  param([string]$Value)
  $safe = ($Value -replace '[^A-Za-z0-9_-]', '_').Trim('_')
  if ($safe.Length -gt 80) { $safe = $safe.Substring(0,80) }
  $bytes = [Text.Encoding]::UTF8.GetBytes($Value)
  $sha = [Security.Cryptography.SHA256]::Create()
  try {
    $hash = (($sha.ComputeHash($bytes) | ForEach-Object { $_.ToString('x2') }) -join '').Substring(0,12)
  } finally {
    $sha.Dispose()
  }
  ($safe.ToLowerInvariant() + '-' + $hash)
}

function Get-RegistryIssues {
  $items = New-Object System.Collections.Generic.List[object]
  $locations = @('HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*','HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*','HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*')
  foreach ($location in $locations) {
    foreach ($entry in @(Get-ItemProperty -Path $location)) {
      if ([string]::IsNullOrWhiteSpace([string]$entry.DisplayName)) { continue }
      if ($entry.SystemComponent -eq 1 -or $entry.ParentKeyName) { continue }
      $reason = ''
      if ($entry.InstallLocation) {
        $candidate = [Environment]::ExpandEnvironmentVariables([string]$entry.InstallLocation).Trim('"')
        if ($candidate -and -not (Test-Path -LiteralPath $candidate)) { $reason = 'A pasta de instalação informada não existe mais.' }
      }
      if (-not $reason -and $entry.DisplayIcon) {
        $candidate = Expand-CommandPath -Command ([string]$entry.DisplayIcon) -StripIconIndex
        if ($candidate -and [System.IO.Path]::IsPathRooted($candidate) -and -not (Test-Path -LiteralPath $candidate)) { $reason = 'O executável ou ícone associado não foi encontrado.' }
      }
      if (-not $reason -and $entry.UninstallString) {
        $candidate = Expand-CommandPath -Command ([string]$entry.UninstallString)
        if ($candidate -and ($candidate -match '\.(exe|msi)$') -and [System.IO.Path]::IsPathRooted($candidate) -and -not (Test-Path -LiteralPath $candidate)) { $reason = 'O comando de desinstalação aponta para um arquivo inexistente.' }
      }
      if ($reason) {
        $items.Add((New-Issue -Id ('registry-'+(Get-SafeId ($location+'-'+[string]$entry.PSChildName))) -Category 'registry' -Title 'Referência de software possivelmente órfã' -Path ([string]$entry.PSPath) -Reason ("$reason Software: "+[string]$entry.DisplayName) -Risk 'medio' -Recommendation 'Revisão manual. Não remover automaticamente: o software pode usar instalação portátil ou caminho customizado.' -Source 'Uninstall' -Impact 'Revisão necessária'))
      }
    }
  }
  $items.ToArray()
}

function Get-StartupIssues {
  $items = New-Object System.Collections.Generic.List[object]
  $runLocations = @(@{ Path='HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'; Source='HKCU Run' },@{ Path='HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run'; Source='HKLM Run' })
  foreach ($location in $runLocations) {
    $props = Get-ItemProperty -Path $location.Path
    if (-not $props) { continue }
    foreach ($property in $props.PSObject.Properties) {
      if ($property.Name -in @('PSPath','PSParentPath','PSChildName','PSDrive','PSProvider')) { continue }
      $value = [string]$property.Value
      $exe = Expand-CommandPath -Command $value
      if (-not $exe) { continue }
      $publisher = ''
      if (Test-Path -LiteralPath $exe) {
        try { $publisher = [System.Diagnostics.FileVersionInfo]::GetVersionInfo($exe).CompanyName } catch {}
      }
      $id = 'startup-'+(Get-SafeId ($location.Source+'-'+$property.Name))
      if ([System.IO.Path]::IsPathRooted($exe) -and -not (Test-Path -LiteralPath $exe)) {
        $items.Add((New-Issue -Id $id -Category 'startup' -Title ('Inicialização quebrada: '+$property.Name) -Path ($location.Path+'\'+$property.Name) -Reason ('O executável configurado não existe: '+$exe) -Risk 'baixo' -Recommendation 'Desativar a entrada e manter backup para restauração.' -Action 'disable-startup' -Fixable $true -ValueName $property.Name -ValueData $value -RegistryPath $location.Path -Source $location.Source -Impact 'Baixo' -Publisher $publisher))
      }
    }
  }
  $items.ToArray()
}

function Get-SecurityData {
  $items = New-Object System.Collections.Generic.List[object]
  $info = [ordered]@{}
  $uac = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System' -Name EnableLUA -ErrorAction SilentlyContinue
  $info.uac = if ($uac -and $uac.EnableLUA -eq 1) { 'Ativo' } else { 'Desativado' }
  if ($info.uac -eq 'Desativado') { $items.Add((New-Issue -Id 'security-uac' -Category 'security' -Title 'UAC desativado' -Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System' -Reason 'O Controle de Conta de Usuário está desativado.' -Risk 'alto' -Recommendation 'Ative o UAC pelas Configurações do Windows.' -Source 'UAC' -Impact 'Atenção')) }
  try {
    $defender = Get-MpComputerStatus -ErrorAction Stop
    $info.defender = if ($defender.AntivirusEnabled) { 'Ativo' } else { 'Desativado' }
    $info.realTime = if ($defender.RealTimeProtectionEnabled) { 'Ativa' } else { 'Desativada' }
    if (-not $defender.AntivirusEnabled -or -not $defender.RealTimeProtectionEnabled) { $items.Add((New-Issue -Id 'security-defender' -Category 'security' -Title 'Proteção do Defender desativada' -Path 'Windows Defender' -Reason 'A proteção antivírus ou em tempo real não está ativa.' -Risk 'alto' -Recommendation 'Verifique o Windows Security. O painel não altera esta configuração.' -Source 'Windows Defender' -Impact 'Atenção')) }
  } catch { $info.defender='Indisponível'; $info.realTime='Indisponível' }
  try {
    $profiles = @(Get-NetFirewallProfile -ErrorAction Stop); $disabled = @($profiles | Where-Object { -not $_.Enabled }).Count
    $info.firewall = if ($disabled -eq 0 -and $profiles.Count -gt 0) { 'Ativo' } else { 'Atenção' }
    if ($disabled -gt 0) { $items.Add((New-Issue -Id 'security-firewall' -Category 'security' -Title 'Perfil de Firewall desativado' -Path 'Windows Firewall' -Reason ($disabled.ToString()+' perfil(is) de firewall estão desativados.') -Risk 'alto' -Recommendation 'Verifique e reative o firewall pelo Windows Security.' -Source 'Firewall' -Impact 'Atenção')) }
  } catch { $info.firewall='Indisponível' }
  try { $secureBoot = Confirm-SecureBootUEFI -ErrorAction Stop; $info.secureBoot = if ($secureBoot) { 'Ativo' } else { 'Desativado' } } catch { $info.secureBoot='Indisponível' }
  [PSCustomObject]@{ items=$items.ToArray(); info=$info }
}

function Get-PerformanceData {
  $items = New-Object System.Collections.Generic.List[object]
  $info = [ordered]@{}
  $disk = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='$env:SystemDrive'" -ErrorAction SilentlyContinue
  if ($disk) {
    $freeGb=[math]::Round($disk.FreeSpace/1GB,1); $totalGb=[math]::Round($disk.Size/1GB,1); $freePct=if($disk.Size){[math]::Round(($disk.FreeSpace/$disk.Size)*100,1)}else{0}
    $info.systemDrive=$env:SystemDrive; $info.freeGb=$freeGb; $info.totalGb=$totalGb; $info.freePercent=$freePct
    if ($freePct -lt 10) { $items.Add((New-Issue -Id 'performance-disk-space' -Category 'performance' -Title 'Pouco espaço livre' -Path $env:SystemDrive -Reason ("A unidade tem apenas $freePct% livre ($freeGb GB).") -Risk 'medio' -Recommendation 'Libere espaço antes de aplicar otimizações.' -Source 'Logical disk' -Impact 'Atenção')) }
  }
  $activePlan=(powercfg /getactivescheme 2>&1 | Out-String).Trim(); $info.powerPlan=if($activePlan){$activePlan}else{'Indisponível'}
  $processes=@(Get-Process -ErrorAction SilentlyContinue | Sort-Object CPU -Descending | Select-Object -First 5)
  $info.topProcesses=@($processes | ForEach-Object { [PSCustomObject]@{name=$_.ProcessName;pid=$_.Id;cpuSeconds=[math]::Round([double]($_.CPU),1)} })
  [PSCustomObject]@{ items=$items.ToArray(); info=$info }
}

function Get-Result { param([string]$Name,[object[]]$Items,[object]$Info)
  [PSCustomObject]@{ ok=$true; category=$Name; totalIssues=@($Items).Count; items=@($Items); info=$Info; scannedAt=(Get-Date).ToString('o') }
}

$result = switch ($Category) {
  'registry' { Get-Result 'registry' (Get-RegistryIssues) @{} }
  'startup' { $data=Get-StartupIssues; Get-Result 'startup' $data ([ordered]@{total=@($data).Count}) }
  'security' { $data=Get-SecurityData; Get-Result 'security' $data.items $data.info }
  'performance' { $data=Get-PerformanceData; Get-Result 'performance' $data.items $data.info }
  default {
    $all=@(); $all+=Get-RegistryIssues; $all+=Get-StartupIssues; $security=Get-SecurityData; $all+=$security.items; $performance=Get-PerformanceData; $all+=$performance.items
    Get-Result 'all' $all ([ordered]@{security=$security.info;performance=$performance.info})
  }
}

$result | ConvertTo-Json -Compress -Depth 10
