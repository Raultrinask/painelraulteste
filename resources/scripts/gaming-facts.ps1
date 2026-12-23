# Só leitura: junta os fatos usados nas dicas para este PC.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)

function Read-Value($path, $name) { (Get-ItemProperty -LiteralPath $path -Name $name -ErrorAction SilentlyContinue).$name }
function Test-Package($name) {
  try { [bool](Get-AppxPackage -Name $name -ErrorAction Stop) } catch { $null }
}

try {
  $names = 'NVIDIA Overlay', 'NVIDIA Share', 'AMDRSServ', 'RTSS', 'Overwolf', 'Medal', 'MedalEncoder', 'Discord', 'steam', 'obs64'
  $running = @(Get-Process -Name $names -ErrorAction SilentlyContinue | Select-Object -ExpandProperty ProcessName -Unique)
  $vcache = Get-Service -Name 'amd3dvcacheSvc' -ErrorAction SilentlyContinue
  $drive = [IO.DriveInfo]::new($env:SystemDrive)
  $result = @{
    ok = $true
    build = [int](Read-Value 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion' 'CurrentBuildNumber')
    gameBar = Test-Package 'Microsoft.XboxGamingOverlay'
    xboxApp = Test-Package 'Microsoft.GamingApp'
    gameMode = (Read-Value 'HKCU:\Software\Microsoft\GameBar' 'AutoGameModeEnabled') -ne 0
    capture = (Read-Value 'HKCU:\Software\Microsoft\Windows\CurrentVersion\GameDVR' 'HistoricalCaptureEnabled') -eq 1
    vcache = if ($vcache) { [string]$vcache.Status } else { $null }
    running = $running
    laptop = (Get-CimInstance -ClassName Win32_ComputerSystem -Property PCSystemType -ErrorAction SilentlyContinue).PCSystemType -eq 2
    freeGb = [math]::Floor($drive.AvailableFreeSpace / 1GB)
  }
} catch { $result = @{ ok = $false; error = $_.Exception.Message } }
$result | ConvertTo-Json -Depth 3 -Compress
