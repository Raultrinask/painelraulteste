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

# Leitura direta pelo .NET: o provedor de Registro do PowerShell é várias vezes mais lento com muitos programas.
$Sources = @(
    @([Microsoft.Win32.Registry]::LocalMachine, 'HKLM\', 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall'),
    @([Microsoft.Win32.Registry]::LocalMachine, 'HKLM\', 'SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall'),
    @([Microsoft.Win32.Registry]::CurrentUser, 'HKCU\', 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall')
)
$Seen = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)

foreach ($Source in $Sources) {
    $Root = $Source[0].OpenSubKey($Source[2])
    if (-not $Root) { continue }
    foreach ($Id in $Root.GetSubKeyNames()) {
        $Key = $null
        try { $Key = $Root.OpenSubKey($Id) } catch { }
        if (-not $Key) { continue }
        try {
            $Name = ConvertTo-SafeJsonText $Key.GetValue('DisplayName')
            if (-not $Name) { continue }
            if ($Key.GetValue('SystemComponent') -eq 1 -or $Key.GetValue('ParentKeyName')) { continue }
            $Version = ConvertTo-SafeJsonText $Key.GetValue('DisplayVersion')
            if (-not $Seen.Add($Name + [char]10 + $Version)) { continue }
            $Size = $Key.GetValue('EstimatedSize')

            $Results.Add([PSCustomObject]@{
                id = (ConvertTo-SafeJsonText $Id)
                key = $Source[1] + $Source[2] + '\' + $Id
                name = $Name
                version = $Version
                publisher = (ConvertTo-SafeJsonText $Key.GetValue('Publisher'))
                installDate = (ConvertTo-SafeJsonText $Key.GetValue('InstallDate'))
                uninstallString = (ConvertTo-SafeJsonText $Key.GetValue('UninstallString'))
                installLocation = (ConvertTo-SafeJsonText $Key.GetValue('InstallLocation'))
                displayIcon = (ConvertTo-SafeJsonText $Key.GetValue('DisplayIcon'))
                size = if ("$Size" -match '^\d+$') { [int64]$Size } else { 0 }
            })
        } finally { $Key.Dispose() }
    }
    $Root.Dispose()
}

ConvertTo-Json -InputObject @($Results.ToArray()) -Compress -Depth 4
