param(
  [ValidateSet('ReadStartup','DisableStartup','RestoreStartup')]
  [string]$Action,
  [string]$RegistryPath,
  [string]$ValueName,
  [string]$DisabledName,
  [string]$ValueData
)

[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$ErrorActionPreference = 'Stop'

$allowedPaths = @(
  'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run',
  'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run'
)
$disabledVault = 'HKCU:\Software\RaulOtimizacao\DisabledStartup'

if ($RegistryPath -notin $allowedPaths) { throw 'Caminho de inicialização não permitido.' }
if ([string]::IsNullOrWhiteSpace($ValueName) -or $ValueName.Length -lt 1 -or $ValueName.Length -gt 160 -or $ValueName -match '[\r\n\0\\]') { throw 'Nome de valor inválido.' }

function Get-StartupRegRaw($regPath, $name) {
  $m = [regex]::Match($regPath, '^(HKCU|HKLM):\\(.*)$')
  if (-not $m.Success) { return $null }
  $hive = if ($m.Groups[1].Value -eq 'HKCU') { [Microsoft.Win32.Registry]::CurrentUser } else { [Microsoft.Win32.Registry]::LocalMachine }
  $subKey = $hive.OpenSubKey($m.Groups[2].Value)
  if (-not $subKey) { return $null }
  try {
    if ($subKey.GetValueNames() -notcontains $name) { return $null }
    $val = $subKey.GetValue($name, $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
    $kind = $subKey.GetValueKind($name).ToString()
    return [PSCustomObject]@{ valueData = [string]$val; valueKind = $kind }
  } finally {
    $subKey.Dispose()
  }
}

if ($Action -eq 'ReadStartup') {
  $property = Get-ItemProperty -LiteralPath $RegistryPath -Name $ValueName -ErrorAction SilentlyContinue
  [PSCustomObject]@{
    ok = $true
    exists = $null -ne $property
    valueData = if ($property) { [string]$property.$ValueName } else { '' }
  } | ConvertTo-Json -Compress
  exit 0
}

if ($Action -eq 'DisableStartup') {
  if ([string]::IsNullOrWhiteSpace($DisabledName)) { throw 'Nome de backup ausente.' }
  if ($DisabledName -notmatch '^__RaulDisabled_[0-9]{8}_[0-9]{6}$') { throw 'Nome de backup inválido.' }

  $rawInfo = Get-StartupRegRaw $RegistryPath $ValueName
  if ($null -eq $rawInfo) { throw 'Entrada de inicialização não encontrada.' }

  if (-not (Test-Path -LiteralPath $disabledVault)) {
    New-Item -Path $disabledVault -Force | Out-Null
  }
  $vaultEntry = @{
    registryPath = $RegistryPath
    valueName    = $ValueName
    valueData    = $rawInfo.valueData
    valueKind    = $rawInfo.valueKind
    disabledAt   = (Get-Date).ToString('o')
  } | ConvertTo-Json -Compress

  Set-ItemProperty -LiteralPath $disabledVault -Name $DisabledName -Value $vaultEntry -Type String -Force -ErrorAction Stop
  Remove-ItemProperty -LiteralPath $RegistryPath -Name $ValueName -ErrorAction Stop

  [PSCustomObject]@{ ok = $true; action = $Action; registryPath = $RegistryPath; valueName = $ValueName; disabledName = $DisabledName } | ConvertTo-Json -Compress
  exit 0
}

if ($Action -eq 'RestoreStartup') {
  if ([string]::IsNullOrWhiteSpace($DisabledName) -or $DisabledName -notmatch '^__RaulDisabled_[0-9]{8}_[0-9]{6}$') { throw 'Nome de backup inválido.' }
  if (Get-ItemProperty -LiteralPath $RegistryPath -Name $ValueName -ErrorAction SilentlyContinue) { throw 'O valor original já existe; restauração interrompida para evitar sobrescrita.' }

  $vaultProp = Get-ItemProperty -LiteralPath $disabledVault -Name $DisabledName -ErrorAction SilentlyContinue
  if ($vaultProp -and $vaultProp.$DisabledName) {
    $parsed = $vaultProp.$DisabledName | ConvertFrom-Json
    $restoreKind = if ($parsed.valueKind -eq 'ExpandString') { 'ExpandString' } else { 'String' }
    Set-ItemProperty -LiteralPath $RegistryPath -Name $ValueName -Value ([string]$parsed.valueData) -Type $restoreKind -Force -ErrorAction Stop
    Remove-ItemProperty -LiteralPath $disabledVault -Name $DisabledName -ErrorAction SilentlyContinue
  } else {
    # Fallback para backups legados que usavam Rename-ItemProperty na própria chave Run
    Rename-ItemProperty -LiteralPath $RegistryPath -Name $DisabledName -NewName $ValueName -ErrorAction Stop
  }

  [PSCustomObject]@{ ok = $true; action = $Action; registryPath = $RegistryPath; valueName = $ValueName } | ConvertTo-Json -Compress
  exit 0
}
