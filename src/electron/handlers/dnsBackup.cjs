const fs = require("node:fs");
const net = require("node:net");

function preflight(index, guid) {
  if (!Number.isSafeInteger(index) || index < 1) throw Error("Adaptador inválido.");
  if (guid !== undefined && !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(guid)) throw Error("Identidade de rede inválida.");
  return `
    $ErrorActionPreference = 'Stop'
    $adapter = Get-NetAdapter -InterfaceIndex ${index} -ErrorAction Stop
    $guid = ([guid]$adapter.InterfaceGuid).ToString()
    ${guid ? `if ($guid -ne '${guid}') { throw 'O adaptador de rede mudou.' }` : ""}
    $policy = Get-ItemProperty -LiteralPath 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\DNSClient' -ErrorAction SilentlyContinue
    if ($policy.NameServer -or (Get-DnsClientNrptPolicy -Effective -ErrorAction Stop)) { throw 'DNS gerenciado por política.' }
    $v4 = Get-DnsClientServerAddress -InterfaceIndex ${index} -AddressFamily IPv4
    $v6 = Get-DnsClientServerAddress -InterfaceIndex ${index} -AddressFamily IPv6
  `;
}

function capture(index) {
  return preflight(index) + `
    if ($adapter.Status -ne 'Up') { throw 'Adaptador desconectado.' }
    function UsesAutomaticDns($protocol) {
      $key = "HKLM:\\SYSTEM\\CurrentControlSet\\Services\\$protocol\\Parameters\\Interfaces\\{$guid}"
      if (!(Test-Path -LiteralPath $key)) { return $true }
      $config = Get-ItemProperty -LiteralPath $key
      return [string]::IsNullOrWhiteSpace($config.NameServer)
    }
    [PSCustomObject]@{
      ifIndex = [int]$adapter.ifIndex
      guid = $guid
      adapterName = [string]$adapter.Name
      servers = @($v4.ServerAddresses | Where-Object { $_ })
      serversIpv6 = @($v6.ServerAddresses | Where-Object { $_ })
      isDhcp = (UsesAutomaticDns 'Tcpip')
      auto6 = (UsesAutomaticDns 'Tcpip6')
    } | ConvertTo-Json -Compress
  `;
}

function restore(index, saved) {
  if (saved?.ifIndex !== index || !saved.guid) throw Error("Não há backup compatível para este adaptador.");
  let script = preflight(index, saved.guid);
  for (const [family,auto,servers] of [[4,saved.isDhcp,saved.servers],[6,saved.auto6,saved.serversIpv6]]) {
    if (typeof auto !== "boolean" || !Array.isArray(servers) || (!auto && !servers.length) ||
        !servers.every(ip=> net.isIP(ip)===family && /^[a-fA-F0-9:.]+(?:%\d+)?$/.test(ip))) {
      throw Error("Dados de restauração inválidos.");
    }
    const list = "@("+servers.map(ip=>"'"+ip+"'").join(",")+")";
    script += `
      if ($v${family}) {
        Set-DnsClientServerAddress -InputObject $v${family} ${auto ? "-ResetServerAddresses" : "-ServerAddresses "+list} -ErrorAction Stop
      }${auto ? "" : " else { throw 'Família de IP indisponível.' }"}
    `;
  }
  return script + `
    Start-Sleep -Milliseconds 250
    $check4 = @(Get-DnsClientServerAddress -InterfaceIndex ${index} -AddressFamily IPv4 | ForEach-Object { $_.ServerAddresses })
    $check6 = @(Get-DnsClientServerAddress -InterfaceIndex ${index} -AddressFamily IPv6 | ForEach-Object { $_.ServerAddresses })
    ${saved.isDhcp ? "" : `if (($check4 -join ',') -ne '${saved.servers.join(",")}') { throw 'Falha ao confirmar IPv4.' }`}
    ${saved.auto6 ? "" : `if (($check6 -join ',') -ne '${saved.serversIpv6.join(",")}') { throw 'Falha ao confirmar IPv6.' }`}
    [PSCustomObject]@{ok=$true; mode='previous'; adapterName=$adapter.Name; servers=$check4; appliedServers=$check4} | ConvertTo-Json -Compress
  `;
}

function save(file,index,backup) {
  restore(index,backup);
  fs.writeFileSync(file+".tmp",JSON.stringify({...backup,timestamp:new Date().toISOString()}));
  fs.renameSync(file+".tmp",file);
}
module.exports={preflight,capture,restore,save};
