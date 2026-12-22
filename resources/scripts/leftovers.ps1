param(
    [ValidateSet('Scan','Remove','Restore')]
    [string]$Action = 'Scan'
)

# Leitura, remoção e restauração das sobras no registro. A escolha do que remover é feita
# no painel; aqui cada caminho é validado de novo e só sai depois de copiado.
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$ErrorActionPreference = 'Stop'

$HiveNames = @{ HKLM = [Microsoft.Win32.RegistryHive]::LocalMachine; HKCU = [Microsoft.Win32.RegistryHive]::CurrentUser }
$SoftwareRoots = @('HKLM\SOFTWARE', 'HKLM\SOFTWARE\WOW6432Node', 'HKCU\SOFTWARE', 'HKCU\SOFTWARE\WOW6432Node')
$RunKeys = foreach ($root in $SoftwareRoots) { "$root\Microsoft\Windows\CurrentVersion\Run"; "$root\Microsoft\Windows\CurrentVersion\RunOnce" }
$FirewallKey = 'HKLM\SYSTEM\CurrentControlSet\Services\SharedAccess\Parameters\FirewallPolicy\FirewallRules'
$ServicesKey = 'HKLM\SYSTEM\CurrentControlSet\Services'

function Get-RegistryBackupHash([string]$FilePath) {
    $stream = [IO.File]::OpenRead($FilePath)
    try {
        $sha = [Security.Cryptography.SHA256]::Create()
        try { return [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-', '') }
        finally { $sha.Dispose() }
    } finally { $stream.Dispose() }
}

function Open-Key([string]$Path, [bool]$Writable = $false) {
    $parts = $Path -split '\\', 2
    if (-not $HiveNames.ContainsKey($parts[0].ToUpper())) { throw "Caminho de registro inválido: $Path" }
    $base = [Microsoft.Win32.RegistryKey]::OpenBaseKey($HiveNames[$parts[0].ToUpper()], [Microsoft.Win32.RegistryView]::Registry64)
    try { return $base.OpenSubKey($parts[1], $Writable) } finally { $base.Dispose() }
}

# Lê sem expandir variáveis; chaves sem permissão são ignoradas na busca.
function Use-Key([string]$Path, [scriptblock]$Body) {
    $key = $null
    try { $key = Open-Key $Path } catch { return }
    if (-not $key) { return }
    try { & $Body $key } finally { $key.Dispose() }
}

function Read-Text($Key, [string]$Name) {
    $value = $Key.GetValue($Name, $null)
    if ($null -eq $value) { return '' }
    return [string]$value
}

function Test-RemovableKey([string]$Path) {
    if ($Path -match '[\x00-\x1f*?]') { return $false }
    if ($Path -match '^(HKLM|HKCU)\\SOFTWARE\\(WOW6432Node\\)?Microsoft\\Windows\\CurrentVersion\\(Uninstall|App Paths)\\[^\\]+$') { return $true }
    if ($Path -match '^HKLM\\SYSTEM\\CurrentControlSet\\Services\\[^\\]+$') { return $true }
    if ($Path -match '^(HKLM|HKCU)\\SOFTWARE\\(?:WOW6432Node\\)?([^\\]+)(\\[^\\]+)?$') {
        return $Matches[2] -notin @('Microsoft', 'Classes', 'Policies', 'WOW6432Node', 'Clients', 'RegisteredApplications', 'ODBC', 'Windows')
    }
    return $false
}

function Read-Payload {
    # O painel envia o JSON pela entrada padrão, só com caracteres ASCII.
    return ([Console]::In.ReadToEnd() | ConvertFrom-Json)
}

function Invoke-Reg([string[]]$Arguments) {
    $previous = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try { & "$env:SystemRoot\System32\reg.exe" @Arguments *> $null } finally { $ErrorActionPreference = $previous }
    return $LASTEXITCODE
}

if ($Action -eq 'Scan') {
    $software = New-Object System.Collections.Generic.List[object]
    $uninstall = New-Object System.Collections.Generic.List[object]
    $run = New-Object System.Collections.Generic.List[object]
    $appPaths = New-Object System.Collections.Generic.List[object]
    $services = New-Object System.Collections.Generic.List[object]
    $firewall = New-Object System.Collections.Generic.List[object]
    $shortcuts = New-Object System.Collections.Generic.List[object]

    foreach ($root in $SoftwareRoots) {
        Use-Key $root {
            param($key)
            foreach ($name in $key.GetSubKeyNames()) {
                if ($name -in @('Classes', 'WOW6432Node', 'Policies', 'Microsoft')) { continue }
                Use-Key "$root\$name" {
                    param($child)
                    $software.Add([PSCustomObject]@{ root = $root; name = $name; children = @($child.GetSubKeyNames()); values = $child.ValueCount })
                }
            }
        }
        $uninstallRoot = "$root\Microsoft\Windows\CurrentVersion\Uninstall"
        Use-Key $uninstallRoot {
            param($key)
            foreach ($name in $key.GetSubKeyNames()) {
                Use-Key "$uninstallRoot\$name" {
                    param($child)
                    $uninstall.Add([PSCustomObject]@{
                        key = "$uninstallRoot\$name"; id = $name
                        name = Read-Text $child 'DisplayName'; publisher = Read-Text $child 'Publisher'
                        installLocation = Read-Text $child 'InstallLocation'; displayIcon = Read-Text $child 'DisplayIcon'
                        uninstallString = Read-Text $child 'UninstallString'
                    })
                }
            }
        }
        $appRoot = "$root\Microsoft\Windows\CurrentVersion\App Paths"
        Use-Key $appRoot {
            param($key)
            foreach ($name in $key.GetSubKeyNames()) {
                Use-Key "$appRoot\$name" { param($child) $appPaths.Add([PSCustomObject]@{ key = "$appRoot\$name"; data = Read-Text $child '' }) }
            }
        }
    }
    foreach ($path in $RunKeys) {
        Use-Key $path { param($key) foreach ($name in $key.GetValueNames()) { $run.Add([PSCustomObject]@{ key = $path; name = $name; data = Read-Text $key $name }) } }
    }
    Use-Key $FirewallKey {
        param($key)
        foreach ($name in $key.GetValueNames()) {
            $data = Read-Text $key $name
            if ($data -match '\|App=([^|]+)\|') { $firewall.Add([PSCustomObject]@{ key = $FirewallKey; name = $name; data = [Environment]::ExpandEnvironmentVariables($Matches[1]) }) }
        }
    }
    Use-Key $ServicesKey {
        param($key)
        foreach ($name in $key.GetSubKeyNames()) {
            Use-Key "$ServicesKey\$name" {
                param($child)
                $image = Read-Text $child 'ImagePath'
                if ($image) { $services.Add([PSCustomObject]@{ key = "$ServicesKey\$name"; data = $image; type = $child.GetValue('Type', 0) }) }
            }
        }
    }

    $links = @('Programs', 'CommonPrograms', 'DesktopDirectory', 'CommonDesktopDirectory') |
        ForEach-Object { [Environment]::GetFolderPath($_) } | Where-Object { $_ } | Select-Object -Unique
    $shell = $null
    try {
        $shell = New-Object -ComObject WScript.Shell
        foreach ($folder in $links) {
            foreach ($file in @(Get-ChildItem -LiteralPath $folder -Filter *.lnk -Recurse -File -Force -ErrorAction SilentlyContinue)) {
                try { $shortcuts.Add([PSCustomObject]@{ path = $file.FullName; target = [string]$shell.CreateShortcut($file.FullName).TargetPath }) } catch { }
            }
        }
    } catch { } finally {
        if ($shell) { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($shell) }
    }

    $folders = @{}
    foreach ($name in @('Windows', 'ProgramFiles', 'ProgramFilesX86', 'CommonApplicationData', 'ApplicationData', 'LocalApplicationData',
            'UserProfile', 'MyDocuments', 'DesktopDirectory', 'MyPictures', 'MyMusic', 'MyVideos', 'CommonDocuments', 'CommonDesktopDirectory')) {
        $folders[$name] = [Environment]::GetFolderPath($name)
    }

    [PSCustomObject]@{
        ok = $true; software = $software.ToArray(); uninstall = $uninstall.ToArray(); run = $run.ToArray(); appPaths = $appPaths.ToArray()
        services = $services.ToArray(); firewall = $firewall.ToArray(); shortcuts = $shortcuts.ToArray(); folders = $folders
    } | ConvertTo-Json -Compress -Depth 5
    exit 0
}

$payload = Read-Payload
$backupDir = [string]$payload.backupDir
if (-not [IO.Path]::IsPathRooted($backupDir)) { throw 'Pasta de backup inválida.' }
# Não aceite o diretório do perfil se a detecção de privilégios no painel falhar.
$principal = [Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())
if ($principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    $common = [Environment]::GetFolderPath([Environment+SpecialFolder]::CommonApplicationData)
    $root = Join-Path $common 'Raul Otimizacao Secure\uninstaller'
    if (![IO.Path]::GetFullPath($backupDir).StartsWith("$root\", [StringComparison]::OrdinalIgnoreCase)) {
        throw 'A restauração elevada exige uma cópia protegida.'
    }
}
$manifestPath = Join-Path $backupDir 'registry.json'

if ($Action -eq 'Remove') {
    [void][IO.Directory]::CreateDirectory($backupDir)
    $saved = New-Object System.Collections.Generic.List[object]
    $results = New-Object System.Collections.Generic.List[object]
    $index = 0
    foreach ($item in @($payload.items)) {
        $index++
        $path = [string]$item.path
        try {
            if ($item.kind -eq 'key') {
                if (-not (Test-RemovableKey $path)) { throw 'Chave protegida.' }
                $key = Open-Key $path
                if (-not $key) { $results.Add([PSCustomObject]@{ id = $item.id; ok = $true; missing = $true }); continue }
                $key.Dispose()
                $file = Join-Path $backupDir "$index.reg"
                if ((Invoke-Reg @('export', $path, $file, '/y', '/reg:64')) -ne 0 -or -not (Test-Path -LiteralPath $file)) { throw 'Não foi possível copiar a chave antes de remover.' }
                $entry = [PSCustomObject]@{ kind = 'key'; path = $path; file = "$index.reg"; hash = (Get-RegistryBackupHash $file) }
            } elseif ($item.kind -eq 'value') {
                if ($path -ne $FirewallKey -and $path -notin $RunKeys) { throw 'Valor protegido.' }
                $name = [string]$item.name
                $key = Open-Key $path
                if (-not $key -or $key.GetValueNames() -notcontains $name) { if ($key) { $key.Dispose() }; $results.Add([PSCustomObject]@{ id = $item.id; ok = $true; missing = $true }); continue }
                try {
                    $kind = $key.GetValueKind($name).ToString()
                    if ($kind -notin @('String', 'ExpandString')) { throw 'Tipo de valor não suportado.' }
                    $data = [string]$key.GetValue($name, $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
                } finally { $key.Dispose() }
                $entry = [PSCustomObject]@{ kind = 'value'; path = $path; name = $name; type = $kind; data = $data }
            } else { throw 'Tipo de item inválido.' }

            # O manifesto é gravado antes de remover: uma queda no meio não perde a cópia.
            $saved.Add($entry)
            [IO.File]::WriteAllText($manifestPath, (ConvertTo-Json -InputObject $saved.ToArray() -Compress -Depth 4), [Text.UTF8Encoding]::new($false))

            if ($item.kind -eq 'key') {
                $cut = $path.LastIndexOf('\')
                $parent = Open-Key $path.Substring(0, $cut) $true
                if (-not $parent) { throw 'Chave superior indisponível.' }
                try { $parent.DeleteSubKeyTree($path.Substring($cut + 1), $true) } finally { $parent.Dispose() }
            } else {
                $key = Open-Key $path $true
                try { $key.DeleteValue($name, $true) } finally { $key.Dispose() }
            }
            $results.Add([PSCustomObject]@{ id = $item.id; ok = $true })
        } catch {
            $results.Add([PSCustomObject]@{ id = $item.id; ok = $false; error = $_.Exception.GetBaseException().Message })
        }
    }
    [PSCustomObject]@{ ok = $true; results = $results.ToArray(); saved = $saved.Count } | ConvertTo-Json -Compress -Depth 4
    exit 0
}

$failed = New-Object System.Collections.Generic.List[string]
$restored = 0
foreach ($entry in @(Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json | ForEach-Object { $_ })) {
    try {
        if ($entry.kind -eq 'key') {
            if (-not (Test-RemovableKey $entry.path) -or $entry.file -notmatch '^\d+\.reg$') { throw 'Cópia inválida.' }
            $file = Join-Path $backupDir $entry.file
            if (!$entry.hash -or (Get-RegistryBackupHash $file) -ne $entry.hash) { throw 'Cópia alterada ou antiga.' }
            # O arquivo só pode conter a chave registrada no manifesto.
            $full = ($entry.path -replace '^HKLM\\', 'HKEY_LOCAL_MACHINE\') -replace '^HKCU\\', 'HKEY_CURRENT_USER\'
            foreach ($line in [IO.File]::ReadAllLines($file)) {
                if ($line -match '^\[(.*)\]$') {
                    $section = $Matches[1]
                    if ($section -ne $full -and -not $section.StartsWith("$full\", [StringComparison]::OrdinalIgnoreCase)) { throw 'A cópia contém outra chave.' }
                }
            }
            if ((Invoke-Reg @('import', $file, '/reg:64')) -ne 0) { throw 'O Windows recusou a restauração.' }
        } else {
            if ($entry.kind -ne 'value' -or $entry.type -notin @('String', 'ExpandString')) { throw 'Valor inválido.' }
            if ($entry.path -ne $FirewallKey -and $entry.path -notin $RunKeys) { throw 'Cópia inválida.' }
            $key = Open-Key $entry.path $true
            if (-not $key) { throw 'Chave indisponível.' }
            try { $key.SetValue($entry.name, $entry.data, [Microsoft.Win32.RegistryValueKind]$entry.type) } finally { $key.Dispose() }
        }
        $restored++
    } catch {
        $failed.Add("$($entry.path): $($_.Exception.GetBaseException().Message)")
    }
}
[PSCustomObject]@{ ok = ($failed.Count -eq 0); restored = $restored; failed = $failed.ToArray() } | ConvertTo-Json -Compress -Depth 3
