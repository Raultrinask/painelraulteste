param(
  [Parameter(Mandatory=$true)] [string]$Tweak,
  [ValidateSet("apply","revert","enableShortcut","resetDefault")] [string]$Action = "apply",
  [string]$SnapshotDir = ""
)

[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
[System.Threading.Thread]::CurrentThread.CurrentCulture = [System.Globalization.CultureInfo]::InvariantCulture
$ErrorActionPreference = "Stop"

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)

if ($Action -eq "enableShortcut" -and $Tweak -ne "disable_gamebar") { throw "Ação inválida." }

$hkcuTweaks = @(
  "dxgi_flip_model", "classic_context_menu", "enable_taskbar_end_task",
  "optimize_keyboard_response", "disable_sticky_keys", "disable_gamebar",
  "disable_gamebar_recording", "disable_advertising_id", "disable_suggested_content",
  "disable_bing_websearch", "disable_lockscreen_ads", "disable_transparency",
  "disable_animations", "visualfx_performance", "disable_usb_selective_suspend",
  "disable_fse", "disable_office_telemetry", "disable_mouse_acceleration"
)

if (-not $isAdmin -and ($hkcuTweaks -notcontains $Tweak)) {
  Write-Host "[ERRO] Este ajuste requer permissão de Administrador. Execute o painel como Administrador." -ForegroundColor Red
  exit 2
}

function Set-Reg($path, $name, $type, $value) {
  $match = [regex]::Match($path, '^(HKCU|HKLM):\\(.*)$')
  if (-not $match.Success) { throw "Caminho de Registro inválido: $path" }

  $hive = if ($match.Groups[1].Value -eq "HKCU") { [Microsoft.Win32.Registry]::CurrentUser } else { [Microsoft.Win32.Registry]::LocalMachine }
  $kind = switch ($type.ToString().ToLowerInvariant()) {
    "dword"        { [Microsoft.Win32.RegistryValueKind]::DWord }
    "qword"        { [Microsoft.Win32.RegistryValueKind]::QWord }
    "string"       { [Microsoft.Win32.RegistryValueKind]::String }
    "expandstring" { [Microsoft.Win32.RegistryValueKind]::ExpandString }
    "multistring"  { [Microsoft.Win32.RegistryValueKind]::MultiString }
    "binary"       { [Microsoft.Win32.RegistryValueKind]::Binary }
    default        { throw "Tipo de Registro não suportado: $type" }
  }

  $valToSet = $value
  $expectedDword = $null
  $expectedQword = $null

  if ($kind -eq [Microsoft.Win32.RegistryValueKind]::DWord) {
    $num = [int64]$value
    if ($num -gt 2147483647) {
      $valToSet = [int32]($num - 4294967296)
    } else {
      $valToSet = [int32]$num
    }
    $expectedDword = [System.BitConverter]::ToUInt32([System.BitConverter]::GetBytes([int32]$valToSet), 0)
  } elseif ($kind -eq [Microsoft.Win32.RegistryValueKind]::QWord) {
    $valToSet = [int64]$value
    $expectedQword = [int64]$valToSet
  } elseif ($kind -eq [Microsoft.Win32.RegistryValueKind]::MultiString) {
    $valToSet = [string[]]@($value)
  } elseif ($kind -eq [Microsoft.Win32.RegistryValueKind]::Binary) {
    if ($value -is [string]) {
      $valToSet = [Convert]::FromBase64String($value)
    } else {
      $valToSet = [byte[]]@($value)
    }
  } else {
    $valToSet = [string]$value
  }

  $key = $null
  try {
    $key = $hive.CreateSubKey($match.Groups[2].Value)
    if (-not $key) { throw "Não foi possível abrir/criar a chave $path" }

    $currentVal = $key.GetValue($name, $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
    if ($null -ne $currentVal -and $key.GetValueKind($name) -eq $kind) {
      if ($kind -eq [Microsoft.Win32.RegistryValueKind]::DWord) {
        $curDword = [System.BitConverter]::ToUInt32([System.BitConverter]::GetBytes([int32]$currentVal), 0)
        if ($curDword -eq $expectedDword) { return }
      } elseif ($kind -eq [Microsoft.Win32.RegistryValueKind]::QWord) {
        if ([int64]$currentVal -eq $expectedQword) { return }
      } elseif ($kind -eq [Microsoft.Win32.RegistryValueKind]::Binary) {
        if ([Convert]::ToBase64String([byte[]]$currentVal) -eq [Convert]::ToBase64String([byte[]]$valToSet)) { return }
      } elseif ($kind -eq [Microsoft.Win32.RegistryValueKind]::MultiString) {
        if (([string]::Join("`0", [string[]]$currentVal)) -eq ([string]::Join("`0", [string[]]$valToSet))) { return }
      } elseif ([string]$currentVal -eq [string]$valToSet) {
        return
      }
    }

    $key.SetValue($name, $valToSet, $kind)
    $actual = $key.GetValue($name, $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
    $actualKind = $key.GetValueKind($name)

    if ($kind -eq [Microsoft.Win32.RegistryValueKind]::DWord) {
      $actualDword = [System.BitConverter]::ToUInt32([System.BitConverter]::GetBytes([int32]$actual), 0)
      if ($actualDword -ne $expectedDword -or $actualKind -ne $kind) {
        throw "A verificação de $path\$name não corresponde ao valor solicitado."
      }
    } elseif ($kind -eq [Microsoft.Win32.RegistryValueKind]::QWord) {
      if ([int64]$actual -ne $expectedQword -or $actualKind -ne $kind) {
        throw "A verificação de $path\$name não corresponde ao valor solicitado."
      }
    } elseif ($kind -eq [Microsoft.Win32.RegistryValueKind]::Binary) {
      if ($actualKind -ne $kind -or [Convert]::ToBase64String([byte[]]$actual) -ne [Convert]::ToBase64String([byte[]]$valToSet)) {
        throw "A verificação de $path\$name não corresponde ao valor solicitado."
      }
    } elseif ($kind -eq [Microsoft.Win32.RegistryValueKind]::MultiString) {
      if ($actualKind -ne $kind -or ([string]::Join("`0", [string[]]$actual)) -ne ([string]::Join("`0", [string[]]$valToSet))) {
        throw "A verificação de $path\$name não corresponde ao valor solicitado."
      }
    } else {
      if ([string]$actual -ne [string]$valToSet -or $actualKind -ne $kind) {
        throw "A verificação de $path\$name não corresponde ao valor solicitado."
      }
    }
  } finally {
    if ($key) { $key.Dispose() }
  }
}

function Remove-Reg($path, $name) {
  if (-not (Test-Path -LiteralPath $path)) { return }
  if ($name -ceq "" -and $Tweak -eq "classic_context_menu") {
    $k = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($path.Substring(6), $true)
    if (!$k) { throw "Não foi possível abrir a chave do menu." }
    try {
      $k.DeleteValue("",$false)
      if ($k.GetValueNames() -contains "") { throw "O Windows manteve o valor do menu." }
    } finally { $k.Dispose() }
    return
  }
  $key = Get-Item -LiteralPath $path -ErrorAction Stop
  if ($key.GetValueNames() -contains $name) {
    Remove-ItemProperty -LiteralPath $path -Name $name -ErrorAction Stop
  }
  if ((Get-Item -LiteralPath $path -ErrorAction Stop).GetValueNames() -contains $name) {
    throw "Não foi possível remover $path\$name"
  }
}

function Get-RegSnapshotEntry($path, $name) {
  $match = [regex]::Match($path, '^(HKCU|HKLM):\\(.*)$')
  if (-not $match.Success) { return @{ path = $path; name = $name; exists = $false } }
  $hive = if ($match.Groups[1].Value -eq "HKCU") { [Microsoft.Win32.Registry]::CurrentUser } else { [Microsoft.Win32.Registry]::LocalMachine }
  $key = $hive.OpenSubKey($match.Groups[2].Value)
  if (-not $key) { return @{ path = $path; name = $name; exists = $false } }
  try {
    if ($key.GetValueNames() -notcontains $name) {
      return @{ path = $path; name = $name; exists = $false }
    }
    $val = $key.GetValue($name, $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
    $kind = $key.GetValueKind($name).ToString()
    if ($kind -eq "Binary" -and $val -is [byte[]]) {
      return @{ path = $path; name = $name; exists = $true; kind = $kind; value = [Convert]::ToBase64String($val); isBase64 = $true }
    }
    return @{ path = $path; name = $name; exists = $true; kind = $kind; value = $val }
  } finally {
    $key.Dispose()
  }
}

function Restore-RegSnapshotEntry($entry) {
  if (-not $entry -or -not $entry.path) { return }
  if (-not $entry.exists) {
    Remove-Reg $entry.path $entry.name
    return
  }
  $supportedKinds = @("DWord", "QWord", "String", "ExpandString", "MultiString", "Binary")
  $typeName = if ($entry.kind -and ($supportedKinds -contains [string]$entry.kind)) { [string]$entry.kind } else { "String" }
  $restoreVal = $entry.value
  if ($typeName -eq "Binary" -and $entry.isBase64 -and $restoreVal -is [string]) {
    $restoreVal = [Convert]::FromBase64String($restoreVal)
  }
  Set-Reg $entry.path $entry.name $typeName $restoreVal
}

function Get-SnapshotFilePath {
  if (-not $SnapshotDir -or -not $SnapshotDir.Trim()) { return $null }
  if (-not (Test-Path -LiteralPath $SnapshotDir)) {
    New-Item -ItemType Directory -Path $SnapshotDir -Force | Out-Null
  }
  $safeId = ($Tweak -replace '[^a-zA-Z0-9_-]', '_')
  return (Join-Path $SnapshotDir "$safeId.snapshot.json")
}

function Save-TweakSnapshot($payload) {
  $file = Get-SnapshotFilePath
  if (-not $file) { throw "Diretório de backup ausente." }
  # Preserva snapshot original anterior à primeira aplicação
  if (Test-Path -LiteralPath $file) {
    $existing = Load-TweakSnapshot
    if (!$existing -or $existing.tweak -ne $Tweak) { throw "Backup anterior inválido. Operação cancelada." }
    if ($payload.registry) {
      Assert-RegistrySnapshot $existing
      foreach ($item in $payload.registry) {
        if (!($existing.registry | Where-Object { $_.path -eq $item.path -and $_.name -eq $item.name })) {
          throw "O conjunto de valores mudou. Restaure o backup anterior antes de reaplicar."
        }
      }
    }
    return
  }
  $temp = "$file.$PID.tmp"
  try {
    $payload | ConvertTo-Json -Depth 6 | Out-File -LiteralPath $temp -Encoding utf8 -ErrorAction Stop
    $check = Get-Content -LiteralPath $temp -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($check.tweak -ne $Tweak) { throw "Falha ao confirmar o backup." }
    if ($payload.registry) { Assert-RegistrySnapshot $check }
    [IO.File]::Move($temp,$file)
  } finally { if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp -Force } }
}

function Load-TweakSnapshot {
  $file = Get-SnapshotFilePath
  if (-not $file -or -not (Test-Path -LiteralPath $file)) { return $null }
  try {
    return (Get-Content -LiteralPath $file -Raw -Encoding UTF8 | ConvertFrom-Json)
  } catch {
    throw "Backup ilegível para $Tweak. Nenhum padrão será presumido."
  }
}

function Remove-TweakSnapshot {
  $file = Get-SnapshotFilePath
  if ($file -and (Test-Path -LiteralPath $file)) {
    Remove-Item -LiteralPath $file -Force -ErrorAction Stop
  }
}

function Assert-RegistrySnapshot($snap) {
  if (!$snap -or $snap.tweak -ne $Tweak -or !$snap.registry) { throw "Backup ausente para $Tweak." }
  foreach ($entry in @($snap.registry)) {
    if ($entry.path -notmatch '^HK(CU|LM):\\[^\\]' -or ([string]::IsNullOrWhiteSpace($entry.name) -and !($Tweak -eq "classic_context_menu" -and $entry.name -ceq "" -and $entry.path -eq "HKCU:\Software\Classes\CLSID\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}\InprocServer32")) -or $entry.exists -isnot [bool] -or
        ($entry.exists -and (!$entry.kind -or $null -eq $entry.value))) {
      throw "Backup antigo incompleto para $Tweak. Use um backup completo anterior. Nada foi restaurado."
    }
  }
}

function Capture-RegistryEntries($pairs) {
  if ($pairs.Count -eq 2 -and $pairs[0] -is [string]) { $pairs = ,$pairs }
  $items = @()
  foreach ($p in $pairs) {
    if ($p -isnot [array] -or $p.Count -ne 2) { throw "Par de Registro inválido em $Tweak." }
    $items += (Get-RegSnapshotEntry $p[0] $p[1])
  }
  Save-TweakSnapshot @{ tweak = $Tweak; capturedAt = (Get-Date).ToString("o"); registry = $items }
}

function Restore-RegistryFromSnapshotOrFallback([scriptblock]$fallback) {
  if ($Action -eq "resetDefault") {
    & $fallback
    Remove-TweakSnapshot
    return
  }
  $snap = Load-TweakSnapshot
  Assert-RegistrySnapshot $snap
  if ($snap -and $snap.registry) {
    foreach ($entry in @($snap.registry)) {
      Restore-RegSnapshotEntry $entry
    }
    Remove-TweakSnapshot
    return
  }
  throw "Não há backup válido para $Tweak."
}

# O driver pode voltar ao padrão após uma atualização. O primeiro backup continua valendo para as mesmas placas.
function Assert-SameAdapters($captured) {
  $previous = Load-TweakSnapshot
  if (!$previous) { return }
  foreach ($item in $captured) {
    $known = @($previous.adapters | Where-Object { if ($_.guid) { $_.guid -eq $item.guid } else { $_.name -eq $item.name } })
    if ($known.Count -ne 1) { throw "A placa de rede ativa mudou desde o backup. Reverta este ajuste antes de ativar de novo." }
  }
}

function Get-TcpInterfacePaths {
  $root = "HKLM:\SYSTEM\CurrentControlSet\Services\Tcpip\Parameters\Interfaces"
  $interfaces = @(Get-ChildItem -LiteralPath $root -ErrorAction Stop)
  if ($interfaces.Count -eq 0) { throw "Nenhuma interface TCP/IP foi encontrada." }
  return @($interfaces | ForEach-Object { Join-Path $root $_.PSChildName })
}

try {
if ($Action -eq "revert" -and $Tweak -notin @("disable_hpet","disable_reserved_storage")) {
  $saved = Load-TweakSnapshot
  if (!$saved -or $saved.tweak -ne $Tweak) { throw "Sem cópia da configuração anterior. Configuração preservada." }
}
switch ($Tweak) {
  "disable_gamebar" {
    if ($Action -eq "enableShortcut") {
      $key = "HKCU:\Software\Microsoft\GameBar"
      $name = "UseNexusForGameBarEnabled"
      if (Load-TweakSnapshot) { throw "Já existe um backup. Atualize a lista e use Reverter." }
      $old = Get-RegSnapshotEntry $key $name
      if (!$old.exists -or $old.kind -ne "DWord" -or $old.value -ne 0) { throw "O estado do atalho mudou. Atualize a lista." }
      Save-TweakSnapshot @{tweak=$Tweak; manualGameBar=$true; capturedAt=(Get-Date).ToString("o"); registry=@($old)}
      Set-Reg $key $name DWord 1
    } elseif ($Action -eq "apply") {
      Capture-RegistryEntries @(@("HKCU:\Software\Microsoft\GameBar", "UseNexusForGameBarEnabled"))
      Set-Reg "HKCU:\Software\Microsoft\GameBar" "UseNexusForGameBarEnabled" DWord 0
    } else {
      Restore-RegistryFromSnapshotOrFallback { Remove-Reg "HKCU:\Software\Microsoft\GameBar" "UseNexusForGameBarEnabled" }
    }
  }
  "disable_gamebar_recording" {
    if ($Action -eq "apply") {
      Capture-RegistryEntries @(@("HKCU:\Software\Microsoft\Windows\CurrentVersion\GameDVR", "AppCaptureEnabled"))
      Set-Reg "HKCU:\Software\Microsoft\Windows\CurrentVersion\GameDVR" "AppCaptureEnabled" DWord 0
    } else {
      Restore-RegistryFromSnapshotOrFallback { Remove-Reg "HKCU:\Software\Microsoft\Windows\CurrentVersion\GameDVR" "AppCaptureEnabled" }
    }
  }
  "disable_telemetry" {
    $pairs = @(
      @("HKLM:\SOFTWARE\Policies\Microsoft\Windows\DataCollection", "AllowTelemetry"),
      @("HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\DataCollection", "AllowTelemetry")
    )
    if ($Action -eq "apply") {
      Capture-RegistryEntries $pairs
      Set-Reg "HKLM:\SOFTWARE\Policies\Microsoft\Windows\DataCollection" "AllowTelemetry" DWord 0
      Set-Reg "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\DataCollection" "AllowTelemetry" DWord 0
    } else {
      Restore-RegistryFromSnapshotOrFallback {
        Remove-Reg "HKLM:\SOFTWARE\Policies\Microsoft\Windows\DataCollection" "AllowTelemetry"
        Remove-Reg "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\DataCollection" "AllowTelemetry"
      }
    }
  }
  "disable_advertising_id" {
    if ($Action -eq "apply") {
      Capture-RegistryEntries @(@("HKCU:\Software\Microsoft\Windows\CurrentVersion\AdvertisingInfo", "Enabled"))
      Set-Reg "HKCU:\Software\Microsoft\Windows\CurrentVersion\AdvertisingInfo" "Enabled" DWord 0
    } else {
      Restore-RegistryFromSnapshotOrFallback { Remove-Reg "HKCU:\Software\Microsoft\Windows\CurrentVersion\AdvertisingInfo" "Enabled" }
    }
  }
  "disable_suggested_content" {
    $pairs = @(
      @("HKCU:\Software\Microsoft\Windows\CurrentVersion\ContentDeliveryManager", "SystemPaneSuggestionsEnabled"),
      @("HKCU:\Software\Microsoft\Windows\CurrentVersion\ContentDeliveryManager", "SilentInstalledAppsEnabled")
    )
    if ($Action -eq "apply") {
      Capture-RegistryEntries $pairs
      Set-Reg "HKCU:\Software\Microsoft\Windows\CurrentVersion\ContentDeliveryManager" "SystemPaneSuggestionsEnabled" DWord 0
      Set-Reg "HKCU:\Software\Microsoft\Windows\CurrentVersion\ContentDeliveryManager" "SilentInstalledAppsEnabled" DWord 0
    } else {
      Restore-RegistryFromSnapshotOrFallback {
        Remove-Reg "HKCU:\Software\Microsoft\Windows\CurrentVersion\ContentDeliveryManager" "SystemPaneSuggestionsEnabled"
        Remove-Reg "HKCU:\Software\Microsoft\Windows\CurrentVersion\ContentDeliveryManager" "SilentInstalledAppsEnabled"
      }
    }
  }
  "disable_bing_websearch" {
    if ($Action -eq "apply") {
      Capture-RegistryEntries @(@("HKCU:\Software\Policies\Microsoft\Windows\Explorer", "DisableSearchBoxSuggestions"))
      Set-Reg "HKCU:\Software\Policies\Microsoft\Windows\Explorer" "DisableSearchBoxSuggestions" DWord 1
    } else {
      Restore-RegistryFromSnapshotOrFallback { Remove-Reg "HKCU:\Software\Policies\Microsoft\Windows\Explorer" "DisableSearchBoxSuggestions" }
    }
  }
  "disable_lockscreen_ads" {
    $pairs = @(
      @("HKCU:\Software\Microsoft\Windows\CurrentVersion\ContentDeliveryManager", "RotatingLockScreenEnabled"),
      @("HKCU:\Software\Microsoft\Windows\CurrentVersion\ContentDeliveryManager", "RotatingLockScreenOverlayEnabled")
    )
    if ($Action -eq "apply") {
      Capture-RegistryEntries $pairs
      Set-Reg "HKCU:\Software\Microsoft\Windows\CurrentVersion\ContentDeliveryManager" "RotatingLockScreenEnabled" DWord 0
      Set-Reg "HKCU:\Software\Microsoft\Windows\CurrentVersion\ContentDeliveryManager" "RotatingLockScreenOverlayEnabled" DWord 0
    } else {
      Restore-RegistryFromSnapshotOrFallback {
        Remove-Reg "HKCU:\Software\Microsoft\Windows\CurrentVersion\ContentDeliveryManager" "RotatingLockScreenEnabled"
        Remove-Reg "HKCU:\Software\Microsoft\Windows\CurrentVersion\ContentDeliveryManager" "RotatingLockScreenOverlayEnabled"
      }
    }
  }
  "disable_transparency" {
    if ($Action -eq "apply") {
      Capture-RegistryEntries @(@("HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize", "EnableTransparency"))
      Set-Reg "HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize" "EnableTransparency" DWord 0
    } else {
      Restore-RegistryFromSnapshotOrFallback { Set-Reg "HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize" "EnableTransparency" DWord 1 }
    }
  }
  "disable_animations" {
    $pairs = @(
      @("HKCU:\Control Panel\Desktop\WindowMetrics", "MinAnimate"),
      @("HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced", "TaskbarAnimations")
    )
    if ($Action -eq "apply") {
      Capture-RegistryEntries $pairs
      Set-Reg "HKCU:\Control Panel\Desktop\WindowMetrics" "MinAnimate" String "0"
      Set-Reg "HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced" "TaskbarAnimations" DWord 0
    } else {
      Restore-RegistryFromSnapshotOrFallback {
        Set-Reg "HKCU:\Control Panel\Desktop\WindowMetrics" "MinAnimate" String "1"
        Set-Reg "HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced" "TaskbarAnimations" DWord 1
      }
    }
  }
  "visualfx_performance" {
    if ($Action -eq "apply") {
      Capture-RegistryEntries @(@("HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\VisualEffects", "VisualFXSetting"))
      Set-Reg "HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\VisualEffects" "VisualFXSetting" DWord 2
    } else {
      Restore-RegistryFromSnapshotOrFallback { Remove-Reg "HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\VisualEffects" "VisualFXSetting" }
    }
  }
  "disable_nagle" {
    $paths = Get-TcpInterfacePaths
    if ($Action -eq "apply") {
      $pairs = @()
      foreach ($p in $paths) {
        $pairs += @(@($p, "TcpAckFrequency"), @($p, "TCPNoDelay"), @($p, "TcpDelAckTicks"))
      }
      Capture-RegistryEntries $pairs
      $successCount = 0
      foreach ($interfacePath in $paths) {
        try {
          Set-Reg $interfacePath "TcpAckFrequency" DWord 1
          Set-Reg $interfacePath "TCPNoDelay" DWord 1
          Set-Reg $interfacePath "TcpDelAckTicks" DWord 0
          $successCount++
        } catch {}
      }
      if ($successCount -eq 0 -and $paths.Count -gt 0) {
        throw "Não foi possível aplicar os ajustes de Nagle nas interfaces TCP/IP."
      }
    } else {
      Restore-RegistryFromSnapshotOrFallback {
        foreach ($interfacePath in $paths) {
          try {
            Remove-Reg $interfacePath "TcpAckFrequency"
            Remove-Reg $interfacePath "TCPNoDelay"
            Remove-Reg $interfacePath "TcpDelAckTicks"
          } catch {}
        }
      }
    }
  }
  "disable_fse" {
    $pairs = @(
      @("HKCU:\System\GameConfigStore", "GameDVR_FSEBehaviorMode"),
      @("HKCU:\System\GameConfigStore", "GameDVR_HonorUserFSEBehaviorMode"),
      @("HKCU:\System\GameConfigStore", "GameDVR_EFSEFeatureFlags")
    )
    if ($Action -eq "apply") {
      Capture-RegistryEntries $pairs
      Set-Reg "HKCU:\System\GameConfigStore" "GameDVR_FSEBehaviorMode" DWord 2
      Set-Reg "HKCU:\System\GameConfigStore" "GameDVR_HonorUserFSEBehaviorMode" DWord 1
      Set-Reg "HKCU:\System\GameConfigStore" "GameDVR_EFSEFeatureFlags" DWord 0
    } else {
      Restore-RegistryFromSnapshotOrFallback {
        Remove-Reg "HKCU:\System\GameConfigStore" "GameDVR_FSEBehaviorMode"
        Remove-Reg "HKCU:\System\GameConfigStore" "GameDVR_HonorUserFSEBehaviorMode"
        Remove-Reg "HKCU:\System\GameConfigStore" "GameDVR_EFSEFeatureFlags"
      }
    }
  }
  "disable_mpo" {
    if ($Action -eq "apply") {
      Capture-RegistryEntries @(@("HKLM:\SOFTWARE\Microsoft\Windows\Dwm", "OverlayTestMode"))
      Set-Reg "HKLM:\SOFTWARE\Microsoft\Windows\Dwm" "OverlayTestMode" DWord 5
    } else {
      Restore-RegistryFromSnapshotOrFallback { Remove-Reg "HKLM:\SOFTWARE\Microsoft\Windows\Dwm" "OverlayTestMode" }
    }
  }
  "disable_hpet" {
    $bcdOutput = & bcdedit.exe /enum "{current}" 2>&1
    if ($LASTEXITCODE -ne 0) { throw "Não foi possível consultar a configuração BCD (código $LASTEXITCODE)." }
    $hasPlatformClock = ([string]::Join("`n", $bcdOutput) -match "(?im)^\s*useplatformclock\s+")
    if ($Action -eq "apply") {
      if ($hasPlatformClock) {
        & bcdedit.exe /deletevalue useplatformclock | Out-Null
        if ($LASTEXITCODE -ne 0) { throw "bcdedit falhou ao remover useplatformclock (código $LASTEXITCODE)." }
      }
      $verifiedBcd = & bcdedit.exe /enum "{current}" 2>&1
      if ($LASTEXITCODE -ne 0 -or ([string]::Join("`n", $verifiedBcd) -match "(?im)^\s*useplatformclock\s+")) {
        throw "useplatformclock continuou configurado após a tentativa de remoção."
      }
    } else {
      # Unidirecional seguro: nunca forçar useplatformclock true
      throw "O temporizador de inicialização não tem reversão automática segura. Nenhum valor de boot foi alterado."
    }
  }
  "system_profile_responsiveness" {
    if ($Action -eq "apply") {
      Capture-RegistryEntries @(@("HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Multimedia\SystemProfile", "SystemResponsiveness"))
      Set-Reg "HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Multimedia\SystemProfile" "SystemResponsiveness" DWord 0
    } else {
      Restore-RegistryFromSnapshotOrFallback {
        Set-Reg "HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Multimedia\SystemProfile" "SystemResponsiveness" DWord 20
      }
    }
  }
  "system_profile_games" {
    $base = "HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Multimedia\SystemProfile\Tasks\Games"
    $pairs = @(
      @($base, "GPU Priority"),
      @($base, "Priority"),
      @($base, "Scheduling Category"),
      @($base, "SFIO Priority")
    )
    if ($Action -eq "apply") {
      Capture-RegistryEntries $pairs
      Set-Reg $base "GPU Priority" DWord 8
      Set-Reg $base "Priority" DWord 6
      Set-Reg $base "Scheduling Category" String "High"
      Set-Reg $base "SFIO Priority" String "High"
    } else {
      Restore-RegistryFromSnapshotOrFallback {
        Set-Reg $base "GPU Priority" DWord 2
        Set-Reg $base "Priority" DWord 2
        Set-Reg $base "Scheduling Category" String "Medium"
        Set-Reg $base "SFIO Priority" String "Normal"
      }
    }
  }
  "disable_office_telemetry" {
    $pairs = @(
      @("HKCU:\Software\Microsoft\Office\16.0\Common\Telemetry", "EnableLogging"),
      @("HKCU:\Software\Microsoft\Office\16.0\Common\Feedback", "Enabled")
    )
    if ($Action -eq "apply") {
      Capture-RegistryEntries $pairs
      Set-Reg "HKCU:\Software\Microsoft\Office\16.0\Common\Telemetry" "EnableLogging" DWord 0
      Set-Reg "HKCU:\Software\Microsoft\Office\16.0\Common\Feedback" "Enabled" DWord 0
    } else {
      Restore-RegistryFromSnapshotOrFallback {
        Remove-Reg "HKCU:\Software\Microsoft\Office\16.0\Common\Telemetry" "EnableLogging"
        Remove-Reg "HKCU:\Software\Microsoft\Office\16.0\Common\Feedback" "Enabled"
      }
    }
  }
  "disable_sysmain" {
    $service = Get-Service -Name SysMain -ErrorAction Stop
    if ($Action -eq "apply") {
      $cim = Get-CimInstance Win32_Service -Filter "Name='SysMain'" -ErrorAction SilentlyContinue
      Save-TweakSnapshot @{ tweak = $Tweak; serviceStartMode = $cim.StartMode; serviceState = $cim.State }
      if ($service.Status -ne "Stopped") { Stop-Service -Name SysMain -Force -ErrorAction Stop; (Get-Service SysMain).WaitForStatus("Stopped", [TimeSpan]::FromSeconds(15)) }
      Set-Service -Name SysMain -StartupType Disabled -ErrorAction Stop
      $verified = Get-CimInstance Win32_Service -Filter "Name='SysMain'" -ErrorAction Stop
      if ($verified.StartMode -ne "Disabled" -or $verified.State -ne "Stopped") { throw "SysMain não ficou desativado." }
    } else {
      $snap = Load-TweakSnapshot
      $targetMode = if ($snap -and $snap.serviceStartMode -eq "Disabled") {
        "Disabled"
      } elseif ($snap -and $snap.serviceStartMode -eq "Manual") {
        "Manual"
      } else {
        "Automatic"
      }
      Set-Service -Name SysMain -StartupType $targetMode -ErrorAction Stop
      if ($targetMode -ne "Disabled" -and (-not $snap -or $snap.serviceState -eq "Running")) {
        Start-Service -Name SysMain -ErrorAction Stop
        (Get-Service SysMain).WaitForStatus("Running", [TimeSpan]::FromSeconds(15))
      }
      Remove-TweakSnapshot
    }
  }
  "disable_wsearch" {
    $service = Get-Service -Name WSearch -ErrorAction Stop
    if ($Action -eq "apply") {
      $cim = Get-CimInstance Win32_Service -Filter "Name='WSearch'" -ErrorAction SilentlyContinue
      Save-TweakSnapshot @{ tweak = $Tweak; serviceStartMode = $cim.StartMode; serviceState = $cim.State }
      if ($service.Status -ne "Stopped") { Stop-Service -Name WSearch -Force -ErrorAction Stop; (Get-Service WSearch).WaitForStatus("Stopped", [TimeSpan]::FromSeconds(15)) }
      Set-Service -Name WSearch -StartupType Manual -ErrorAction Stop
      $verified = Get-CimInstance Win32_Service -Filter "Name='WSearch'" -ErrorAction Stop
      if ($verified.StartMode -ne "Manual" -or $verified.State -ne "Stopped") { throw "Windows Search não ficou parado em inicialização Manual." }
    } else {
      $snap = Load-TweakSnapshot
      $targetMode = if ($snap -and $snap.serviceStartMode -eq "Disabled") {
        "Disabled"
      } elseif ($snap -and $snap.serviceStartMode -eq "Manual") {
        "Manual"
      } else {
        "Automatic"
      }
      if ($targetMode -eq "Disabled" -or $targetMode -eq "Manual") {
        Set-Service -Name WSearch -StartupType $targetMode -ErrorAction Stop
      } else {
        & sc.exe config WSearch start= delayed-auto 2>&1 | Out-Null
        if ($LASTEXITCODE -ne 0) {
          Set-Service -Name WSearch -StartupType Automatic -ErrorAction Stop
        }
      }
      if ($targetMode -ne "Disabled" -and (-not $snap -or $snap.serviceState -eq "Running")) {
        Start-Service -Name WSearch -ErrorAction Stop
        (Get-Service WSearch).WaitForStatus("Running", [TimeSpan]::FromSeconds(15))
      }
      Remove-TweakSnapshot
    }
  }
  "optimize_keyboard_response" {
    $pairs = @(
      @("HKCU:\Control Panel\Keyboard", "KeyboardDelay"),
      @("HKCU:\Control Panel\Keyboard", "KeyboardSpeed")
    )
    if ($Action -eq "apply") {
      Capture-RegistryEntries $pairs
      Set-Reg "HKCU:\Control Panel\Keyboard" "KeyboardDelay" String "0"
      Set-Reg "HKCU:\Control Panel\Keyboard" "KeyboardSpeed" String "31"
    } else {
      Restore-RegistryFromSnapshotOrFallback {
        Set-Reg "HKCU:\Control Panel\Keyboard" "KeyboardDelay" String "1"
        Set-Reg "HKCU:\Control Panel\Keyboard" "KeyboardSpeed" String "31"
      }
    }
  }
  "disable_mouse_acceleration" {
    $mouse = "HKCU:\Control Panel\Mouse"
    if ($Action -eq "apply") {
      Capture-RegistryEntries @(@($mouse, "MouseSpeed"), @($mouse, "MouseThreshold1"), @($mouse, "MouseThreshold2"))
      Set-Reg $mouse "MouseSpeed" String "0"
      Set-Reg $mouse "MouseThreshold1" String "0"
      Set-Reg $mouse "MouseThreshold2" String "0"
    } else {
      Restore-RegistryFromSnapshotOrFallback {
        Set-Reg $mouse "MouseSpeed" String "1"
        Set-Reg $mouse "MouseThreshold1" String "6"
        Set-Reg $mouse "MouseThreshold2" String "10"
      }
    }
    # Aplica na sessão atual, sem precisar sair e entrar de novo.
    $saved = Get-ItemProperty -LiteralPath $mouse
    $values = [int[]]@($saved.MouseThreshold1, $saved.MouseThreshold2, $saved.MouseSpeed)
    Add-Type -Namespace Raul -Name Mouse -MemberDefinition '[DllImport("user32.dll", SetLastError=true)] public static extern bool SystemParametersInfo(uint action, uint param, int[] data, uint flags);'
    if (-not [Raul.Mouse]::SystemParametersInfo(4, 0, $values, 2)) { Write-Host "O novo valor vale a partir do próximo login." }
  }
  "disable_sticky_keys" {
    $pairs = @(
      @("HKCU:\Control Panel\Accessibility\StickyKeys", "Flags"),
      @("HKCU:\Control Panel\Accessibility\ToggleKeys", "Flags"),
      @("HKCU:\Control Panel\Accessibility\Keyboard Response", "Flags")
    )
    if ($Action -eq "apply") {
      Capture-RegistryEntries $pairs
      Set-Reg "HKCU:\Control Panel\Accessibility\StickyKeys" "Flags" String "506"
      Set-Reg "HKCU:\Control Panel\Accessibility\ToggleKeys" "Flags" String "58"
      Set-Reg "HKCU:\Control Panel\Accessibility\Keyboard Response" "Flags" String "122"
    } else {
      Restore-RegistryFromSnapshotOrFallback {
        Set-Reg "HKCU:\Control Panel\Accessibility\StickyKeys" "Flags" String "510"
        Set-Reg "HKCU:\Control Panel\Accessibility\ToggleKeys" "Flags" String "62"
        Set-Reg "HKCU:\Control Panel\Accessibility\Keyboard Response" "Flags" String "126"
      }
    }
  }
  "disable_usb_selective_suspend" {
    $subgroup = "2a737441-1930-4402-8d77-b2bebba308a3"
    $setting = "48e6b7a6-50f5-4782-a5d4-53bb8f07e226"
    function Read-UsbPlan {
      $output = (& powercfg.exe /qh SCHEME_CURRENT $subgroup $setting) | Out-String
      if ($LASTEXITCODE -ne 0) { throw "Plano de energia indisponível." }
      $plan = [regex]::Match($output,'(?i)[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}').Value
      $indices = [regex]::Matches($output,'(?i)0x([0-9a-f]+)')
      if (!$plan -or $indices.Count -lt 2) { throw "O plano não informa os dois valores de suspensão USB." }
      $ac = [Convert]::ToInt32($indices[$indices.Count-2].Groups[1].Value,16)
      $dc = [Convert]::ToInt32($indices[$indices.Count-1].Groups[1].Value,16)
      if ($ac -notin @(0,1) -or $dc -notin @(0,1)) { throw "Plano USB incompatível." }
      return @{tweak=$Tweak;plan=$plan;ac=$ac;dc=$dc}
    }
    $before = Read-UsbPlan
    $saved = Load-TweakSnapshot
    if ($saved -and ($saved.plan -notmatch '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' -or $saved.ac -notin @(0,1) -or $saved.dc -notin @(0,1))) {
      throw "Backup USB incompleto. Nada foi alterado."
    }
    if ($saved -and $saved.plan -ne $before.plan) {
      # O plano de energia foi trocado depois do ajuste: devolve o valor original ao plano antigo.
      $plans = (& powercfg.exe /list) | Out-String
      if ($LASTEXITCODE -ne 0) { throw "Não foi possível consultar os planos de energia. Backup mantido." }
      if ($plans -match [regex]::Escape($saved.plan)) {
        & powercfg.exe /SETACVALUEINDEX $saved.plan $subgroup $setting $saved.ac | Out-Null
        if ($LASTEXITCODE -ne 0) { throw "Falha ao restaurar o plano de energia anterior. Backup mantido." }
        & powercfg.exe /SETDCVALUEINDEX $saved.plan $subgroup $setting $saved.dc | Out-Null
        if ($LASTEXITCODE -ne 0) { throw "Falha ao restaurar o plano de energia anterior. Backup mantido." }
      }
      Remove-TweakSnapshot
      $saved = $null
      if ($Action -eq "revert") { break }
    }
    if ($Action -eq "apply") {
      Save-TweakSnapshot $before
      $ac=0; $dc=0
    } elseif ($Action -eq "resetDefault") {
      $ac=1; $dc=1
    } else {
      $ac=$saved.ac; $dc=$saved.dc
    }
    & powercfg.exe /SETACVALUEINDEX $before.plan $subgroup $setting $ac | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Falha na configuração USB em tomada." }
    & powercfg.exe /SETDCVALUEINDEX $before.plan $subgroup $setting $dc | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Falha na configuração USB em bateria." }
    & powercfg.exe /SETACTIVE $before.plan | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Falha ao atualizar o plano de energia." }
    $after = Read-UsbPlan
    if ($after.plan -ne $before.plan -or $after.ac -ne $ac -or $after.dc -ne $dc) { throw "Alteração USB não confirmada. Backup mantido." }
    if ($Action -eq "revert" -or $Action -eq "resetDefault") { Remove-TweakSnapshot }
  }
  "disable_nic_interrupt_moderation" {
    $keyword = "*InterruptModeration"
    $adapters = @(Get-NetAdapter -ErrorAction SilentlyContinue | Where-Object { $_.Status -eq "Up" })
    if ($Action -eq "apply") {
      $captured = @()
      foreach ($a in $adapters) {
        $prop = Get-NetAdapterAdvancedProperty -Name $a.Name -RegistryKeyword $keyword -ErrorAction SilentlyContinue
        if ($prop) {
          $captured += @{ name = $a.Name; guid = [string]$a.InterfaceGuid; value = @($prop.RegistryValue) }
        }
      }
      if ($captured.Count -eq 0) {
        throw "Nenhum adaptador de rede ativo suporta $keyword."
      }
      Assert-SameAdapters $captured
      Save-TweakSnapshot @{ tweak = $Tweak; adapters = $captured }
      foreach ($entry in $captured) {
        Set-NetAdapterAdvancedProperty -Name $entry.name -RegistryKeyword $keyword -RegistryValue 0 -ErrorAction Stop
        $actual = Get-NetAdapterAdvancedProperty -Name $entry.name -RegistryKeyword $keyword -ErrorAction Stop
        if (($actual.RegistryValue -join ',') -ne '0') { throw "Ajuste de rede não confirmado. Backup mantido." }
      }
    } elseif ($Action -eq "resetDefault") {
      foreach ($a in $adapters) {
        $prop = Get-NetAdapterAdvancedProperty -Name $a.Name -RegistryKeyword $keyword -ErrorAction SilentlyContinue
        if ($prop) {
          Set-NetAdapterAdvancedProperty -Name $a.Name -RegistryKeyword $keyword -RegistryValue 1 -ErrorAction Stop
        }
      }
      Remove-TweakSnapshot
    } else {
      $snap = Load-TweakSnapshot
      if ($snap -and $snap.tweak -eq $Tweak -and $snap.adapters) {
        foreach ($entry in @($snap.adapters)) {
          $match = @(Get-NetAdapter -ErrorAction Stop | Where-Object { if ($entry.guid) { [string]$_.InterfaceGuid -eq $entry.guid } else { $_.Name -eq $entry.name } })
          if ($match.Count -ne 1 -or $null -eq $entry.value) { throw "Adaptador original não confirmado. Backup mantido." }
          Set-NetAdapterAdvancedProperty -Name $match[0].Name -RegistryKeyword $keyword -RegistryValue $entry.value -ErrorAction Stop
          $actual = Get-NetAdapterAdvancedProperty -Name $match[0].Name -RegistryKeyword $keyword -ErrorAction Stop
          if (($actual.RegistryValue -join ',') -ne ($entry.value -join ',')) { throw "Restauração de rede não confirmada. Backup mantido." }
        }
      } else {
        throw "Backup do adaptador ausente. Configuração preservada."
      }
      Remove-TweakSnapshot
    }
  }
  "disable_nic_eee" {
    $keyword = "*EEE"
    $adapters = @(Get-NetAdapter -ErrorAction SilentlyContinue | Where-Object { $_.Status -eq "Up" })
    if ($Action -eq "apply") {
      $captured = @()
      foreach ($a in $adapters) {
        $prop = Get-NetAdapterAdvancedProperty -Name $a.Name -RegistryKeyword $keyword -ErrorAction SilentlyContinue
        if ($prop) {
          $captured += @{ name = $a.Name; guid = [string]$a.InterfaceGuid; value = @($prop.RegistryValue) }
        }
      }
      if ($captured.Count -eq 0) {
        throw "Nenhum adaptador de rede ativo suporta $keyword."
      }
      Assert-SameAdapters $captured
      Save-TweakSnapshot @{ tweak = $Tweak; adapters = $captured }
      foreach ($entry in $captured) {
        Set-NetAdapterAdvancedProperty -Name $entry.name -RegistryKeyword $keyword -RegistryValue 0 -ErrorAction Stop
        $actual = Get-NetAdapterAdvancedProperty -Name $entry.name -RegistryKeyword $keyword -ErrorAction Stop
        if (($actual.RegistryValue -join ',') -ne '0') { throw "Ajuste de rede não confirmado. Backup mantido." }
      }
    } elseif ($Action -eq "resetDefault") {
      foreach ($a in $adapters) {
        $prop = Get-NetAdapterAdvancedProperty -Name $a.Name -RegistryKeyword $keyword -ErrorAction SilentlyContinue
        if ($prop) {
          Set-NetAdapterAdvancedProperty -Name $a.Name -RegistryKeyword $keyword -RegistryValue 1 -ErrorAction Stop
        }
      }
      Remove-TweakSnapshot
    } else {
      $snap = Load-TweakSnapshot
      if ($snap -and $snap.tweak -eq $Tweak -and $snap.adapters) {
        foreach ($entry in @($snap.adapters)) {
          $match = @(Get-NetAdapter -ErrorAction Stop | Where-Object { if ($entry.guid) { [string]$_.InterfaceGuid -eq $entry.guid } else { $_.Name -eq $entry.name } })
          if ($match.Count -ne 1 -or $null -eq $entry.value) { throw "Adaptador original não confirmado. Backup mantido." }
          Set-NetAdapterAdvancedProperty -Name $match[0].Name -RegistryKeyword $keyword -RegistryValue $entry.value -ErrorAction Stop
          $actual = Get-NetAdapterAdvancedProperty -Name $match[0].Name -RegistryKeyword $keyword -ErrorAction Stop
          if (($actual.RegistryValue -join ',') -ne ($entry.value -join ',')) { throw "Restauração de rede não confirmada. Backup mantido." }
        }
      } else {
        throw "Backup do adaptador ausente. Configuração preservada."
      }
      Remove-TweakSnapshot
    }
  }
  "disable_wu_p2p" {
    if ($Action -eq "apply") {
      Capture-RegistryEntries @(@("HKLM:\SOFTWARE\Policies\Microsoft\Windows\DeliveryOptimization", "DODownloadMode"))
      Set-Reg "HKLM:\SOFTWARE\Policies\Microsoft\Windows\DeliveryOptimization" "DODownloadMode" DWord 0
    } else {
      Restore-RegistryFromSnapshotOrFallback { Remove-Reg "HKLM:\SOFTWARE\Policies\Microsoft\Windows\DeliveryOptimization" "DODownloadMode" }
    }
  }
  "classic_context_menu" {
    $k = "HKCU:\Software\Classes\CLSID\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}\InprocServer32"
    if ($Action -eq "apply") {
      Capture-RegistryEntries @(@($k, ""))
      Set-Reg $k "" String ""
    } else {
      Restore-RegistryFromSnapshotOrFallback { Remove-Reg $k "" }
    }
  }
  "enable_taskbar_end_task" {
    $p = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced\TaskbarDeveloperSettings"
    if ($Action -eq "apply") {
      Capture-RegistryEntries @(@($p, "TaskbarEndTask"))
      Set-Reg $p "TaskbarEndTask" DWord 1
    } else {
      Restore-RegistryFromSnapshotOrFallback { Remove-Reg $p "TaskbarEndTask" }
    }
  }
  "disable_windows_ai" {
    $pairs = @(
      @("HKCU:\Software\Policies\Microsoft\Windows\WindowsCopilot", "TurnOffWindowsCopilot"),
      @("HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsCopilot", "TurnOffWindowsCopilot"),
      @("HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsAI", "DisableAIDataAnalysis"),
      @("HKCU:\Software\Microsoft\Windows\CurrentVersion\Policies\Paint", "DisableCocreator")
    )
    if ($Action -eq "apply") {
      Capture-RegistryEntries $pairs
      Set-Reg "HKCU:\Software\Policies\Microsoft\Windows\WindowsCopilot" "TurnOffWindowsCopilot" DWord 1
      Set-Reg "HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsCopilot" "TurnOffWindowsCopilot" DWord 1
      Set-Reg "HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsAI" "DisableAIDataAnalysis" DWord 1
      Set-Reg "HKCU:\Software\Microsoft\Windows\CurrentVersion\Policies\Paint" "DisableCocreator" DWord 1
    } else {
      Restore-RegistryFromSnapshotOrFallback {
        Remove-Reg "HKCU:\Software\Policies\Microsoft\Windows\WindowsCopilot" "TurnOffWindowsCopilot"
        Remove-Reg "HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsCopilot" "TurnOffWindowsCopilot"
        Remove-Reg "HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsAI" "DisableAIDataAnalysis"
        Remove-Reg "HKCU:\Software\Microsoft\Windows\CurrentVersion\Policies\Paint" "DisableCocreator"
      }
    }
  }
  "disable_start_recommendations" {
    $pairs = @(
      @("HKCU:\Software\Policies\Microsoft\Windows\Explorer", "HideRecommendedSection"),
      @("HKLM:\SOFTWARE\Policies\Microsoft\Windows\Explorer", "HideRecommendedSection")
    )
    if ($Action -eq "apply") {
      Capture-RegistryEntries $pairs
      Set-Reg "HKCU:\Software\Policies\Microsoft\Windows\Explorer" "HideRecommendedSection" DWord 1
      Set-Reg "HKLM:\SOFTWARE\Policies\Microsoft\Windows\Explorer" "HideRecommendedSection" DWord 1
    } else {
      Restore-RegistryFromSnapshotOrFallback {
        Remove-Reg "HKCU:\Software\Policies\Microsoft\Windows\Explorer" "HideRecommendedSection"
        Remove-Reg "HKLM:\SOFTWARE\Policies\Microsoft\Windows\Explorer" "HideRecommendedSection"
      }
    }
  }
  "disable_wpbt" {
    if ($Action -eq "apply") {
      Capture-RegistryEntries @(@("HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager", "DisableWpbtExecution"))
      Set-Reg "HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager" "DisableWpbtExecution" DWord 1
    } else {
      Restore-RegistryFromSnapshotOrFallback { Remove-Reg "HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager" "DisableWpbtExecution" }
    }
  }
  "disable_reserved_storage" {
    $mode = if ($Action -eq "apply") { "disable" } else { "enable" }
    $reserve = & "$PSScriptRoot\reserved-storage.ps1" -Operation $mode | ConvertFrom-Json
    if (!$reserve.ok) { throw $reserve.error }
  }
  "dxgi_flip_model" {
    if ([Environment]::OSVersion.Version.Build -lt 22000) { throw "Otimizações para jogos em janela requerem Windows 11." }
    $p = "HKCU:\SOFTWARE\Microsoft\DirectX\UserGpuPreferences"
    $name = "DirectXUserGlobalSettings"
    $entry = Get-RegSnapshotEntry $p $name
    $existing = [string]$entry.value
    $others = @($existing -split ';' | Where-Object { $_ -and $_ -notmatch '^\s*SwapEffectUpgradeEnable=' })
    if ($Action -eq "apply") {
      Save-TweakSnapshot @{ tweak = $Tweak; capturedAt = (Get-Date).ToString("o"); registry = @($entry) }
      $others += "SwapEffectUpgradeEnable=1"
    } elseif ($Action -eq "resetDefault") {
      # Remove apenas SwapEffectUpgradeEnable, preservando Auto HDR e VRR.
    } else {
      # Restaurar apenas esta preferência. Auto HDR e VRR podem ter mudado depois.
      $snap = Load-TweakSnapshot
      $original = @($snap.registry | Where-Object { $_.name -eq $name -and $_.path -eq $p })
      Assert-RegistrySnapshot $snap
      if ($original.Count -ne 1) { throw "Preferência DXGI original não encontrada no backup." }
      if ([string]$original[0].value -match '(?:^|;)\s*SwapEffectUpgradeEnable=([01])(?:;|$)') {
        $others += "SwapEffectUpgradeEnable=$($Matches[1])"
      }
    }
    if ($others.Count) { Set-Reg $p $name String (($others -join ";") + ";") }
    else { Remove-Reg $p $name }
    if ($Action -eq "revert" -or $Action -eq "resetDefault") { Remove-TweakSnapshot }
  }
  "disable_telemetry_tasks" {
    $tasks = @(
      "\Microsoft\Windows\Power Efficiency Diagnostics\AnalyzeSystem",
      "\Microsoft\Windows\DiskDiagnostic\Microsoft-Windows-DiskDiagnosticDataCollector",
      "\Microsoft\Windows\NetTrace\GatherNetworkInfo",
      "\Microsoft\Windows\Device Information\Device",
      "\Microsoft\Windows\Maps\MapsUpdateTask"
    )
    if ($Action -eq "apply") {
      $states = @()
      foreach ($t in $tasks) {
        $tp = ((Split-Path $t) -replace '[\\]+$', '') + "\"
        $tn = Split-Path $t -Leaf
        $existingTask = $null
        try { $existingTask = Get-ScheduledTask -TaskPath $tp -TaskName $tn -ErrorAction Stop } catch {}
        if ($existingTask) {
          $states += @{ path = $tp; name = $tn; state = $existingTask.State.ToString() }
        }
      }
      if (!$states.Count) { throw "Nenhuma tarefa compatível encontrada." }
      Save-TweakSnapshot @{ tweak = $Tweak; tasks = $states }
    } elseif ($Action -eq "resetDefault") {
      $states = @()
      foreach ($t in $tasks) {
        $tp = ((Split-Path $t) -replace '[\\]+$', '') + "\"
        $tn = Split-Path $t -Leaf
        $existingTask = $null
        try { $existingTask = Get-ScheduledTask -TaskPath $tp -TaskName $tn -ErrorAction Stop } catch {}
        if ($existingTask) {
          $states += @{ path = $tp; name = $tn; state = "Ready" }
        }
      }
      if (!$states.Count) { throw "Nenhuma tarefa compatível encontrada." }
    } else {
      $states = @( $saved.tasks )
      if (!$states.Count) { throw "Backup de tarefas incompleto." }
    }
    foreach ($entry in $states) {
      if (($entry.path + $entry.name) -notin $tasks) { throw "Tarefa desconhecida. Backup mantido." }
      $disabled = $Action -eq "apply" -or $entry.state -eq "Disabled"
      if ($disabled) {
        Disable-ScheduledTask -TaskPath $entry.path -TaskName $entry.name -ErrorAction Stop | Out-Null
      } else {
        Enable-ScheduledTask -TaskPath $entry.path -TaskName $entry.name -ErrorAction Stop | Out-Null
      }
      $after = Get-ScheduledTask -TaskPath $entry.path -TaskName $entry.name -ErrorAction Stop
      if (($after.State -eq "Disabled") -ne $disabled) { throw "Tarefa não confirmada. Backup mantido." }
    }
    if ($Action -eq "revert" -or $Action -eq "resetDefault") { Remove-TweakSnapshot }
  }
  "detailed_bsod" {
    if ($Action -eq "apply") {
      Capture-RegistryEntries @(@("HKLM:\SYSTEM\CurrentControlSet\Control\CrashControl", "DisplayParameters"))
      Set-Reg "HKLM:\SYSTEM\CurrentControlSet\Control\CrashControl" "DisplayParameters" DWord 1
    } else {
      Restore-RegistryFromSnapshotOrFallback { Remove-Reg "HKLM:\SYSTEM\CurrentControlSet\Control\CrashControl" "DisplayParameters" }
    }
  }
  "powershell_telemetry_optout" {
    if ($Action -eq "apply") {
      Capture-RegistryEntries @(@("HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\Environment", "POWERSHELL_TELEMETRY_OPTOUT"))
      Set-Reg "HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\Environment" "POWERSHELL_TELEMETRY_OPTOUT" String "1"
    } else {
      Restore-RegistryFromSnapshotOrFallback { Remove-Reg "HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\Environment" "POWERSHELL_TELEMETRY_OPTOUT" }
    }
  }
  "disable_cross_device_sync" {
    $pairs = @(
      @("HKLM:\SOFTWARE\Policies\Microsoft\Windows\System", "EnableCdp"),
      @("HKLM:\SOFTWARE\Policies\Microsoft\Windows\System", "AllowCrossDeviceClipboard")
    )
    if ($Action -eq "apply") {
      Capture-RegistryEntries $pairs
      Set-Reg "HKLM:\SOFTWARE\Policies\Microsoft\Windows\System" "EnableCdp" DWord 0
      Set-Reg "HKLM:\SOFTWARE\Policies\Microsoft\Windows\System" "AllowCrossDeviceClipboard" DWord 0
    } else {
      Restore-RegistryFromSnapshotOrFallback {
        Remove-Reg "HKLM:\SOFTWARE\Policies\Microsoft\Windows\System" "EnableCdp"
        Remove-Reg "HKLM:\SOFTWARE\Policies\Microsoft\Windows\System" "AllowCrossDeviceClipboard"
      }
    }
  }
  default {
    throw "Tweak desconhecido ou removido por política Zero-Placebo: $Tweak"
  }
}
} catch {
  Write-Host "[ERRO] $($_.Exception.Message)" -ForegroundColor Red
  exit 1
}

Write-Host "[OK] Tweak $Tweak ($Action) concluído e verificado." -ForegroundColor Green
exit 0
