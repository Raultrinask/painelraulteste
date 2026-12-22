param(
    [Parameter(Mandatory=$false)]
    [string]$AppId = $env:RAUL_UNINSTALL_ID,
    [Parameter(Mandatory=$false)]
    [string]$AppKey = $env:RAUL_UNINSTALL_KEY
)

[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$ErrorActionPreference = 'SilentlyContinue'

if ([string]::IsNullOrWhiteSpace($AppId)) {
    @{ ok = $false; success = $false; error = "AppId não informado." } | ConvertTo-Json -Compress
    exit 1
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

# O mesmo nome de chave pode existir em mais de um lugar: usa só o que a pessoa escolheu.
if ($AppKey) {
    $RegistryPaths = @($RegistryPaths | Where-Object { $AppKey.StartsWith(($_.TrimEnd('*') -replace ':\\', '\'), [StringComparison]::OrdinalIgnoreCase) })
}

$foundApp = $null

foreach ($Path in $RegistryPaths) {
    $Keys = Get-ItemProperty $Path -ErrorAction SilentlyContinue
    foreach ($Key in $Keys) {
        if ($Key.PSChildName -eq $AppId) {
            $foundApp = $Key
            break
        }
    }
    if ($foundApp) { break }
}

if (-not $foundApp) {
    @{ ok = $false; success = $false; appId = $AppId; error = "Aplicativo não encontrado no Registro." } | ConvertTo-Json -Compress
    exit 1
}

$uninstallString = if ($foundApp.QuietUninstallString) { $foundApp.QuietUninstallString } else { $foundApp.UninstallString }

if (-not $uninstallString) {
    @{ ok = $false; success = $false; appId = $AppId; broken = $true; error = "Nenhum comando de desinstalação disponível para este aplicativo." } | ConvertTo-Json -Compress
    exit 1
}

$uninstallString = [Environment]::ExpandEnvironmentVariables($uninstallString).Trim()

if ($uninstallString -match '^"([^"]+)"(.*)$') {
    $exePath = $Matches[1].Trim()
    $exeArgs = $Matches[2].Trim()
} elseif ($uninstallString -match '^([A-Za-z]:\\.+?\.(?:exe|msi|bat|cmd))(?:\s+(.*))?$') {
    $exePath = $Matches[1].Trim()
    $exeArgs = if ($Matches[2]) { $Matches[2].Trim() } else { "" }
} else {
    $parts = $uninstallString -split ' ', 2
    $exePath = $parts[0].Trim()
    $exeArgs = if ($parts.Count -gt 1) { $parts[1].Trim() } else { "" }
}

if ($exePath -match '(?i)^(.*\\)?msiexec(\.exe)?$') {
    $exePath = Join-Path $env:SystemRoot "System32\msiexec.exe"
    # Muitos instaladores gravam /I no UninstallString; converte /I{GUID} para /X{GUID}
    $exeArgs = [regex]::Replace($exeArgs, '(?i)(^|\s)/I(?=\{|\s)', '$1/X')
} elseif (-not [System.IO.Path]::IsPathRooted($exePath) -or -not (Test-Path -LiteralPath $exePath)) {
    if ($exePath -notmatch '^[a-zA-Z0-9_-]+\.exe$') { exit 1 }
    $exePath = Join-Path ([Environment]::SystemDirectory) $exePath
}

if (-not (Test-Path -LiteralPath $exePath)) {
    @{ ok = $false; success = $false; appId = $AppId; broken = $true; error = "Executável de desinstalação não localizado: $exePath" } | ConvertTo-Json -Compress
    exit 1
}

try {
    $procArgs = @{
        FilePath = $exePath
        Wait = $true
        PassThru = $true
        NoNewWindow = $true
        ErrorAction = 'Stop'
    }

    if ($exeArgs) {
        $procArgs["ArgumentList"] = $exeArgs
    }

    $process = Start-Process @procArgs
    $exitCode = $process.ExitCode

    if ($exitCode -in @(0, 3010, 1605, 1641)) {
        @{ ok = $true; success = $true; appId = $AppId; name = $foundApp.DisplayName; exitCode = $exitCode; message = "Desinstalação concluída com sucesso." } | ConvertTo-Json -Compress
        exit 0
    } else {
        @{ ok = $true; success = $false; appId = $AppId; name = $foundApp.DisplayName; exitCode = $exitCode; message = "Desinstalação retornou código $exitCode." } | ConvertTo-Json -Compress
        exit 0
    }
} catch {
    @{ ok = $false; success = $false; appId = $AppId; name = $foundApp.DisplayName; error = $_.Exception.Message } | ConvertTo-Json -Compress
    exit 1
}
