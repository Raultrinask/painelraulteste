param([Parameter(Mandatory=$true)][ValidateSet('link','ping')][string]$Mode)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)

function Measure-Host($address) {
  $ping = [Net.NetworkInformation.Ping]::new()
  $answered = $false
  try {
    for ($i = 0; $i -lt 50; $i++) {
      $time = $null
      try {
        $reply = $ping.Send($address, 1000)
        if ($reply.Status -eq 'Success') { $time = [int]$reply.RoundtripTime; $answered = $true }
      } catch { }
      $time
      # Roteador ou rede que bloqueia ping: não espera as 50 tentativas.
      if (!$answered -and $i -ge 4) { break }
      Start-Sleep -Milliseconds 100
    }
  } finally { $ping.Dispose() }
}

try {
  if ($Mode -eq 'link') {
    $adapters = @(Get-NetAdapter -Physical -ErrorAction Stop | Where-Object Status -eq 'Up' | ForEach-Object {
      $wired = [string]$_.PhysicalMediaType -eq '802.3'
      $gigabit = $false
      if ($wired) {
        # Valor 6 da palavra-chave padrão *SpeedDuplex é 1 Gb/s full duplex.
        $speed = Get-NetAdapterAdvancedProperty -Name $_.Name -RegistryKeyword '*SpeedDuplex' -ErrorAction SilentlyContinue
        $gigabit = [bool]($speed -and (@($speed.ValidRegistryValues) -contains '6' -or (@($speed.ValidDisplayValues) -join ' ') -match '\b1([.,]0)?\s*Gb|\b1000\s*Mb|\b2[.,]5\s*Gb'))
      }
      [pscustomobject]@{ name = $_.Name; device = $_.InterfaceDescription; wired = $wired; gigabit = $gigabit; mbps = [math]::Round([double]$_.ReceiveLinkSpeed / 1000000) }
    })
    # Só o texto da conexão atual. O Windows 11 24H2 pode negar sem a permissão de localização.
    $wifi = $null
    if (@($adapters | Where-Object { !$_.wired }).Count) {
      $wifi = [string]((& "$env:SystemRoot\System32\netsh.exe" wlan show interfaces 2>$null) -match '^\s*(Band|Banda|Channel|Canal|Signal|Sinal)\s*:' -join "`n")
    }
    $result = @{ ok = $true; adapters = $adapters; wifi = $wifi }
  } else {
    $route = Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue | Sort-Object { $_.RouteMetric + $_.InterfaceMetric } | Select-Object -First 1
    $router = @()
    if ($route -and $route.NextHop -ne '0.0.0.0') { $router = @(Measure-Host $route.NextHop) }
    $result = @{ ok = $true; router = $router; internet = @(Measure-Host '1.1.1.1') }
  }
} catch { $result = @{ ok = $false; error = $_.Exception.Message } }
$result | ConvertTo-Json -Depth 4 -Compress
