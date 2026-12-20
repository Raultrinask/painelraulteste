# ============================================================
# Scan-Cleanup.ps1 — Scanner REAL de limpeza (somente leitura)
# - Alinhado 100% com cleanup.ps1 (sem dupla contagem, sem Prefetch/LocalLow/Spotify/AutoRecover)
# - Aplica Patterns (ex: thumbcache_*.db, *.lnk) e ignora ReparsePoints
# ============================================================

param (
    [string]$Category = "all"
)

[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'

function Test-IsReparsePoint([System.IO.FileSystemInfo]$item) {
    if (-not $item) { return $false }
    return (($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0)
}

function Get-PathStats {
    param (
        [string]$RawPath,
        [string[]]$Patterns = $null,
        [bool]$NoRecurse = $false
    )

    [int64]$bytes = 0
    [int64]$files = 0

    if ([string]::IsNullOrWhiteSpace($RawPath)) { return @{ files = 0; bytes = 0 } }

    $resolved = Resolve-Path -Path $RawPath -ErrorAction SilentlyContinue
    if (-not $resolved) { return @{ files = 0; bytes = 0 } }

    foreach ($item in $resolved) {
        $p = [string]$item.Path
        if ([string]::IsNullOrWhiteSpace($p)) { continue }
        try {
            $rootItem = Get-Item -LiteralPath $p -Force -ErrorAction Stop
            if (Test-IsReparsePoint $rootItem) { continue }
        } catch { continue }

        if ($NoRecurse) {
            $found = Get-ChildItem -LiteralPath $p -File -Force -ErrorAction SilentlyContinue
        } else {
            $found = Get-ChildItem -LiteralPath $p -File -Force -Recurse -ErrorAction SilentlyContinue
        }

        foreach ($f in $found) {
            if (Test-IsReparsePoint $f) { continue }
            if ($Patterns -and $Patterns.Count -gt 0) {
                $matched = $false
                foreach ($pat in $Patterns) {
                    if ($f.Name -like $pat) { $matched = $true; break }
                }
                if (-not $matched) { continue }
            }
            $files++
            $bytes += [int64]$f.Length
        }
    }

    return @{ files = $files; bytes = $bytes }
}

function Get-RecycleBinStats {
    [int64]$bytes = 0
    [int64]$files = 0

    $recyclePath = Join-Path $env:SystemDrive '$Recycle.Bin'
    if (Test-Path -LiteralPath $recyclePath) {
        $found = Get-ChildItem -LiteralPath $recyclePath -File -Force -Recurse -ErrorAction SilentlyContinue
        foreach ($f in $found) {
            if (Test-IsReparsePoint $f) { continue }
            $files++
            $bytes += [int64]$f.Length
        }
    }

    return @{ files = $files; bytes = $bytes }
}

$steamHttpCache = $null
try {
    $regSteam = Get-ItemProperty -LiteralPath "HKCU:\Software\Valve\Steam" -ErrorAction SilentlyContinue
    if ($regSteam -and $regSteam.SteamPath) {
        $steamHttpCache = Join-Path $regSteam.SteamPath "appcache\httpcache"
    }
} catch {}

$steamPaths = @("$env:LOCALAPPDATA\Steam\htmlcache")
if ($steamHttpCache) { $steamPaths += $steamHttpCache }

$TargetsByCategory = @{
    sistema = @(
        @{ id = "temp_user";       label = "Temp do usuário (%TEMP%)";          paths = @("$env:LOCALAPPDATA\Temp") },
        @{ id = "temp_windows";    label = "Temp do Windows";                   paths = @("C:\Windows\Temp") },
        @{ id = "thumbnails";      label = "Cache de miniaturas (Explorer)";    paths = @("$env:LOCALAPPDATA\Microsoft\Windows\Explorer"); patterns = @("thumbcache_*.db", "iconcache_*.db"); noRecurse = $true },
        @{ id = "recent_files";    label = "Atalhos de arquivos recentes (.lnk)"; paths = @("$env:APPDATA\Microsoft\Windows\Recent"); patterns = @("*.lnk"); noRecurse = $true },
        @{ id = "error_reports";   label = "Relatórios de erros (WER)";         paths = @("$env:LOCALAPPDATA\Microsoft\Windows\WER", "C:\ProgramData\Microsoft\Windows\WER") },
        @{ id = "win_update";      label = "Cache do Windows Update";           paths = @("C:\Windows\SoftwareDistribution\Download") },
        @{ id = "delivery_optim";  label = "Delivery Optimization";             paths = @("C:\Windows\SoftwareDistribution\DeliveryOptimization") }
    )
    navegadores = @(
        @{ id = "chrome_cache";    label = "Google Chrome — Cache (todos os perfis)";   paths = @("$env:LOCALAPPDATA\Google\Chrome\User Data\*\Cache", "$env:LOCALAPPDATA\Google\Chrome\User Data\*\Code Cache") },
        @{ id = "edge_cache";      label = "Microsoft Edge — Cache (todos os perfis)";  paths = @("$env:LOCALAPPDATA\Microsoft\Edge\User Data\*\Cache", "$env:LOCALAPPDATA\Microsoft\Edge\User Data\*\Code Cache") },
        @{ id = "firefox_cache";   label = "Mozilla Firefox — Cache (todos os perfis)"; paths = @("$env:LOCALAPPDATA\Mozilla\Firefox\Profiles\*\cache2", "$env:APPDATA\Mozilla\Firefox\Profiles\*\startupCache") },
        @{ id = "brave_cache";     label = "Brave — Cache";                     paths = @("$env:LOCALAPPDATA\BraveSoftware\Brave-Browser\User Data\*\Cache", "$env:LOCALAPPDATA\BraveSoftware\Brave-Browser\User Data\*\Code Cache") },
        @{ id = "opera_cache";     label = "Opera — Cache";                     paths = @("$env:APPDATA\Opera Software\Opera Stable\Cache", "$env:APPDATA\Opera Software\Opera Stable\Code Cache") }
    )
    aplicativos = @(
        @{ id = "discord_cache";     label = "Discord — Cache";          paths = @("$env:APPDATA\discord\Cache", "$env:APPDATA\discord\Code Cache", "$env:APPDATA\discord\GPUCache") },
        @{ id = "discord_ptb_cache"; label = "Discord PTB — Cache";      paths = @("$env:APPDATA\discordptb\Cache", "$env:APPDATA\discordptb\Code Cache") },
        @{ id = "teams_cache";       label = "Microsoft Teams — Cache";  paths = @("$env:APPDATA\Microsoft\Teams\Cache", "$env:APPDATA\Microsoft\Teams\GPUCache") }
    )
    gaming = @(
        @{ id = "steam_htmlcache"; label = "Steam — Cache Web/HTML";            paths = $steamPaths },
        @{ id = "epic_webcache";   label = "Epic Games Launcher — Web Cache";   paths = @("$env:LOCALAPPDATA\EpicGamesLauncher\Saved\webcache", "$env:LOCALAPPDATA\EpicGamesLauncher\Saved\webcache_*") }
    )
    troubleshooting = @(
        @{ id = "gpu_cache"; label = "Shaders DirectX, NVIDIA e AMD"; paths = @(
            "$env:LOCALAPPDATA\D3DSCache", "$env:LOCALAPPDATA\NVIDIA\DXCache", "$env:LOCALAPPDATA\NVIDIA\GLCache",
            "$env:APPDATA\NVIDIA\ComputeCache", "$env:APPDATA\AMD\ComputeCache", "$env:LOCALAPPDATA\AMD\DxcCache",
            "$env:LOCALAPPDATA\AMD\GLCache", "$env:LOCALAPPDATA\AMD\Vkcache"
        ) }
    )
    lixeira = @(
        @{ id = "recycle_bin"; label = "Lixeira do Windows"; recycleBin = $true; paths = @() }
    )
}

$Category = $Category.ToLowerInvariant()

if ($Category -in @("all", "complete")) {
    $keys = @("sistema", "navegadores", "aplicativos", "gaming", "lixeira")
    # Apenas o diagnóstico completo lê os shaders. Nunca os incluir nos perfis de limpeza.
    if ($Category -eq "complete") { $keys += "troubleshooting" }
    $targets = foreach ($key in $keys) {
        foreach ($entry in $TargetsByCategory[$key]) {
            $entry.category = $key
            $entry
        }
    }
} elseif ($TargetsByCategory.ContainsKey($Category)) {
    $targets = $TargetsByCategory[$Category]
    foreach ($entry in $targets) { $entry.category = $Category }
} else {
    [PSCustomObject]@{
        ok         = $false
        category   = $Category
        error      = "Categoria de limpeza inválida: $Category"
        totalItems = 0
        totalFiles = 0
        totalBytes = 0
        items      = @()
    } | ConvertTo-Json -Compress -Depth 8
    exit 0
}

$results = New-Object System.Collections.Generic.List[object]

foreach ($target in $targets) {
    [int64]$targetFiles = 0
    [int64]$targetBytes = 0

    if ($target.recycleBin -eq $true) {
        $stats = Get-RecycleBinStats
        $targetFiles += [int64]$stats.files
        $targetBytes += [int64]$stats.bytes
    } else {
        $pat = if ($target.ContainsKey("patterns")) { $target.patterns } else { $null }
        $noRec = if ($target.ContainsKey("noRecurse")) { [bool]$target.noRecurse } else { $false }
        foreach ($rawPath in $target.paths) {
            $stats = Get-PathStats -RawPath ([string]$rawPath) -Patterns $pat -NoRecurse $noRec
            $targetFiles += [int64]$stats.files
            $targetBytes += [int64]$stats.bytes
        }
    }

    if ($targetFiles -gt 0 -or $targetBytes -gt 0) {
        $results.Add([PSCustomObject]@{
            category = $target.category
            id    = [string]$target.id
            label = [string]$target.label
            files = $targetFiles
            bytes = $targetBytes
        })
    }
}

[int64]$totalFiles = 0
[int64]$totalBytes = 0

foreach ($item in $results) {
    $totalFiles += [int64]$item.files
    $totalBytes += [int64]$item.bytes
}

[PSCustomObject]@{
    ok         = $true
    category   = $Category
    totalItems = $results.Count
    totalFiles = $totalFiles
    totalBytes = $totalBytes
    items      = $results.ToArray()
} | ConvertTo-Json -Compress -Depth 8
