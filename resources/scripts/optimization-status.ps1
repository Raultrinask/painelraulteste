param([string]$OnlyIds = "")

[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$ErrorActionPreference = "Stop"

$ids = @(
  "disable_gamebar", "disable_gamebar_recording", "disable_telemetry",
  "disable_advertising_id", "disable_suggested_content", "disable_bing_websearch",
  "disable_lockscreen_ads", "disable_transparency", "disable_animations", "visualfx_performance",
  "disable_nagle", "disable_fse", "disable_mpo",
  "disable_hpet", "system_profile_responsiveness", "system_profile_games",
  "disable_office_telemetry", "disable_sysmain", "disable_wsearch",
  "optimize_keyboard_response", "disable_sticky_keys", "disable_mouse_acceleration", "disable_usb_selective_suspend",
  "disable_nic_interrupt_moderation", "disable_nic_eee",
  "disable_wu_p2p", "classic_context_menu", "enable_taskbar_end_task",
  "disable_windows_ai", "disable_start_recommendations", "disable_wpbt", "disable_reserved_storage",
  "dxgi_flip_model", "disable_telemetry_tasks", "detailed_bsod", "powershell_telemetry_optout", "disable_cross_device_sync"
)

function Test-RegistryValue($path, $name, $expected, $type) {
  $match = [regex]::Match($path, '^(HKCU|HKLM):\\(.*)$')
  if (-not $match.Success) { throw "Caminho de Registro inválido: $path" }
  $hive = if ($match.Groups[1].Value -eq "HKCU") { [Microsoft.Win32.Registry]::CurrentUser } else { [Microsoft.Win32.Registry]::LocalMachine }
  $key = $hive.OpenSubKey($match.Groups[2].Value)
  if (-not $key) { return $false }
  try {
    if ($key.GetValueNames() -notcontains $name) { return $false }
    $actual = $key.GetValue($name, $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
    $kind = $key.GetValueKind($name)
    $wantedKind = if ($type -eq "DWord") { [Microsoft.Win32.RegistryValueKind]::DWord } else { [Microsoft.Win32.RegistryValueKind]::String }
    if ($kind -ne $wantedKind) { return $false }

    if ($wantedKind -eq [Microsoft.Win32.RegistryValueKind]::DWord) {
      $actualUint = [System.BitConverter]::ToUInt32([System.BitConverter]::GetBytes([int32]$actual), 0)
      $expNum = [int64]$expected
      $expectedUint = if ($expNum -gt 2147483647) {
        [System.BitConverter]::ToUInt32([System.BitConverter]::GetBytes([int32]($expNum - 4294967296)), 0)
      } else {
        [System.BitConverter]::ToUInt32([System.BitConverter]::GetBytes([int32]$expNum), 0)
      }
      return ($actualUint -eq $expectedUint)
    }

    return ([string]$actual -eq [string]$expected)
  } finally { $key.Dispose() }
}

$script:bcdCache = $null
function Get-BcdCurrent {
  if ($null -ne $script:bcdCache) { return $script:bcdCache }
  try {
    $lines = & bcdedit.exe /enum "{current}" 2>&1
    if ($LASTEXITCODE -ne 0) {
      $script:bcdCache = ""
    } else {
      $script:bcdCache = [string]::Join("`n", $lines)
    }
  } catch {
    $script:bcdCache = ""
  }
  return $script:bcdCache
}

function Test-PowerCfgZero($text) {
  if (-not $text) { return $false }
  $hexMatches = [regex]::Matches($text, ':\s*0x([0-9a-fA-F]+)\b')
  if ($hexMatches.Count -ge 2) {
    $acHex = $hexMatches[$hexMatches.Count - 2].Groups[1].Value
    $dcHex = $hexMatches[$hexMatches.Count - 1].Groups[1].Value
    return ([Convert]::ToInt64($acHex, 16) -eq 0) -and ([Convert]::ToInt64($dcHex, 16) -eq 0)
  }
  return ($text -match '(?im)(Current AC Power Setting Index|Correntes Alternadas Atuais|Índice de Configuração de Energia CA Atual)[^:\r\n]*:\s*0x0+0\b')
}

function Get-TweakStatus($id) {
  switch ($id) {
    "disable_gamebar" { return $(if (Test-RegistryValue "HKCU:\Software\Microsoft\GameBar" "UseNexusForGameBarEnabled" 0 "DWord") { "applied" } else { "not-applied" }) }
    "disable_gamebar_recording" { return $(if (Test-RegistryValue "HKCU:\Software\Microsoft\Windows\CurrentVersion\GameDVR" "AppCaptureEnabled" 0 "DWord") { "applied" } else { "not-applied" }) }
    "disable_telemetry" { return $(if ((Test-RegistryValue "HKLM:\SOFTWARE\Policies\Microsoft\Windows\DataCollection" "AllowTelemetry" 0 "DWord") -and (Test-RegistryValue "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\DataCollection" "AllowTelemetry" 0 "DWord")) { "applied" } else { "not-applied" }) }
    "disable_advertising_id" { return $(if (Test-RegistryValue "HKCU:\Software\Microsoft\Windows\CurrentVersion\AdvertisingInfo" "Enabled" 0 "DWord") { "applied" } else { "not-applied" }) }
    "disable_suggested_content" { return $(if ((Test-RegistryValue "HKCU:\Software\Microsoft\Windows\CurrentVersion\ContentDeliveryManager" "SystemPaneSuggestionsEnabled" 0 "DWord") -and (Test-RegistryValue "HKCU:\Software\Microsoft\Windows\CurrentVersion\ContentDeliveryManager" "SilentInstalledAppsEnabled" 0 "DWord")) { "applied" } else { "not-applied" }) }
    "disable_bing_websearch" { return $(if (Test-RegistryValue "HKCU:\Software\Policies\Microsoft\Windows\Explorer" "DisableSearchBoxSuggestions" 1 "DWord") { "applied" } else { "not-applied" }) }
    "disable_lockscreen_ads" { return $(if ((Test-RegistryValue "HKCU:\Software\Microsoft\Windows\CurrentVersion\ContentDeliveryManager" "RotatingLockScreenEnabled" 0 "DWord") -and (Test-RegistryValue "HKCU:\Software\Microsoft\Windows\CurrentVersion\ContentDeliveryManager" "RotatingLockScreenOverlayEnabled" 0 "DWord")) { "applied" } else { "not-applied" }) }
    "disable_transparency" { return $(if (Test-RegistryValue "HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize" "EnableTransparency" 0 "DWord") { "applied" } else { "not-applied" }) }
    "disable_animations" { return $(if ((Test-RegistryValue "HKCU:\Control Panel\Desktop\WindowMetrics" "MinAnimate" "0" "String") -and (Test-RegistryValue "HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced" "TaskbarAnimations" 0 "DWord")) { "applied" } else { "not-applied" }) }
    "visualfx_performance" { return $(if (Test-RegistryValue "HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\VisualEffects" "VisualFXSetting" 2 "DWord") { "applied" } else { "not-applied" }) }
    "disable_fse" { return $(if ((Test-RegistryValue "HKCU:\System\GameConfigStore" "GameDVR_FSEBehaviorMode" 2 "DWord") -and (Test-RegistryValue "HKCU:\System\GameConfigStore" "GameDVR_HonorUserFSEBehaviorMode" 1 "DWord") -and (Test-RegistryValue "HKCU:\System\GameConfigStore" "GameDVR_EFSEFeatureFlags" 0 "DWord")) { "applied" } else { "not-applied" }) }
    "disable_mpo" { return $(if (Test-RegistryValue "HKLM:\SOFTWARE\Microsoft\Windows\Dwm" "OverlayTestMode" 5 "DWord") { "applied" } else { "not-applied" }) }
    "system_profile_responsiveness" { return $(if (Test-RegistryValue "HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Multimedia\SystemProfile" "SystemResponsiveness" 0 "DWord") { "applied" } else { "not-applied" }) }
    "system_profile_games" { return $(if ((Test-RegistryValue "HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Multimedia\SystemProfile\Tasks\Games" "GPU Priority" 8 "DWord") -and (Test-RegistryValue "HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Multimedia\SystemProfile\Tasks\Games" "Priority" 6 "DWord") -and (Test-RegistryValue "HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Multimedia\SystemProfile\Tasks\Games" "Scheduling Category" "High" "String") -and (Test-RegistryValue "HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Multimedia\SystemProfile\Tasks\Games" "SFIO Priority" "High" "String")) { "applied" } else { "not-applied" }) }
    "disable_office_telemetry" { return $(if ((Test-RegistryValue "HKCU:\Software\Microsoft\Office\16.0\Common\Telemetry" "EnableLogging" 0 "DWord") -and (Test-RegistryValue "HKCU:\Software\Microsoft\Office\16.0\Common\Feedback" "Enabled" 0 "DWord")) { "applied" } else { "not-applied" }) }
    "disable_nagle" {
      $root = "HKLM:\SYSTEM\CurrentControlSet\Services\Tcpip\Parameters\Interfaces"
      $interfaces = @(Get-ChildItem -LiteralPath $root -ErrorAction SilentlyContinue)
      if (-not $interfaces.Count) { return "not-applied" }
      $hasConfigured = $false
      foreach ($interface in $interfaces) {
        $path = Join-Path $root $interface.PSChildName
        $isConfigured = (Test-RegistryValue $path "TcpAckFrequency" 1 "DWord") -and (Test-RegistryValue $path "TCPNoDelay" 1 "DWord") -and (Test-RegistryValue $path "TcpDelAckTicks" 0 "DWord")
        $props = Get-ItemProperty -LiteralPath $path -ErrorAction SilentlyContinue
        $hasIp = $props.DhcpIPAddress -or $props.IPAddress
        if ($hasIp) {
          if (-not $isConfigured) { return "not-applied" }
          $hasConfigured = $true
        } elseif ($isConfigured) {
          $hasConfigured = $true
        }
      }
      return $(if ($hasConfigured) { "applied" } else { "not-applied" })
    }
    "disable_hpet" {
      $bcd = Get-BcdCurrent
      if (-not $bcd) { throw "Abra o painel como administrador para conferir o temporizador de inicialização." }
      return $(if ($bcd -notmatch "(?im)^\s*useplatformclock\s+(Yes|Sim|1|True)\b") { "applied" } else { "not-applied" })
    }
    "disable_sysmain" {
      return $(if (Test-RegistryValue "HKLM:\SYSTEM\CurrentControlSet\Services\SysMain" "Start" 4 "DWord") { "applied" } else { "not-applied" })
    }
    "disable_wsearch" {
      $ok = (Test-RegistryValue "HKLM:\SYSTEM\CurrentControlSet\Services\WSearch" "Start" 3 "DWord") -or (Test-RegistryValue "HKLM:\SYSTEM\CurrentControlSet\Services\WSearch" "Start" 4 "DWord")
      return $(if ($ok) { "applied" } else { "not-applied" })
    }
    "optimize_keyboard_response" {
      $ok = (Test-RegistryValue "HKCU:\Control Panel\Keyboard" "KeyboardDelay" "0" "String") -and (Test-RegistryValue "HKCU:\Control Panel\Keyboard" "KeyboardSpeed" "31" "String")
      return $(if ($ok) { "applied" } else { "not-applied" })
    }
    "disable_mouse_acceleration" {
      $mouse = "HKCU:\Control Panel\Mouse"
      $ok = (Test-RegistryValue $mouse "MouseSpeed" "0" "String") -and (Test-RegistryValue $mouse "MouseThreshold1" "0" "String") -and (Test-RegistryValue $mouse "MouseThreshold2" "0" "String")
      return $(if ($ok) { "applied" } else { "not-applied" })
    }
    "disable_sticky_keys" {
      $s1 = Test-RegistryValue "HKCU:\Control Panel\Accessibility\StickyKeys" "Flags" "506" "String"
      $s2 = Test-RegistryValue "HKCU:\Control Panel\Accessibility\ToggleKeys" "Flags" "58" "String"
      $s3 = Test-RegistryValue "HKCU:\Control Panel\Accessibility\Keyboard Response" "Flags" "122" "String"
      return $(if ($s1 -and $s2 -and $s3) { "applied" } else { "not-applied" })
    }
    "disable_usb_selective_suspend" {
      try {
        $policy = (& powercfg.exe /qh SCHEME_CURRENT 2a737441-1930-4402-8d77-b2bebba308a3 48e6b7a6-50f5-4782-a5d4-53bb8f07e226 2>$null) | Out-String
        if ($LASTEXITCODE -ne 0 -or $policy -notmatch '0x[0-9a-f]+') { return "unknown" }
        return $(if (Test-PowerCfgZero $policy) { "applied" } else { "not-applied" })
      } catch {
        return "unknown"
      }
    }
    "disable_nic_interrupt_moderation" {
      $upNames = @(Get-NetAdapter -ErrorAction SilentlyContinue | Where-Object { $_.Status -eq "Up" } | Select-Object -ExpandProperty Name)
      if ($upNames.Count -eq 0) { return "unsupported" }
      $props = @(Get-NetAdapterAdvancedProperty -Name $upNames -ErrorAction SilentlyContinue | Where-Object { $_.RegistryKeyword -eq "*InterruptModeration" })
      if ($props.Count -eq 0) { return "unsupported" }
      $allZero = $true
      foreach ($item in $props) {
        if (@($item.RegistryValue)[0] -ne "0") { $allZero = $false; break }
      }
      return $(if ($allZero) { "applied" } else { "not-applied" })
    }
    "disable_nic_eee" {
      $upNames = @(Get-NetAdapter -ErrorAction SilentlyContinue | Where-Object { $_.Status -eq "Up" } | Select-Object -ExpandProperty Name)
      if ($upNames.Count -eq 0) { return "unsupported" }
      $props = @(Get-NetAdapterAdvancedProperty -Name $upNames -ErrorAction SilentlyContinue | Where-Object { $_.RegistryKeyword -eq "*EEE" })
      if ($props.Count -eq 0) { return "unsupported" }
      $allZero = $true
      foreach ($item in $props) {
        if (@($item.RegistryValue)[0] -ne "0") { $allZero = $false; break }
      }
      return $(if ($allZero) { "applied" } else { "not-applied" })
    }
    "disable_wu_p2p" {
      return $(if (Test-RegistryValue "HKLM:\SOFTWARE\Policies\Microsoft\Windows\DeliveryOptimization" "DODownloadMode" 0 "DWord") { "applied" } else { "not-applied" })
    }
    "classic_context_menu" {
      return $(if (Test-RegistryValue "HKCU:\Software\Classes\CLSID\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}\InprocServer32" "" "" "String") { "applied" } else { "not-applied" })
    }
    "enable_taskbar_end_task" {
      return $(if (Test-RegistryValue "HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced\TaskbarDeveloperSettings" "TaskbarEndTask" 1 "DWord") { "applied" } else { "not-applied" })
    }
    "disable_windows_ai" {
      $c1 = Test-RegistryValue "HKCU:\Software\Policies\Microsoft\Windows\WindowsCopilot" "TurnOffWindowsCopilot" 1 "DWord"
      $c2 = Test-RegistryValue "HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsCopilot" "TurnOffWindowsCopilot" 1 "DWord"
      $c3 = Test-RegistryValue "HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsAI" "DisableAIDataAnalysis" 1 "DWord"
      $c4 = Test-RegistryValue "HKCU:\Software\Microsoft\Windows\CurrentVersion\Policies\Paint" "DisableCocreator" 1 "DWord"
      return $(if ($c1 -and $c2 -and $c3 -and $c4) { "applied" } else { "not-applied" })
    }
    "disable_start_recommendations" {
      $r1 = Test-RegistryValue "HKCU:\Software\Policies\Microsoft\Windows\Explorer" "HideRecommendedSection" 1 "DWord"
      $r2 = Test-RegistryValue "HKLM:\SOFTWARE\Policies\Microsoft\Windows\Explorer" "HideRecommendedSection" 1 "DWord"
      return $(if ($r1 -and $r2) { "applied" } else { "not-applied" })
    }
    "disable_wpbt" {
      return $(if (Test-RegistryValue "HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager" "DisableWpbtExecution" 1 "DWord") { "applied" } else { "not-applied" })
    }
    "disable_reserved_storage" {
      $reserve = & "$PSScriptRoot\reserved-storage.ps1" -Operation status | ConvertFrom-Json
      if (!$reserve.ok) { throw $reserve.error }
      return $(if ($reserve.enabled) { "not-applied" } else { "applied" })
    }
    "dxgi_flip_model" {
      $val = [string](Get-ItemProperty -LiteralPath "HKCU:\SOFTWARE\Microsoft\DirectX\UserGpuPreferences" -Name "DirectXUserGlobalSettings" -ErrorAction SilentlyContinue).DirectXUserGlobalSettings
      return $(if ($val -match '(?:^|;)\s*SwapEffectUpgradeEnable=1(?:;|$)') { "applied" } else { "not-applied" })
    }
    "disable_telemetry_tasks" {
      $tasks = @(
        @("\Microsoft\Windows\Power Efficiency Diagnostics\", "AnalyzeSystem"),
        @("\Microsoft\Windows\DiskDiagnostic\", "Microsoft-Windows-DiskDiagnosticDataCollector"),
        @("\Microsoft\Windows\NetTrace\", "GatherNetworkInfo"),
        @("\Microsoft\Windows\Device Information\", "Device"),
        @("\Microsoft\Windows\Maps\", "MapsUpdateTask")
      )
      $foundCount = 0
      foreach ($entry in $tasks) {
        try {
          $st = Get-ScheduledTask -TaskPath $entry[0] -TaskName $entry[1] -ErrorAction Stop
          $foundCount++
          if ($st.State -ne "Disabled") { return "not-applied" }
        } catch {}
      }
      return $(if ($foundCount -gt 0) { "applied" } else { "not-applied" })
    }
    "detailed_bsod" {
      return $(if (Test-RegistryValue "HKLM:\SYSTEM\CurrentControlSet\Control\CrashControl" "DisplayParameters" 1 "DWord") { "applied" } else { "not-applied" })
    }
    "powershell_telemetry_optout" {
      return $(if (Test-RegistryValue "HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\Environment" "POWERSHELL_TELEMETRY_OPTOUT" "1" "String") { "applied" } else { "not-applied" })
    }
    "disable_cross_device_sync" {
      $x1 = Test-RegistryValue "HKLM:\SOFTWARE\Policies\Microsoft\Windows\System" "EnableCdp" 0 "DWord"
      $x2 = Test-RegistryValue "HKLM:\SOFTWARE\Policies\Microsoft\Windows\System" "AllowCrossDeviceClipboard" 0 "DWord"
      return $(if ($x1 -and $x2) { "applied" } else { "not-applied" })
    }
    default { return "unknown" }
  }
}

if ($OnlyIds) { $ids = @($ids | Where-Object { $_ -in ($OnlyIds -split ",") }) }
$checks = foreach ($id in $ids) {
  try {
    $st = Get-TweakStatus $id
    [pscustomobject]@{ id = $id; status = $st; message = "" }
  } catch {
    [pscustomobject]@{ id = $id; status = "unknown"; message = $_.Exception.Message }
  }
}

@{ ok = $true; checks = @($checks) } | ConvertTo-Json -Compress -Depth 4
