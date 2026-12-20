# ============================================================
# Uninstall-Debloater.ps1 — Remove apps do Windows via Get-AppxPackage
# Lê RAUL_DEBLOATER_IDS (env) ou argumento posicional JSON
# ============================================================

param()

[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'

$appIds = @()
if (-not [string]::IsNullOrWhiteSpace($env:RAUL_DEBLOATER_IDS)) {
    try {
        $appIds = $env:RAUL_DEBLOATER_IDS | ConvertFrom-Json -ErrorAction Stop
    } catch {
        @{ ok = $false; error = "RAUL_DEBLOATER_IDS inválido." } | ConvertTo-Json -Compress
        exit 1
    }
} elseif ($args -and $args.Count -gt 0) {
    try {
        $argStr = if ($args.Count -eq 1) { $args[0] } else { $args -join '' }
        $appIds = $argStr | ConvertFrom-Json -ErrorAction Stop
    } catch {
        if ($args[0] -is [array]) { $appIds = $args[0] }
    }
}

if ($appIds -is [string]) {
    try {
        $appIds = $appIds | ConvertFrom-Json -ErrorAction Stop
    } catch {
        @{ ok = $false; error = "Argumento inválido. Esperado array JSON de appIds." } | ConvertTo-Json -Compress
        exit 1
    }
}

$Recommended = @(
    "Microsoft.ZuneVideo",
    "Microsoft.ZuneMusic",
    "Microsoft.BingNews",
    "Microsoft.BingWeather"
)

$Optional = @(
    "Microsoft.WindowsFeedbackHub",
    "Microsoft.GetHelp",
    "Microsoft.YourPhone",
    "Microsoft.MicrosoftSolitaireCollection",
    "Microsoft.People",
    "Microsoft.WindowsMaps",
    "Microsoft.XboxGameOverlay",
    "Microsoft.XboxGamingOverlay"
)

if (@($appIds).Count -eq 0) {
    @{ ok = $false; error = "Nenhum aplicativo selecionado para remoção." } | ConvertTo-Json -Compress
    exit 1
}

$removed = @()
$failed = @()

foreach ($appId in @($appIds)) {
    $appId = [string]$appId
    $isRecommended = $Recommended -contains $appId
    $isOptional = $Optional -contains $appId

    if (-not $isRecommended -and -not $isOptional) {
        $failed += [PSCustomObject]@{ appId = $appId; error = "App não está na lista permitida de bloatware." }
        continue
    }

    $systemApps = @("Microsoft.Windows.ShellExperienceHost", "Microsoft.Windows.StartMenuExperienceHost")
    if ($systemApps -contains $appId) {
        $failed += [PSCustomObject]@{ appId = $appId; error = "App essencial do sistema não pode ser removido." }
        continue
    }

    try {
        $packages = @(Get-AppxPackage -Name $appId -ErrorAction SilentlyContinue)
        if ($packages.Count -eq 0) {
            $failed += [PSCustomObject]@{ appId = $appId; error = "Pacote não encontrado ou já não está instalado." }
            continue
        }

        foreach ($pkg in $packages) {
            Remove-AppxPackage -Package $pkg.PackageFullName -ErrorAction Stop
            $removed += [PSCustomObject]@{ appId = $appId; name = $appId; packageFullName = $pkg.PackageFullName; success = $true }
        }
    } catch {
        $failed += [PSCustomObject]@{ appId = $appId; error = $_.Exception.Message }
    }
}

$output = [PSCustomObject]@{
    ok = ($failed.Count -eq 0)
    removed = $removed.Count
    appsRemoved = @($removed | ForEach-Object { @{ appId = $_.appId; name = $_.name } })
    failed = @($failed | ForEach-Object { @{ appId = $_.appId; error = $_.error } })
} | ConvertTo-Json -Compress -Depth 6

Write-Output $output
exit 0
