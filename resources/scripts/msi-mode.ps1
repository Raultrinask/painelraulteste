param(
  [Parameter(Mandatory=$true)][ValidateSet('inspect','on','restore')][string]$Mode,
  [string]$Id = '',
  [string]$Previous = ''
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)

function Get-MsiKey([string]$device) { "HKLM:\SYSTEM\CurrentControlSet\Enum\$device\Device Parameters\Interrupt Management\MessageSignaledInterruptProperties" }
function Read-Msi([string]$device) { (Get-ItemProperty -LiteralPath (Get-MsiKey $device) -Name MSISupported -ErrorAction SilentlyContinue).MSISupported }

try {
  if ($Mode -eq 'inspect') {
    # Interrupção por mensagem aparece com número negativo, lido aqui como um valor acima de 2 bilhões.
    $irqs = @{}
    foreach ($link in @(Get-CimInstance -ClassName Win32_PnPAllocatedResource -ErrorAction Stop)) {
      if ($link.Antecedent.CimClass.CimClassName -ne 'Win32_IRQResource') { continue }
      $key = [string]$link.Dependent.DeviceID
      $irqs[$key] = @($irqs[$key] | Where-Object { $null -ne $_ }) + [int64][uint32]$link.Antecedent.IRQNumber
    }
    $devices = @(Get-PnpDevice -Class Display, Net -PresentOnly -ErrorAction SilentlyContinue | Where-Object { $_.InstanceId -like 'PCI\*' -and $_.Status -eq 'OK' } | ForEach-Object {
      $support = (Get-PnpDeviceProperty -InstanceId $_.InstanceId -KeyName '{3AB22E31-8264-4B4E-9AF5-A8D2D8E33E62} 14' -ErrorAction SilentlyContinue).Data
      $list = @($irqs[$_.InstanceId] | Where-Object { $null -ne $_ })
      $active = if (!$list.Count) { 'unknown' } elseif (@($list | Where-Object { $_ -ge 2147483648 }).Count) { 'msi' } else { 'line' }
      @{ id = $_.InstanceId; name = $_.FriendlyName; kind = [string]$_.Class; support = [int]$support; active = $active; value = (Read-Msi $_.InstanceId) }
    })
    $result = @{ ok = $true; devices = @($devices) }
  } else {
    if ($Id -notmatch '^PCI\\[A-Za-z0-9&_\\.-]+$' -or !(Test-Path -LiteralPath "HKLM:\SYSTEM\CurrentControlSet\Enum\$Id")) { throw 'Dispositivo não encontrado.' }
    $key = Get-MsiKey $Id
    if ($Mode -eq 'on') {
      if (!(Test-Path -LiteralPath $key)) { New-Item -Path $key -Force | Out-Null }
      New-ItemProperty -LiteralPath $key -Name MSISupported -PropertyType DWord -Value 1 -Force | Out-Null
      if ((Read-Msi $Id) -ne 1) { throw 'O Windows não confirmou o modo MSI.' }
    } elseif ($Previous -eq '') {
      Remove-ItemProperty -LiteralPath $key -Name MSISupported -ErrorAction SilentlyContinue
      if ($null -ne (Read-Msi $Id)) { throw 'O valor original não foi restaurado.' }
    } else {
      New-ItemProperty -LiteralPath $key -Name MSISupported -PropertyType DWord -Value ([int]$Previous) -Force | Out-Null
      if ((Read-Msi $Id) -ne [int]$Previous) { throw 'O valor original não foi restaurado.' }
    }
    $result = @{ ok = $true }
  }
} catch { $result = @{ ok = $false; error = $_.Exception.Message } }
$result | ConvertTo-Json -Depth 4 -Compress
