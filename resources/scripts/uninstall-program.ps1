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
    "HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*",
    "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*"
)

# O mesmo nome de chave pode existir em mais de um lugar: usa só o que a pessoa escolheu.
if ($AppKey) {
    $RegistryPaths = @($RegistryPaths | Where-Object { $AppKey.StartsWith(($_.TrimEnd('*') -replace ':\\', '\'), [StringComparison]::OrdinalIgnoreCase) })
}

$foundApp = $null

# Programas do perfil gravam o comando em HKCU, que qualquer processo do usuário pode alterar.
# Com o painel como administrador, esse comando roda por uma tarefa temporária sem elevação.
function Invoke-WithoutElevation {
    param([string]$FilePath, [string]$Arguments)

    $toBase64 = { param($text) [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes([string]$text)) }
    # O processo intermediário espera também os filhos: muitos desinstaladores se copiam para o TEMP e saem.
    $inner = @"
`$ErrorActionPreference = 'Stop'
try {
    `$p = @{ FilePath = [Text.Encoding]::Unicode.GetString([Convert]::FromBase64String('$(& $toBase64 $FilePath)')); Wait = `$true; PassThru = `$true }
    `$a = [Text.Encoding]::Unicode.GetString([Convert]::FromBase64String('$(& $toBase64 $Arguments)'))
    if (`$a) { `$p.ArgumentList = `$a }
    exit (Start-Process @p).ExitCode
} catch { exit 1 }
"@
    $taskName = "RaulOtimizacao-Desinstalar-" + [Guid]::NewGuid().ToString('N')
    $action = New-ScheduledTaskAction -Execute (Join-Path $PSHOME 'powershell.exe') -Argument "-NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand $(& $toBase64 $inner)" -ErrorAction Stop
    $user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
    $limited = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited -ErrorAction Stop
    $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -Priority 5 -ExecutionTimeLimit (New-TimeSpan -Minutes 30) -ErrorAction Stop
    try {
        $null = Register-ScheduledTask -TaskName $taskName -Action $action -Principal $limited -Settings $settings -ErrorAction Stop
        Start-ScheduledTask -TaskName $taskName -ErrorAction Stop
        $started = Get-Date
        while ($true) {
            Start-Sleep -Milliseconds 500
            $result = (Get-ScheduledTaskInfo -TaskName $taskName -ErrorAction Stop).LastTaskResult
            $elapsed = ((Get-Date) - $started).TotalMinutes
            # 267009 = em execução; 267011 = ainda não começou; 267045 = na fila.
            if ($result -notin @(267009, 267011, 267045)) { return [int64]$result }
            if ($result -ne 267009 -and $elapsed -gt 1) { throw "O Windows não iniciou o desinstalador sem elevação. Abra o painel sem administrador e tente de novo." }
            if ($elapsed -gt 19) { throw "O desinstalador ainda está aberto. Termine nele e atualize a lista." }
        }
    } finally {
        Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
    }
}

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
    # Nome solto só vale para programas do próprio Windows; o PATH não é consultado.
    if ($exePath -match '^[a-zA-Z0-9_-]+(\.exe)?$') {
        $exePath = Join-Path ([Environment]::SystemDirectory) ($exePath -replace '(?i)\.exe$', '')
        $exePath += '.exe'
    }
}

if (-not (Test-Path -LiteralPath $exePath)) {
    @{ ok = $false; success = $false; appId = $AppId; broken = $true; error = "Executável de desinstalação não localizado: $exePath" } | ConvertTo-Json -Compress
    exit 1
}

try {
    $isAdmin = [Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    $fromProfile = $foundApp.PSPath -match '::HKEY_CURRENT_USER\\'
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

    if ($isAdmin -and $fromProfile) {
        $exitCode = Invoke-WithoutElevation -FilePath $exePath -Arguments $exeArgs
    } else {
        $process = Start-Process @procArgs
        $exitCode = $process.ExitCode
    }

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
