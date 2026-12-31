// Ferramentas da última aba da Rede. Cada uma confirma o resultado no Windows antes de dizer que deu certo.
const IPCONFIG = `& "$env:SystemRoot\\System32\\ipconfig.exe"`;
const NETSH = `& "$env:SystemRoot\\System32\\netsh.exe"`;
const FLUSH_QUIET = `\n    ${IPCONFIG} /flushdns | Out-Null\n`;
const FLUSH = `
  ${IPCONFIG} /flushdns | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'O Windows não limpou o cache DNS. Confira se o serviço Cliente DNS está ligado.' }
`;
// Leitura pelo .NET: não depende do WMI nem de administrador.
const NICS = `$nics = @([Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() |
    Where-Object { $_.OperationalStatus -eq 'Up' -and $_.NetworkInterfaceType -ne 'Loopback' -and $_.Supports('IPv4') })`;
const ipv4Of = nic => `@(${nic}.GetIPProperties().UnicastAddresses | Where-Object { $_.Address.AddressFamily -eq 'InterNetwork' } | ForEach-Object { $_.Address.ToString() })`;

const RESTART = "Reinicie o PC para concluir.";

function createNetworkTools({ runScript, runAsAdmin, isAdmin, exec }) {
  async function flushDns() {
    // Até o Windows 11 25H2 não precisa de permissão. Versões mais novas exigem administrador.
    try {
      await exec("ipconfig", ["/flushdns"], { windowsHide: true, timeout: 10_000 });
    } catch (_) {
      if (await isAdmin()) throw Error("O Windows não limpou o cache DNS. Confira se o serviço Cliente DNS está ligado.");
      await runAsAdmin(FLUSH);
    }
    return { ok: true, output: "Cache DNS limpo." };
  }

  async function inspect(name) {
    return JSON.parse(await runScript(`
      ${NICS}
      $nic = $nics | Where-Object { $_.Name -eq '${name.replace(/'/g, "''")}' } | Select-Object -First 1
      if (-not $nic) { throw 'Adaptador desconectado ou não encontrado. Atualize a tela de rede.' }
      @{ dhcp = [bool]$nic.GetIPProperties().GetIPv4Properties().IsDhcpEnabled } | ConvertTo-Json -Compress
    `));
  }

  async function renewIp({ adapterName } = {}) {
    const name = String(adapterName || "").trim();
    if (!/^[\p{L}\p{N}][\p{L}\p{N} ._()#-]{0,127}$/u.test(name)) return { ok: false, error: "Nome de adaptador inválido." };
    if (!(await inspect(name)).dhcp) {
      return { ok: false, fixedIp: true, error: `${name} usa IP fixo, então não há o que renovar. Nada foi alterado.` };
    }
    await runAsAdmin(`
      ${IPCONFIG} /renew '${name}' | Out-Null
      $code = $LASTEXITCODE
      ${NICS}
      $nic = $nics | Where-Object { $_.Name -eq '${name}' } | Select-Object -First 1
      $ips = if ($nic) { ${ipv4Of("$nic")} } else { @() }
      if ($code -ne 0 -or -not @($ips | Where-Object { $_ -notlike '169.254.*' }).Count) {
        throw 'O roteador não entregou um endereço novo. Confira o cabo ou o Wi-Fi e reinicie o roteador.'
      }
    `, { timeoutMs: 90_000 });
    return { ok: true, output: "Endereço IP renovado." };
  }

  async function resetWinsock() {
    await runAsAdmin(`
      ${NETSH} winsock reset | Out-Null
      if ($LASTEXITCODE -ne 0) { throw "O Windows não redefiniu o Winsock (código $LASTEXITCODE)." }
    `, { timeoutMs: 60_000 });
    return { ok: true, output: RESTART };
  }

  async function resetTcpip() {
    // O netsh devolve erro quando uma única chave é protegida pelo Windows, mesmo com as demais redefinidas.
    // Os itens concluídos terminam em "OK!" em qualquer idioma.
    const done = Number(await runAsAdmin(`
      $lines = @(${NETSH} int ip reset)
      $code = $LASTEXITCODE
      $done = @($lines | Where-Object { $_ -match 'OK!' }).Count
      if ($code -ne 0 -and $done -eq 0) { throw "O Windows não redefiniu o TCP/IP (código $code)." }
      $done
    `, { timeoutMs: 60_000 }));
    return { ok: true, items: done, output: RESTART };
  }

  async function fixedIpAdapters() {
    const found = JSON.parse(await runScript(`
      ${NICS}
      $names = @($nics | Where-Object { -not $_.GetIPProperties().GetIPv4Properties().IsDhcpEnabled -and ${ipv4Of("$_")}.Count } | ForEach-Object { $_.Name })
      ConvertTo-Json -InputObject $names -Compress
    `));
    return Array.isArray(found) ? found : [found];
  }

  return { flushDns, renewIp, resetWinsock, resetTcpip, fixedIpAdapters };
}

module.exports = { createNetworkTools, FLUSH_QUIET };
