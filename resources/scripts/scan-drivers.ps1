# Scan-Drivers.ps1
# Scanner real de drivers via Win32_PnPSignedDriver + todas as GPUs via Win32_VideoController.

[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'

function Format-DriverDate($val) {
    if (-not $val) { return "" }
    if ($val -is [datetime]) { return $val.ToString("yyyy-MM-dd") }
    try { return ([datetime]$val).ToString("yyyy-MM-dd") } catch { return ([string]$val).Split("T")[0] }
}

$Results = New-Object System.Collections.Generic.List[object]

$drivers = Get-CimInstance Win32_PnPSignedDriver -ErrorAction SilentlyContinue |
    Where-Object { $_.DeviceName -and $_.DriverVersion } |
    Select-Object DeviceName, DriverProviderName, DriverVersion, DriverDate,
                  DeviceClass, InfName, IsSigned

function Get-Category([string]$class) {
    switch ($class) {
        "DISPLAY"       { return "GPU" }
        "NET"           { return "LAN" }
        "MEDIA"         { return "Audio" }
        "DISKDRIVE"     { return "Storage" }
        "SCSIADAPTER"   { return "Storage" }
        "HDC"           { return "Storage" }
        "SYSTEM"        { return "Chipset" }
        "PROCESSOR"     { return "Chipset" }
        default         { return $null }
    }
}

foreach ($d in $drivers) {
    $cat = Get-Category ([string]$d.DeviceClass)
    if (-not $cat) { continue }

    $Results.Add([PSCustomObject]@{
        category   = $cat
        name       = [string]$d.DeviceName
        driver     = [string]$(if ($d.DriverProviderName) { $d.DriverProviderName } else { "Desconhecido" })
        version    = [string]$d.DriverVersion
        date       = (Format-DriverDate $d.DriverDate)
        status     = "OK"
        signed     = [bool]$d.IsSigned
        instanceId = [string]$(if ($d.InfName) { $d.InfName } else { "" })
    })
}

# Todas as GPUs via CIM (iGPU + dGPU sem limitar a -First 1)
try {
    $gpus = @(Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue)
    foreach ($gpu in $gpus) {
        if (-not $gpu -or -not $gpu.Name) { continue }
        $Results.Add([PSCustomObject]@{
            category   = "GPU-Info"
            name       = [string]$gpu.Name
            driver     = [string]$(if ($gpu.AdapterCompatibility) { $gpu.AdapterCompatibility } else { "N/A" })
            version    = [string]$(if ($gpu.DriverVersion) { $gpu.DriverVersion } else { "N/A" })
            date       = (Format-DriverDate $gpu.DriverDate)
            status     = if ($gpu.Status -eq "OK") { "OK" } else { [string]($gpu.Status) }
            signed     = $true
            instanceId = [string]$gpu.PNPDeviceID
        })
    }
} catch {}

try {
    $problemDevices = Get-PnpDevice -PresentOnly -ErrorAction SilentlyContinue |
        Where-Object { $_.Status -ne "OK" -and $_.FriendlyName }

    foreach ($p in $problemDevices) {
        $cat = Get-Category ([string]$p.Class)
        if (-not $cat) { continue }

        $existing = $false
        foreach ($r in $Results) {
            if ($r.name -eq $p.FriendlyName) {
                $r.status = "Problema"
                $existing = $true
                break
            }
        }

        if (-not $existing) {
            $Results.Add([PSCustomObject]@{
                category   = $cat
                name       = [string]$p.FriendlyName
                driver     = [string]$(if ($p.Manufacturer) { $p.Manufacturer } else { "Desconhecido" })
                version    = "Desconhecida"
                date       = ""
                status     = "Problema"
                signed     = $false
                instanceId = [string]$p.InstanceId
            })
        }
    }
} catch {}

foreach ($cat in @("GPU", "Chipset", "LAN", "Audio", "Storage")) {
    $has = $false
    foreach ($r in $Results) {
        if ($r.category -eq $cat) { $has = $true; break }
    }
    if (-not $has) {
        $Results.Add([PSCustomObject]@{
            category   = $cat
            name       = "Nenhum dispositivo detectado"
            driver     = "N/A"
            version    = "N/A"
            date       = ""
            status     = "Desconhecido"
            signed     = $false
            instanceId = ""
        })
    }
}

$Results.ToArray() | ConvertTo-Json -Compress -Depth 6
