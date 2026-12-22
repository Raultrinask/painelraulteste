# Scan-Uninstaller.ps1
# Lista aplicativos instalados no Windows (filtra componentes internos SystemComponent=1 e ParentKeyName).

[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$ErrorActionPreference = 'SilentlyContinue'

$Results = New-Object System.Collections.Generic.List[object]

function ConvertTo-SafeJsonText {
    param([AllowNull()][object]$Value)
    if ($null -eq $Value) { return "" }
    return ([regex]::Replace([string]$Value, '\p{Cc}', ' ')).Trim()
}

$RegistryPaths = @(
    "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*",
    "HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*"
)
# Nunca execute comandos do perfil com privilégios de administrador.
$principal = [Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())
if ($principal -and !$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    $RegistryPaths += "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*"
}

foreach ($Path in $RegistryPaths) {
    $Keys = Get-ItemProperty $Path -ErrorAction SilentlyContinue
    foreach ($Key in $Keys) {
        if (-not $Key.DisplayName) { continue }
        if ($Key.SystemComponent -eq 1 -or $Key.ParentKeyName) { continue }

        $Results.Add([PSCustomObject]@{
            id = (ConvertTo-SafeJsonText $Key.PSChildName)
            key = ($Path.Substring(0, $Path.Length - 1) -replace ':\\', '\' -replace '^HKCU\\Software', 'HKCU\SOFTWARE') + $Key.PSChildName
            name = (ConvertTo-SafeJsonText $Key.DisplayName)
            version = (ConvertTo-SafeJsonText $Key.DisplayVersion)
            publisher = (ConvertTo-SafeJsonText $Key.Publisher)
            installDate = (ConvertTo-SafeJsonText $Key.InstallDate)
            uninstallString = (ConvertTo-SafeJsonText $Key.UninstallString)
            installLocation = (ConvertTo-SafeJsonText $Key.InstallLocation)
            displayIcon = (ConvertTo-SafeJsonText $Key.DisplayIcon)
            size = if ($Key.EstimatedSize -match '^\d+$') { [int64]$Key.EstimatedSize } else { 0 }
        })
    }
}

$UniqueResults = @($Results | Group-Object name, version | ForEach-Object { $_.Group[0] })

ConvertTo-Json -InputObject @($UniqueResults) -Compress -Depth 4
