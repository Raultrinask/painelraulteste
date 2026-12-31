param(
  [Parameter(Mandatory=$true)] [string]$Task,
  [string]$Level = "leve",
  [string]$Category = "sistema"
)

[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
[System.Threading.Thread]::CurrentThread.CurrentCulture = [System.Globalization.CultureInfo]::InvariantCulture
$ErrorActionPreference = "SilentlyContinue"
$ConfirmPreference = 'None'
$ProgressPreference = 'SilentlyContinue'

$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
$isAdmin = $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
$adminRequiredTasks = @("temp_windows", "windows_update", "event_logs", "delivery_optim", "dism_cleanup", "trim_volume")

if ($Task -ne "scan" -and ($adminRequiredTasks -contains $Task) -and -not $isAdmin) {
  Write-Host "[ERRO] A tarefa '$Task' requer privilégios de Administrador." -ForegroundColor Red
  exit 2
}

$script:hardDeadline = (Get-Date).AddMinutes(4)

function Has-Time {
  return (Get-Date) -lt $script:hardDeadline
}

function Test-IsReparsePoint([System.IO.FileSystemInfo]$item) {
  if (-not $item) { return $false }
  return (($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0)
}

function Get-SafeTreeFiles {
  param([string]$RootPath)
  $collected = New-Object System.Collections.Generic.List[System.IO.FileInfo]
  if ([string]::IsNullOrWhiteSpace($RootPath) -or -not (Test-Path -LiteralPath $RootPath)) { return $collected }
  try {
    $rootItem = Get-Item -LiteralPath $RootPath -Force -ErrorAction Stop
    if (Test-IsReparsePoint $rootItem) { return $collected }
  } catch { return $collected }

  $queue = New-Object System.Collections.Generic.Queue[string]
  $queue.Enqueue($RootPath)

  while ($queue.Count -gt 0 -and (Has-Time)) {
    $dir = $queue.Dequeue()
    try {
      foreach ($entry in (Get-ChildItem -LiteralPath $dir -Force -ErrorAction SilentlyContinue)) {
        if (Test-IsReparsePoint $entry) { continue }
        if ($entry.PSIsContainer) {
          $queue.Enqueue($entry.FullName)
        } else {
          $collected.Add($entry)
        }
      }
    } catch {}
  }
  return $collected
}

function Get-SafeTreeDirs {
  param([string]$RootPath)
  $collected = New-Object System.Collections.Generic.List[string]
  if ([string]::IsNullOrWhiteSpace($RootPath) -or -not (Test-Path -LiteralPath $RootPath)) { return $collected }
  try {
    $rootItem = Get-Item -LiteralPath $RootPath -Force -ErrorAction Stop
    if (Test-IsReparsePoint $rootItem) { return $collected }
  } catch { return $collected }

  $queue = New-Object System.Collections.Generic.Queue[string]
  $queue.Enqueue($RootPath)

  while ($queue.Count -gt 0 -and (Has-Time)) {
    $dir = $queue.Dequeue()
    try {
      foreach ($entry in (Get-ChildItem -LiteralPath $dir -Directory -Force -ErrorAction SilentlyContinue)) {
        if (Test-IsReparsePoint $entry) { continue }
        $collected.Add($entry.FullName)
        $queue.Enqueue($entry.FullName)
      }
    } catch {}
  }
  return $collected
}

function Safe-Clean-Folder {
  param(
    [string]$Path,
    [string]$Label = ""
  )
  if (-not (Has-Time)) {
    Write-Host "[!] Tempo limite atingido ao limpar ${Label}."
    return
  }
  if ([string]::IsNullOrWhiteSpace($Path) -or -not (Test-Path -LiteralPath $Path)) { return }

  try {
    $rootItem = Get-Item -LiteralPath $Path -Force -ErrorAction Stop
    if (Test-IsReparsePoint $rootItem) {
      Write-Host "[AVISO] ${Label}: ignorado por segurança (junção/symlink detectado)."
      return
    }
  } catch { return }

  $files = Get-SafeTreeFiles -RootPath $Path
  $beforeCount = $files.Count
  if ($beforeCount -eq 0) {
    Write-Host "[INFO] ${Label}: Pasta já estava limpa."
    return
  }

  $deleted = 0
  $locked = 0
  foreach ($f in $files) {
    if (-not (Has-Time)) { break }
    try {
      Remove-Item -LiteralPath $f.FullName -Force -Confirm:$false -ErrorAction Stop
      $deleted++
    } catch {
      $locked++
    }
  }

  # Remove subdiretórios vazios (não reparse points) bottom-up via BFS seguro
  try {
    $dirs = Get-SafeTreeDirs -RootPath $Path | Sort-Object { $_.Length } -Descending
    foreach ($dirPath in $dirs) {
      if (-not (Has-Time)) { break }
      $children = @(Get-ChildItem -LiteralPath $dirPath -Force -ErrorAction SilentlyContinue)
      if ($children.Count -eq 0) {
        Remove-Item -LiteralPath $dirPath -Force -Confirm:$false -ErrorAction SilentlyContinue
      }
    }
  } catch {}

  if ($deleted -gt 0) {
    Write-Host "[OK] ${Label}: $deleted arquivo(s) removido(s) com sucesso."
  }
  if ($locked -gt 0) {
    Write-Host "[AVISO] ${Label}: $locked arquivo(s) em uso preservado(s) com segurança."
  }
}

function Get-DirectoryStats {
  param([string]$Path, [string]$Label, [string]$TaskId = "")
  if (-not (Test-Path -LiteralPath $Path)) { return $null }
  $files = Get-SafeTreeFiles -RootPath $Path
  if ($files.Count -eq 0) { return $null }
  [int64]$bytes = 0
  foreach ($file in $files) { $bytes += [int64]$file.Length }
  [PSCustomObject]@{
    id        = if ($TaskId) { $TaskId } else { $Path }
    taskId    = $TaskId
    label     = $Label
    path      = $Path
    sizeBytes = $bytes
    fileCount = $files.Count
  }
}

function Get-SteamCachePath {
  try {
    $reg = Get-ItemProperty -LiteralPath "HKCU:\Software\Valve\Steam" -ErrorAction SilentlyContinue
    if ($reg -and $reg.SteamPath) {
      return (Join-Path $reg.SteamPath "appcache\httpcache")
    }
  } catch {}
  return $null
}

function Get-CategoryScan {
  param([string]$Cat)
  $results = New-Object System.Collections.Generic.List[object]

  switch ($Cat.ToLowerInvariant()) {
    "sistema" {
      $targets = @(
        @{ Path = "$env:LOCALAPPDATA\Temp"; Label = "Temp do usuário (%TEMP%)"; Task = "temp_user" },
        @{ Path = "C:\Windows\Temp"; Label = "Temp do Windows"; Task = "temp_windows" },
        @{ Path = "$env:LOCALAPPDATA\Microsoft\Windows\WER"; Label = "Relatórios de erros"; Task = "error_reports" },
        @{ Path = "C:\Windows\SoftwareDistribution\Download"; Label = "Windows Update (Downloads)"; Task = "windows_update" },
        @{ Path = "C:\Windows\Logs\CBS"; Label = "Logs do Windows (CBS)"; Task = "event_logs" }
      )
    }
    "navegadores" {
      $targets = @()
      foreach ($p in @(Resolve-Path "$env:LOCALAPPDATA\Google\Chrome\User Data\*\Cache","$env:LOCALAPPDATA\Google\Chrome\User Data\*\Code Cache" -ErrorAction SilentlyContinue)) {
        $targets += @{ Path = $p.Path; Label = "Google Chrome — Cache"; Task = "browser_chrome_cache" }
      }
      foreach ($p in @(Resolve-Path "$env:LOCALAPPDATA\Microsoft\Edge\User Data\*\Cache","$env:LOCALAPPDATA\Microsoft\Edge\User Data\*\Code Cache" -ErrorAction SilentlyContinue)) {
        $targets += @{ Path = $p.Path; Label = "Microsoft Edge — Cache"; Task = "browser_edge_cache" }
      }
      foreach ($p in @(Resolve-Path "$env:LOCALAPPDATA\Mozilla\Firefox\Profiles\*\cache2" -ErrorAction SilentlyContinue)) {
        $targets += @{ Path = $p.Path; Label = "Firefox — Cache"; Task = "browser_firefox_cache" }
      }
    }
    "aplicativos" {
      $targets = @(
        @{ Path = "$env:APPDATA\discord\Cache"; Label = "Discord — Cache"; Task = "app_discord_cache" },
        @{ Path = "$env:APPDATA\discord\Code Cache"; Label = "Discord — Code Cache"; Task = "app_discord_cache" }
      )
      foreach ($p in @(Resolve-Path "$env:LOCALAPPDATA\EpicGamesLauncher\Saved\webcache*","$env:LOCALAPPDATA\EpicGamesLauncher\Saved\webcache" -ErrorAction SilentlyContinue)) {
        $targets += @{ Path = $p.Path; Label = "Epic Games Launcher — Web Cache"; Task = "app_epic_cache" }
      }
      $targets += @{ Path = "$env:LOCALAPPDATA\Steam\htmlcache"; Label = "Steam — HTML Cache"; Task = "app_steam_cache" }
      $steamReg = Get-SteamCachePath
      if ($steamReg) { $targets += @{ Path = $steamReg; Label = "Steam — HTTP Cache"; Task = "app_steam_cache" } }
    }
    "troubleshooting" {
      $targets = @(
        @{ Path = "$env:LOCALAPPDATA\D3DSCache"; Label = "DirectX Shader Cache"; Task = "gpu_cache" },
        @{ Path = "$env:LOCALAPPDATA\NVIDIA\DXCache"; Label = "NVIDIA DXCache"; Task = "gpu_cache" },
        @{ Path = "$env:LOCALAPPDATA\NVIDIA\GLCache"; Label = "NVIDIA GLCache"; Task = "gpu_cache" },
        @{ Path = "$env:LOCALAPPDATA\AMD\DxcCache"; Label = "AMD DxcCache"; Task = "gpu_cache" }
      )
    }
    "lixeira" {
      try {
        $recycle = Get-SafeTreeFiles -RootPath "C:\$Recycle.Bin"
        [int64]$bytes = 0
        foreach ($file in $recycle) { $bytes += [int64]$file.Length }
        if ($recycle.Count -gt 0) {
          $results.Add([PSCustomObject]@{
            id = "recycle_bin"; taskId = "recycle_bin"; label = "Lixeira"; path = "C:\$Recycle.Bin"; sizeBytes = $bytes; fileCount = $recycle.Count
          })
        }
      } catch {}
      return $results
    }
    default { return $results }
  }

  foreach ($target in $targets) {
    if (-not (Has-Time)) { break }
    $item = Get-DirectoryStats -Path $target.Path -Label $target.Label -TaskId $target.Task
    if ($item) { $results.Add($item) }
  }
  return $results
}

if ($Task -eq "scan") {
  $started = Get-Date
  $scanItems = @(Get-CategoryScan -Cat $Category)
  [int64]$totalBytes = 0
  $totalItems = 0
  foreach ($item in $scanItems) {
    $totalBytes += [int64]$item.sizeBytes
    $totalItems += [int]$item.fileCount
  }
  [PSCustomObject]@{
    ok = $true
    category = $Category
    level = $Level
    totalItems = $totalItems
    totalBytes = $totalBytes
    durationMs = [int]((Get-Date) - $started).TotalMilliseconds
    items = @($scanItems)
  } | ConvertTo-Json -Depth 6 -Compress
  exit 0
}

switch ($Task) {
  "temp_user" {
    Safe-Clean-Folder "$env:LOCALAPPDATA\Temp" "Temp do Usuário (%TEMP%)"
    Write-Host "[OK] Temp de usuário finalizado."
  }

  "temp_windows" {
    Safe-Clean-Folder "C:\Windows\Temp" "Temp do Windows"
    Write-Host "[OK] Temp Windows finalizado."
  }

  "gpu_cache" {
    Safe-Clean-Folder "$env:LOCALAPPDATA\NVIDIA\DXCache" "NVIDIA DXCache"
    Safe-Clean-Folder "$env:LOCALAPPDATA\NVIDIA\GLCache" "NVIDIA GLCache"
    Safe-Clean-Folder "$env:APPDATA\NVIDIA\ComputeCache" "NVIDIA ComputeCache"
    Safe-Clean-Folder "$env:APPDATA\AMD\ComputeCache" "AMD ComputeCache"
    Safe-Clean-Folder "$env:LOCALAPPDATA\AMD\DxcCache" "AMD DxcCache"
    Safe-Clean-Folder "$env:LOCALAPPDATA\AMD\GLCache" "AMD GLCache"
    Safe-Clean-Folder "$env:LOCALAPPDATA\AMD\Vkcache" "AMD VkCache"
    Safe-Clean-Folder "$env:LOCALAPPDATA\D3DSCache" "Direct3D Shader Cache"
    Write-Host "[OK] Cache de shaders da GPU finalizado (será recompilado conforme necessário)."
  }

  "recycle_bin" {
    try {
      Clear-RecycleBin -Force -ErrorAction Stop
      Write-Host "[OK] Lixeira esvaziada com sucesso."
    } catch {
      Write-Host "[INFO] Lixeira já está vazia ou sem itens bloqueados."
    }
  }

  "thumbnail_cache" {
    $explorer = "$env:LOCALAPPDATA\Microsoft\Windows\Explorer"
    if (Test-Path -LiteralPath $explorer) {
      Get-ChildItem -LiteralPath $explorer -File -Force -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -like "thumbcache_*.db" -or $_.Name -like "iconcache_*.db" } |
        ForEach-Object {
          Remove-Item -LiteralPath $_.FullName -Force -Confirm:$false -ErrorAction SilentlyContinue
        }
    }
    Write-Host "[OK] Cache de miniaturas finalizado."
  }

  "dns_cache" {
    & ipconfig.exe /flushdns | Out-Null
    if ($LASTEXITCODE -eq 0) {
      Write-Host "[OK] Cache DNS limpo."
    } elseif (-not $isAdmin) {
      # O Windows 11 26H2 passou a exigir administrador para limpar o cache DNS.
      Write-Host "[ERRO] Este Windows só limpa o cache DNS com o painel aberto como administrador." -ForegroundColor Red
      exit 2
    } else {
      Write-Host "[ERRO] O Windows não limpou o cache DNS. Confira se o serviço Cliente DNS está ligado." -ForegroundColor Red
      exit 1
    }
  }

  "windows_update" {
    $wuWasRunning = ((Get-Service -Name wuauserv -ErrorAction SilentlyContinue).Status -eq "Running")
    $bitsWasRunning = ((Get-Service -Name bits -ErrorAction SilentlyContinue).Status -eq "Running")
    try { if ($wuWasRunning) { Stop-Service -Name wuauserv -Force -ErrorAction SilentlyContinue } } catch {}
    try { if ($bitsWasRunning) { Stop-Service -Name bits -Force -ErrorAction SilentlyContinue } } catch {}
    Safe-Clean-Folder "$env:SystemRoot\SoftwareDistribution\Download" "Downloads Windows Update"
    Safe-Clean-Folder "$env:SystemRoot\SoftwareDistribution\DeliveryOptimization" "Delivery Optimization"
    try { if ($wuWasRunning) { Start-Service -Name wuauserv -ErrorAction SilentlyContinue } } catch {}
    try { if ($bitsWasRunning) { Start-Service -Name bits -ErrorAction SilentlyContinue } } catch {}
    Write-Host "[OK] Cache do Windows Update finalizado."
  }

  "recent_files" {
    $recentDir = "$env:APPDATA\Microsoft\Windows\Recent"
    if (Test-Path -LiteralPath $recentDir) {
      $removed = 0
      Get-ChildItem -LiteralPath $recentDir -File -Filter "*.lnk" -Force -ErrorAction SilentlyContinue | ForEach-Object {
        try {
          Remove-Item -LiteralPath $_.FullName -Force -Confirm:$false -ErrorAction Stop
          $removed++
        } catch {}
      }
      Write-Host "[OK] Atalhos recentes (.lnk) limpos: $removed arquivo(s); Jump Lists preservadas."
    }
  }

  "error_reports" {
    Safe-Clean-Folder "$env:LOCALAPPDATA\Microsoft\Windows\WER" "Relatórios de Erros (WER Usuário)"
    Safe-Clean-Folder "$env:ProgramData\Microsoft\Windows\WER" "Relatórios de Erros (WER Sistema)"
    Write-Host "[OK] Relatórios de erros limpos."
  }

  "event_logs" {
    try {
      & wevtutil.exe el | ForEach-Object {
        if (Has-Time) {
          try { & wevtutil.exe cl "$_" 2>$null } catch {}
        }
      }
    } catch {}
    Write-Host "[OK] Logs de eventos do Windows limpos."
  }

  "delivery_optim" {
    Safe-Clean-Folder "$env:SystemRoot\SoftwareDistribution\DeliveryOptimization" "Delivery Optimization"
    Write-Host "[OK] Delivery Optimization finalizado."
  }

  "driverstore_old" {
    Write-Host "[INFO] Análise de drivers (somente leitura):"
    try {
      & pnputil.exe /enum-drivers 2>$null |
        Select-String -Pattern "Published Name|Provider Name|Class|Description" |
        Select-Object -First 40 |
        ForEach-Object { Write-Host $_.Line }
    } catch {}
    Write-Host "[OK] Análise de drivers concluída."
  }

  "dism_cleanup" {
    Write-Host "[INFO] Iniciando DISM Component Cleanup (aguarde)..."
    try {
      $p = Start-Process dism.exe -ArgumentList "/Online", "/Cleanup-Image", "/StartComponentCleanup" -NoNewWindow -PassThru -Wait
      if ($p.ExitCode -ne 0) {
        Write-Host "[ERRO] DISM retornou código $($p.ExitCode)."
        exit $p.ExitCode
      }
      Write-Host "[OK] DISM concluído com código $($p.ExitCode)."
    } catch {
      Write-Host "[ERRO] DISM falhou: $_"
      exit 1
    }
  }

  "trim_volume" {
    try {
      & defrag.exe C: /O /U /V
      Write-Host "[OK] Otimização de volume executada em C:."
    } catch {
      Write-Host "[!] Otimização de volume falhou."
    }
  }

  "browser_chrome_cache" {
    $chromeBase = "$env:LOCALAPPDATA\Google\Chrome\User Data"
    if (Test-Path -LiteralPath $chromeBase) {
      Get-ChildItem -LiteralPath $chromeBase -Directory -ErrorAction SilentlyContinue | ForEach-Object {
        Safe-Clean-Folder (Join-Path $_.FullName "Cache") "Chrome ($($_.Name)) Cache"
        Safe-Clean-Folder (Join-Path $_.FullName "Code Cache") "Chrome ($($_.Name)) Code Cache"
      }
    }
    Write-Host "[OK] Cache do Google Chrome finalizado."
  }

  "browser_edge_cache" {
    $edgeBase = "$env:LOCALAPPDATA\Microsoft\Edge\User Data"
    if (Test-Path -LiteralPath $edgeBase) {
      Get-ChildItem -LiteralPath $edgeBase -Directory -ErrorAction SilentlyContinue | ForEach-Object {
        Safe-Clean-Folder (Join-Path $_.FullName "Cache") "Edge ($($_.Name)) Cache"
        Safe-Clean-Folder (Join-Path $_.FullName "Code Cache") "Edge ($($_.Name)) Code Cache"
      }
    }
    Write-Host "[OK] Cache do Microsoft Edge finalizado."
  }

  "browser_firefox_cache" {
    $localProfiles = "$env:LOCALAPPDATA\Mozilla\Firefox\Profiles"
    if (Test-Path -LiteralPath $localProfiles) {
      Get-ChildItem -LiteralPath $localProfiles -Directory -ErrorAction SilentlyContinue | ForEach-Object {
        Safe-Clean-Folder (Join-Path $_.FullName "cache2") "Firefox Cache2"
      }
    }
    $roamingProfiles = "$env:APPDATA\Mozilla\Firefox\Profiles"
    if (Test-Path -LiteralPath $roamingProfiles) {
      Get-ChildItem -LiteralPath $roamingProfiles -Directory -ErrorAction SilentlyContinue | ForEach-Object {
        Safe-Clean-Folder (Join-Path $_.FullName "startupCache") "Firefox StartupCache"
      }
    }
    Write-Host "[OK] Cache do Mozilla Firefox finalizado."
  }

  "app_discord_cache" {
    Safe-Clean-Folder "$env:APPDATA\discord\Cache" "Discord Cache"
    Safe-Clean-Folder "$env:APPDATA\discord\Code Cache" "Discord Code Cache"
    Safe-Clean-Folder "$env:APPDATA\discord\GPUCache" "Discord GPUCache"
    Write-Host "[OK] Cache do Discord finalizado."
  }

  "app_discord_ptb_cache" {
    Safe-Clean-Folder "$env:APPDATA\discordptb\Cache" "Discord PTB Cache"
    Safe-Clean-Folder "$env:APPDATA\discordptb\Code Cache" "Discord PTB Code Cache"
    Write-Host "[OK] Cache do Discord PTB finalizado."
  }

  "app_epic_cache" {
    $epicSaved = "$env:LOCALAPPDATA\EpicGamesLauncher\Saved"
    if (Test-Path -LiteralPath $epicSaved) {
      Get-ChildItem -LiteralPath $epicSaved -Directory -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -like "webcache*" } |
        ForEach-Object {
          Safe-Clean-Folder $_.FullName "Epic Games $($_.Name)"
        }
    }
    Write-Host "[OK] Cache do Epic Games Launcher finalizado."
  }

  "app_steam_cache" {
    Safe-Clean-Folder "$env:LOCALAPPDATA\Steam\htmlcache" "Steam HTML Cache"
    $steamReg = Get-SteamCachePath
    if ($steamReg) {
      Safe-Clean-Folder $steamReg "Steam HTTP Cache"
    }
    Write-Host "[OK] Cache web do Steam finalizado (caches de jogo preservados)."
  }

  "browser_brave_cache" {
    $brave = "$env:LOCALAPPDATA\BraveSoftware\Brave-Browser\User Data"
    if (Test-Path -LiteralPath $brave) {
      Get-ChildItem -LiteralPath $brave -Directory -ErrorAction SilentlyContinue | ForEach-Object {
        Safe-Clean-Folder (Join-Path $_.FullName "Cache") "Brave Cache"
        Safe-Clean-Folder (Join-Path $_.FullName "Code Cache") "Brave Code Cache"
      }
    }
    Write-Host "[OK] Cache do Brave finalizado."
  }

  "browser_opera_cache" {
    Safe-Clean-Folder "$env:APPDATA\Opera Software\Opera Stable\Cache" "Opera Cache"
    Safe-Clean-Folder "$env:APPDATA\Opera Software\Opera Stable\Code Cache" "Opera Code Cache"
    Write-Host "[OK] Cache do Opera finalizado."
  }

  "app_teams_cache" {
    Safe-Clean-Folder "$env:APPDATA\Microsoft\Teams\Cache" "Teams Cache"
    Safe-Clean-Folder "$env:APPDATA\Microsoft\Teams\GPUCache" "Teams GPUCache"
    Write-Host "[OK] Cache do Microsoft Teams finalizado."
  }

  default {
    Write-Host "[AVISO] Tarefa desconhecida ou descontinuada por segurança: $Task"
    exit 3
  }
}

if (-not (Has-Time)) {
  Write-Host "[!] Tarefa interrompida por timeout de segurança."
  exit 124
}

Write-Host "[OK] Limpeza concluída com sucesso: $Task"
exit 0
