# Scan-Debloater.ps1
# Script de leitura para listar aplicativos UWP opcionais / recomendados para remoção.

[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$ErrorActionPreference = 'SilentlyContinue'

$Apps = @(Get-AppxPackage | Select-Object Name, PackageFullName, Publisher)
$Results = @()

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

foreach ($App in $Apps) {
    $status = "Não recomendado"
    if ($Recommended -contains $App.Name) {
        $status = "Recomendado"
    } elseif ($Optional -contains $App.Name) {
        $status = "Opcional"
    }

    if ($status -ne "Não recomendado") {
        $packageParts = $App.PackageFullName -split '_'
        $Results += [PSCustomObject]@{
            id = $App.Name
            name = $App.Name
            publisher = $App.Publisher
            version = if ($packageParts.Count -gt 1) { $packageParts[1] } else { "" }
            status = $status
            impact = if ($status -eq "Recomendado") { "Baixo" } else { "Variável" }
        }
    }
}

ConvertTo-Json -InputObject @($Results) -Compress -Depth 4
