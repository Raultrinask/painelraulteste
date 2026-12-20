# Scan-Network.ps1
# Script de diagnóstico real de rede (apenas adaptadores ativos Up).

[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$ErrorActionPreference = 'SilentlyContinue'

$Results = @{}

$upAdapters = @(Get-NetAdapter | Where-Object { $_.Status -eq "Up" })
$upIndexes = @($upAdapters | ForEach-Object { $_.ifIndex })

# 1. Conectividade Internet
try {
    $ping = Test-Connection -ComputerName 8.8.8.8 -Count 1 -Quiet
    $Results["internet"] = @{ status = if ($ping) { "Conectada" } else { "Desconectada" }; ok = [bool]$ping }
} catch {
    $Results["internet"] = @{ status = "Erro"; ok = $false }
}

# 2. Gateway Padrão ativo
try {
    $gw = (Get-NetRoute -DestinationPrefix 0.0.0.0/0 -ErrorAction SilentlyContinue | Sort-Object RouteMetric | Select-Object -First 1).NextHop
    $Results["gateway"] = @{ status = if ($gw) { "OK ($gw)" } else { "Não encontrado" }; ok = [bool]$gw }
} catch {
    $Results["gateway"] = @{ status = "Erro"; ok = $false }
}

# 3. DNS exclusivamente de adaptadores ativos (Up)
try {
    $dnsList = @()
    if ($upIndexes.Count -gt 0) {
        $dnsList = @(Get-DnsClientServerAddress -InterfaceIndex $upIndexes -AddressFamily IPv4 | ForEach-Object { $_.ServerAddresses } | Where-Object { $_ } | Select-Object -Unique)
    }
    $Results["dns"] = @{ status = if ($dnsList.Count -gt 0) { "OK ($($dnsList -join ', '))" } else { "DHCP / Não configurado" }; ok = ($dnsList.Count -gt 0) }
} catch {
    $Results["dns"] = @{ status = "Erro"; ok = $false }
}

# 4. Catálogo real WinSock2 + adaptadores ativos
try {
    $catalogPath = "HKLM:\SYSTEM\CurrentControlSet\Services\WinSock2\Parameters\Protocol_Catalog9\Catalog_Entries"
    $entries = @(Get-ChildItem -Path $catalogPath -ErrorAction SilentlyContinue)
    $adapterSummary = if ($upAdapters.Count -gt 0) { "$($upAdapters.Count) adaptador(es) ativo(s)" } else { "Nenhum adaptador ativo" }
    $winsockOk = ($entries.Count -gt 0 -and $upAdapters.Count -gt 0)
    $Results["winsock"] = @{ status = if ($entries.Count -gt 0) { "Catálogo íntegro ($($entries.Count) entradas) | $adapterSummary" } else { "Catálogo indisponível" }; ok = [bool]$winsockOk }
} catch {
    $Results["winsock"] = @{ status = "Erro"; ok = $false }
}

# 5. Proxy Windows
try {
    $proxy = Get-ItemProperty "HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings" -Name ProxyEnable -ErrorAction SilentlyContinue
    $Results["proxy"] = @{ status = if ($proxy.ProxyEnable -eq 1) { "Ativado" } else { "Desativado" }; ok = $true }
} catch {
    $Results["proxy"] = @{ status = "Desconhecido"; ok = $false }
}

$Results | ConvertTo-Json -Compress
