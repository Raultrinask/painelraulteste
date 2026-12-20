param(
  [ValidateSet('probe','pin','status','restore')][string]$Action,
  [ipaddress]$Address,
  [ValidateRange(1,65535)][int]$Port = 443,
  [int]$Index = 0,
  [ipaddress]$Gateway = '0.0.0.0',
  [int]$Metric = 0
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$prefix = "$Address/32"

function Read-Paths {
  $interfaces = Get-NetIPInterface -AddressFamily IPv4 -ConnectionState Connected
  foreach ($route in (Get-NetRoute -AddressFamily IPv4 -DestinationPrefix '0.0.0.0/0' -PolicyStore ActiveStore)) {
    $adapter = $interfaces | Where-Object InterfaceIndex -eq $route.InterfaceIndex | Select-Object -First 1
    if (!$adapter -or $adapter.InterfaceIndex -eq 1) { continue }
    [pscustomobject]@{
      index = $adapter.InterfaceIndex
      name = $adapter.InterfaceAlias
      gateway = $route.NextHop
      cost = $route.RouteMetric + $adapter.InterfaceMetric
    }
  }
}

function Measure-Connect([int]$interfaceIndex) {
  $sock = [Net.Sockets.Socket]::new('InterNetwork','Stream','Tcp')
  try {
    # IP_UNICAST_IF expects the interface index in network byte order.
    $sock.SetSocketOption([Net.Sockets.SocketOptionLevel]::IP, [Net.Sockets.SocketOptionName]31, [Net.IPAddress]::HostToNetworkOrder($interfaceIndex))
    $watch = [Diagnostics.Stopwatch]::StartNew()
    $pending = $sock.BeginConnect($Address, $Port, $null, $null)
    if (!$pending.AsyncWaitHandle.WaitOne(1100)) { return }
    $sock.EndConnect($pending)
    $watch.Stop()
    [math]::Round($watch.Elapsed.TotalMilliseconds, 1)
  } catch [Net.Sockets.SocketException] {
    # Sem conexão TCP confirmada, não há uma medida válida.
  } finally { $sock.Dispose() }
}

function Invoke-Path {
  if ($Action -eq 'probe') {
    $paths = @(Read-Paths | Sort-Object cost | Group-Object index | ForEach-Object { $_.Group[0] } | Select-Object -First 6)
    foreach ($entry in $paths) { $entry | Add-Member -NotePropertyName samples -NotePropertyValue @() }
    for ($round=0; $round -lt 4; $round++) {
      foreach ($entry in $paths) {
        $ms = Measure-Connect $entry.index
        if ($null -ne $ms) { $entry.samples += $ms }
      }
    }
    return @{ paths = $paths }
  }

  $routes = @(Get-NetRoute -AddressFamily IPv4 -PolicyStore ActiveStore | Where-Object DestinationPrefix -eq $prefix)
  $own = @($routes | Where-Object { $_.InterfaceIndex -eq $Index -and $_.NextHop -eq $Gateway.ToString() -and $_.RouteMetric -eq $Metric -and $_.ValidLifetime.TotalSeconds -le 1801 })
  if ($Action -eq 'status') { return @{ active = ($own.Count -eq 1) } }

  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  if (!([Security.Principal.WindowsPrincipal]::new($identity)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    return @{ error = 'Abra o painel como administrador para alterar rotas.' }
  }
  if ($Action -eq 'restore') {
    if ($own.Count -eq 1) { $own[0] | Remove-NetRoute -Confirm:$false }
    return @{ active = $false }
  }
  if ($routes.Count) { return @{ error = 'Já existe uma rota específica para este IP. Nenhuma alteração foi feita.' } }
  $valid = @(Read-Paths | Where-Object { $_.index -eq $Index -and $_.gateway -eq $Gateway.ToString() })
  if (!$valid.Count -or $null -eq (Measure-Connect $Index)) { return @{ error = 'A conexão mudou ou não respondeu. Compare as rotas novamente.' } }
  $ttl = [timespan]::FromMinutes(30)
  $created = New-NetRoute -DestinationPrefix $prefix -InterfaceIndex $Index -NextHop $Gateway.ToString() -PolicyStore ActiveStore -RouteMetric $Metric -ValidLifetime $ttl -PreferredLifetime $ttl -Confirm:$false
  try {
    $selected = Find-NetRoute -RemoteIPAddress $Address.ToString() | Where-Object DestinationPrefix -eq $prefix
    if ($selected.InterfaceIndex -ne $Index -or $null -eq (Measure-Connect $Index)) { throw 'Falha ao confirmar a rota.' }
    return @{ active = $true }
  } catch {
    $created | Remove-NetRoute -Confirm:$false
    return @{ error = 'A rota não passou na verificação e foi revertida.' }
  }
}

try { Invoke-Path | ConvertTo-Json -Depth 5 -Compress }
catch { @{ error = $_.Exception.Message } | ConvertTo-Json -Compress }
