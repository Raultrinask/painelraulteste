# ============================================================
# SSD/SATA Optimization — Otimização segura de storage
# - Sem NtfsDisable8dot3NameCreation global (compatibilidade preservada)
# - Usa fsutil behavior set disablelastaccess 1 (padrão Windows)
# - Backups em ProgramData\RaulOtimizacao\Backups
# ============================================================
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = New-Object Security.Principal.WindowsPrincipal($identity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    @{ ok = $false; needsAdmin = $true; message = "Esta otimização requer o painel executado como Administrador." } | ConvertTo-Json -Compress
    exit 1
}

$details = New-Object System.Collections.Generic.List[string]

try {
    $timestamp = Get-Date -Format "yyyyMMdd_HHmmss"
    $backupDir = Join-Path $env:ProgramData "RaulOtimizacao\Backups\ssd_$timestamp"
    if (-not (Test-Path $backupDir)) { New-Item -ItemType Directory -Path $backupDir -Force | Out-Null }

    $regPaths = @(
        "HKLM\SYSTEM\CurrentControlSet\Control\Storage",
        "HKLM\SYSTEM\CurrentControlSet\Control\FileSystem",
        "HKLM\SYSTEM\CurrentControlSet\Services\storahci\Parameters"
    )

    $backedUp = 0
    foreach ($rp in $regPaths) {
        $dest = Join-Path $backupDir (($rp -replace '[\\:]', '_') + ".reg")
        $proc = Start-Process reg.exe -ArgumentList @("export", $rp, "`"$dest`"", "/y") -NoNewWindow -PassThru -Wait -ErrorAction SilentlyContinue
        if ($proc -and $proc.ExitCode -eq 0) { $backedUp++ }
    }
    $details.Add("Backups de registro salvos: $backedUp/3 em $backupDir")

    # Desativa atualização de último acesso via fsutil oficial (valor 1 = gerenciado pelo sistema, desativado)
    $fsutilFailed = $false
    $fsutilError = $null
    $fsutilOut = & fsutil.exe behavior set disablelastaccess 1 2>&1
    if ($LASTEXITCODE -eq 0) {
        $details.Add("fsutil disablelastaccess=1 aplicado (I/O desnecessário em SSD reduzido)")
    } else {
        $fsutilFailed = $true
        $fsutilError = ($fsutilOut | Out-String).Trim()
        $details.Add("Falha ao aplicar fsutil disablelastaccess (código $LASTEXITCODE): $fsutilError")
    }

    # TRIM apenas em volumes SSD elegíveis (SATA / NVMe / RAID)
    $disks = Get-PhysicalDisk | Where-Object {
        $_.MediaType -eq 'SSD' -and $_.BusType -in @('SATA', 'NVMe', 'RAID', 'SAS', 'Spaces')
    }
    $otimizados = 0
    $trimFailures = New-Object System.Collections.Generic.List[string]

    foreach ($disk in $disks) {
        $volumes = Get-Partition -DiskNumber $disk.DeviceID -ErrorAction SilentlyContinue | Get-Volume -ErrorAction SilentlyContinue
        foreach ($v in $volumes) {
            if ($v.DriveLetter) {
                try {
                    Optimize-Volume -DriveLetter $v.DriveLetter -ReTrim -Verbose:$false -ErrorAction Stop
                    $otimizados++
                    $details.Add("TRIM aplicado em $($v.DriveLetter): (SSD $($disk.BusType))")
                } catch {
                    $trimFailures.Add("$($v.DriveLetter): $($_.Exception.Message)")
                }
            }
        }
    }

    if ($otimizados -eq 0 -and $trimFailures.Count -eq 0) {
        $details.Add("Nenhum SSD SATA/NVMe/RAID adicional requerendo TRIM no momento")
    }

    if ($fsutilFailed -or $trimFailures.Count -gt 0) {
        if ($trimFailures.Count -gt 0) { $details.AddRange($trimFailures) }
        $errMsg = if ($fsutilFailed -and $trimFailures.Count -gt 0) {
            "Falha no fsutil disablelastaccess e no TRIM de $($trimFailures.Count) volume(s)."
        } elseif ($fsutilFailed) {
            "Falha ao aplicar fsutil disablelastaccess: $fsutilError"
        } else {
            "Houve falha no TRIM de $($trimFailures.Count) volume(s)."
        }
        @{ ok = $false; message = $errMsg; fsutilFailed = $fsutilFailed; trimFailures = $trimFailures.ToArray(); details = $details.ToArray() } | ConvertTo-Json -Compress -Depth 4
        exit 1
    }

    @{ ok = $true; message = "Otimização NTFS (LastAccess) e TRIM executados nos SSDs elegíveis."; details = $details.ToArray() } | ConvertTo-Json -Compress -Depth 4
    exit 0
}
catch {
    @{ ok = $false; message = "Falha na otimização: $($_.Exception.Message)"; details = $details.ToArray() } | ConvertTo-Json -Compress -Depth 4
    exit 1
}
