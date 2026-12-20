const { execFile } = require("child_process");
const util = require("util");
const fs = require("fs");
const path = require("path");
const os = require("os");
const net = require("net");
const crypto = require("crypto");
const { Resolver } = require("dns").promises;
const execPromise = util.promisify(execFile);
const { getPowerShellPath } = require("./_powershell.cjs");

let checkEntitlement = null;
try {
  const entMod = require("./entitlements.cjs");
  checkEntitlement = entMod.checkEntitlement;
} catch (_) {}

// ============================================================
// RAUL OTIMIZAÇÃO — MÓDULO DE REDE & DNS UNIVERSAL v7.1
// Catálogo completo de provedores DNS com suporte IPv4 e IPv6
// ============================================================
const DNS_PROVIDERS = [
  {
    id: "google",
    name: "Google Public DNS",
    primary: "8.8.8.8",
    secondary: "8.8.4.4",
    primaryIpv6: "2001:4860:4860::8888",
    secondaryIpv6: "2001:4860:4860::8844",
    note: "Alta velocidade, alcance global e estabilidade comprovada"
  },
  {
    id: "cloudflare",
    name: "Cloudflare (1.1.1.1)",
    primary: "1.1.1.1",
    secondary: "1.0.0.1",
    primaryIpv6: "2606:4700:4700::1111",
    secondaryIpv6: "2606:4700:4700::1001",
    note: "Foco absoluto em latência mínima e privacidade rigorosa"
  },
  {
    id: "cloudflare-sec",
    name: "Cloudflare Security",
    primary: "1.1.1.2",
    secondary: "1.0.0.2",
    primaryIpv6: "2606:4700:4700::1112",
    secondaryIpv6: "2606:4700:4700::1002",
    note: "Bloqueio automático de malware, phishing e botnets"
  },
  {
    id: "opendns",
    name: "OpenDNS (Cisco)",
    primary: "208.67.222.222",
    secondary: "208.67.220.220",
    primaryIpv6: "2620:119:35::35",
    secondaryIpv6: "2620:119:53::53",
    note: "Infraestrutura Cisco de alta confiabilidade e resiliência"
  },
  {
    id: "opendns-family",
    name: "OpenDNS FamilyShield",
    primary: "208.67.222.123",
    secondary: "208.67.220.123",
    note: "Proteção avançada para famílias com bloqueio de conteúdo nocivo"
  },
  {
    id: "quad9",
    name: "Quad9 (Segurança)",
    primary: "9.9.9.9",
    secondary: "149.112.112.112",
    primaryIpv6: "2620:fe::fe",
    secondaryIpv6: "2620:fe::9",
    note: "Bloqueio inteligente de ameaças cibernéticas com inteligência global"
  },
  {
    id: "quad9-unsec",
    name: "Quad9 Unsecured",
    primary: "9.9.9.10",
    secondary: "149.112.112.10",
    note: "Sem filtragem de conteúdo ou listas de bloqueio"
  },
  {
    id: "adguard",
    name: "AdGuard DNS",
    primary: "94.140.14.14",
    secondary: "94.140.15.15",
    primaryIpv6: "2a10:50c0::ad1:ff",
    secondaryIpv6: "2a10:50c0::ad2:ff",
    note: "Bloqueio nativo no nível de rede para anúncios e telemetria"
  },
  {
    id: "adguard-unfiltered",
    name: "AdGuard Unfiltered",
    primary: "94.140.14.140",
    secondary: "94.140.14.141",
    note: "Servidores rápidos sem bloqueio de publicidade"
  },
  {
    id: "nextdns",
    name: "NextDNS",
    primary: "45.90.28.0",
    secondary: "45.90.30.0",
    primaryIpv6: "2a07:a8c0::",
    secondaryIpv6: "2a07:a8c1::",
    note: "DNS moderno de baixíssima latência com infraestrutura Anycast"
  }
];

let activeNetworkApp = null;

function resolveElectronApp(providedApp) {
  if (providedApp && typeof providedApp.getPath === "function") return providedApp;
  if (activeNetworkApp && typeof activeNetworkApp.getPath === "function") return activeNetworkApp;
  try {
    const electronMod = require("electron");
    if (electronMod?.app && typeof electronMod.app.getPath === "function") {
      return electronMod.app;
    }
  } catch (_) {}
  return null;
}

// Diretório para persistência de backups de configuração de DNS
function getBackupDir(app) {
  const resolvedApp = resolveElectronApp(app);
  let baseDir = null;
  if (resolvedApp) {
    try {
      baseDir = resolvedApp.getPath("userData");
    } catch (_) {}
  }
  const dir = baseDir
    ? path.join(baseDir, "network-backups")
    : path.join(process.env.APPDATA || path.join(process.env.USERPROFILE || "", ".config"), "raul-otimizador", "network-backups");
  if (!fs.existsSync(dir)) {
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch (_) {}
  }
  return dir;
}

// ============================================================
// CENTRAL DE REGISTRO DE AUDITORIA DNS (Status 1 / 0)
// 1 = DNS aplicado e verificação confirmada no Windows
// 0 = Falha na execução ou divergência de endereços
// ============================================================
const MAX_AUDIT_BYTES = 512 * 1024;

function rotateIfOversizedSync(filePath) {
  try {
    if (fs.existsSync(filePath) && fs.statSync(filePath).size > MAX_AUDIT_BYTES) {
      fs.renameSync(filePath, `${filePath}.old`);
    }
  } catch (_) {}
}

function writeDnsAuditLog(entry, app) {
  try {
    const backupDir = getBackupDir(app);
    const auditLogFile = path.join(backupDir, "dns-audit.log");
    const auditJsonlFile = path.join(backupDir, "dns-audit.jsonl");

    rotateIfOversizedSync(auditLogFile);
    rotateIfOversizedSync(auditJsonlFile);

    const requested = Array.isArray(entry.requestedServers) ? entry.requestedServers.join(", ") : String(entry.requestedServers || "");
    const applied = Array.isArray(entry.appliedServers) ? entry.appliedServers.join(", ") : String(entry.appliedServers || "");

    const humanLine = `[${entry.timestamp}] STATUS=${entry.status} | PROVEDOR=${entry.providerId || "N/A"} (${entry.providerName || "N/A"}) | SOLICITADO=[${requested}] | ADAPTADOR=${entry.adapterName || "ifIndex " + entry.ifIndex} (ifIndex:${entry.ifIndex}) | APLICADO=[${applied}] | RESOLUCAO=${entry.resolutionOk ? "OK" : "FALHA"} | DURACAO=${entry.durationMs || 0}ms${entry.errorMessage ? ` | ERRO=${entry.errorMessage}` : ""}\n`;

    fs.appendFileSync(auditLogFile, humanLine, "utf8");
    fs.appendFileSync(auditJsonlFile, JSON.stringify(entry) + "\n", "utf8");
  } catch (logErr) {
    console.error("[DNS Audit Log Error]", logErr);
  }
}

function escapePsSingleQuoted(str) {
  return String(str || "").replace(/'/g, "''");
}

// Execução segura de scripts PowerShell com elevação sob demanda (Verb RunAs)
async function executePowerShellScriptSafe(psScript) {
  try {
    const { stdout } = await execPromise(
      getPowerShellPath(),
      ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", psScript],
      { windowsHide: true, maxBuffer: 2 * 1024 * 1024, timeout: 12000 }
    );
    return stdout;
  } catch (directErr) {
    const msg = String(directErr?.stderr || directErr?.stdout || directErr?.message || "");
    const isPermissionError = /access is denied|acesso negado|administrat|permiss|recurso CIM|PermissionDenied|requires elevation|requer eleva/i.test(msg);
    if (!isPermissionError) {
      throw directErr;
    }

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "raul-dns-"));
    const nonce = crypto.randomBytes(8).toString("hex");
    const tmpScript = path.join(tmpDir, `run_${nonce}.ps1`);
    const tmpOut = path.join(tmpDir, `out_${nonce}.txt`);
    const safeOut = escapePsSingleQuoted(tmpOut);
    const safeErrOut = escapePsSingleQuoted(`${tmpOut}.err`);

    const wrappedScript = `$ErrorActionPreference = 'Stop'\ntry {\n  $out = & {\n${psScript}\n  }\n  Set-Content -Path '${safeOut}' -Value $out -Encoding utf8\n} catch {\n  Set-Content -Path '${safeErrOut}' -Value $_.Exception.Message -Encoding utf8\n  throw\n}`;
    fs.writeFileSync(tmpScript, wrappedScript, "utf8");

    try {
      const psExe = escapePsSingleQuoted(getPowerShellPath());
      const safeScript = escapePsSingleQuoted(tmpScript);
      const launcherPs = `Start-Process -FilePath '${psExe}' -ArgumentList @('-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File','${safeScript}') -Verb RunAs -Wait`;
      const encodedLauncher = Buffer.from(launcherPs, "utf16le").toString("base64");

      await execPromise(
        getPowerShellPath(),
        ["-NoLogo", "-NoProfile", "-NonInteractive", "-EncodedCommand", encodedLauncher],
        { windowsHide: true, timeout: 15000 }
      );

      if (fs.existsSync(tmpOut)) {
        const outData = fs.readFileSync(tmpOut, "utf8");
        return outData;
      }
      if (fs.existsSync(`${tmpOut}.err`)) {
        const errData = fs.readFileSync(`${tmpOut}.err`, "utf8");
        throw new Error(errData || "Falha na execução privilegiada do PowerShell.");
      }
      throw directErr;
    } finally {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch (_) {}
    }
  }
}

// Reversão de segurança da configuração de DNS
const dnsBackup = require("./dnsBackup.cjs");

async function rollbackDnsConfig(index, backup) {
  try {
    const output = await executePowerShellScriptSafe(dnsBackup.restore(index,backup));
    if (!JSON.parse(output).ok) throw new Error();
    await execPromise("ipconfig", ["/flushdns"], {windowsHide:true, timeout:8000}).catch(()=>{});
  } catch {
    throw new Error("Falha ao confirmar a restauração. Verifique o adaptador e use Restaurar DNS anterior.");
  }
}

// Validação estrita de IPv4 e IPv6 via Node net.isIPv4 / net.isIPv6
function isValidIPv4(ip) {
  return typeof ip === "string" && net.isIPv4(ip.trim());
}

function isValidIPv6(ip) {
  if (typeof ip !== "string") return false;
  const trimmed = ip.trim();
  return /^[0-9a-fA-F:]+$/.test(trimmed) && net.isIPv6(trimmed);
}

// Mede latência TCP na porta 53 (DNS) ou 443 com precisão
function pingTcp(ip, port = 53, timeout = 1200) {
  return new Promise((resolve) => {
    const start = performance.now();
    const socket = new net.Socket();
    let done = false;

    socket.setTimeout(timeout);
    socket.connect(port, ip, () => {
      done = true;
      const t = Math.round(performance.now() - start);
      socket.destroy();
      resolve(t);
    });

    socket.on("error", () => {
      if (!done) {
        done = true;
        socket.destroy();
        resolve(null);
      }
    });

    socket.on("timeout", () => {
      if (!done) {
        done = true;
        socket.destroy();
        resolve(null);
      }
    });
  });
}

const { runStability, historyStore } = require("./dnsStability.cjs");


module.exports = {
  DNS_PROVIDERS,
  registerNetworkHandlers: (ipcMain, getScriptPath, getWin, app) => {
    const resolvedApp = resolveElectronApp(app);
    if (resolvedApp) activeNetworkApp = resolvedApp;

    // ========================================================
    let cachedNetworkDetails = null;
    let lastNetworkDetailsQuery = 0;
    let inFlightNetworkDetails = null;

    // 1. ROTA DA CONEXÃO & DETALHES COMPLETOS (Cache 15s)
    // ========================================================
    ipcMain.handle("network:get-details", async (_event, payload) => {
      const force = Boolean(payload?.force);
      const now = Date.now();

      if (!force && cachedNetworkDetails && now - lastNetworkDetailsQuery < 15_000) {
        return cachedNetworkDetails;
      }

      if (inFlightNetworkDetails) {
        return inFlightNetworkDetails;
      }

      inFlightNetworkDetails = (async () => {
        const psScript = `
        $ErrorActionPreference = 'SilentlyContinue'
        $route = Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue | Sort-Object RouteMetric | Select-Object -First 1
        $ifIndex = if ($route) { [int]$route.InterfaceIndex } else {
          $up = Get-NetAdapter -ErrorAction SilentlyContinue | Where-Object { $_.Status -eq 'Up' } | Select-Object -First 1
          if ($up) { [int]$up.ifIndex } else { 0 }
        }

        $adapter = if ($ifIndex -gt 0) { Get-NetAdapter -InterfaceIndex $ifIndex -ErrorAction SilentlyContinue } else { $null }
        $ip = if ($ifIndex -gt 0) {
          (Get-NetIPAddress -InterfaceIndex $ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue | Select-Object -First 1).IPAddress
        } else { "" }

        $dnsAddresses = if ($ifIndex -gt 0) {
          @(Get-DnsClientServerAddress -InterfaceIndex $ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue | Select-Object -ExpandProperty ServerAddresses)
        } else { @() }

        $dhcpEnabled = $true
        if ($adapter -and $adapter.InterfaceGuid) {
          $ifGuid = $adapter.InterfaceGuid
          $regIf = Get-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters\\Interfaces\\$ifGuid" -ErrorAction SilentlyContinue
          $ns = if ($regIf -and $regIf.NameServer) { ([string]$regIf.NameServer).Trim() } else { "" }
          $pns = if ($regIf -and $regIf.ProfileNameServer) { ([string]$regIf.ProfileNameServer).Trim() } else { "" }
          $dhcpEnabled = (-not $ns -and -not $pns)
        }

        $desc = if ($adapter) { [string]$adapter.InterfaceDescription } else { "" }
        $name = if ($adapter) { [string]$adapter.Name } else { "" }
        $mType = "Ethernet"
        if ($desc -match "Wi-Fi|Wireless|802\.11" -or $name -match "Wi-Fi") {
          $mType = "Wi-Fi"
        } elseif ($desc -match "Virtual|TAP|Hyper-V|VPN|vEthernet" -or $name -match "vEthernet") {
          $mType = "Virtual"
        }

        [PSCustomObject]@{
          computerName = [string]$env:COMPUTERNAME
          localIp = [string]$ip
          adapterName = if ($adapter) { [string]$adapter.Name } else { "Desconectado" }
          adapterDesc = if ($adapter) { [string]$adapter.InterfaceDescription } else { "Nenhum adaptador ativo" }
          adapterStatus = if ($adapter) { [string]$adapter.Status } else { "Down" }
          mediaType = $mType
          gateway = if ($route -and $route.NextHop) { [string]$route.NextHop } else { "0.0.0.0" }
          dnsServers = @($dnsAddresses)
          isDhcp = [bool]$dhcpEnabled
          ifIndex = [int]$ifIndex
        } | ConvertTo-Json -Compress
      `;

        try {
          const { stdout } = await execPromise(
            getPowerShellPath(),
            ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", psScript],
            { windowsHide: true, maxBuffer: 2 * 1024 * 1024, timeout: 8000 }
          );

          const details = JSON.parse(String(stdout || "{}").trim());

          // Teste de conectividade real com a Internet (Cloudflare / Google)
          const internetPing = await pingTcp("1.1.1.1", 53, 1000);
          const isConnected = internetPing !== null;

          const res = {
            ok: true,
            ...details,
            isConnected,
            internetStatus: isConnected ? "Conectado" : "Sem Acesso à Internet",
            internetPing: internetPing || 0,
          };
          cachedNetworkDetails = res;
          lastNetworkDetailsQuery = Date.now();
          return res;
        } catch (error) {
          console.error("[Network Get Details Error]", error?.message || error);
          if (cachedNetworkDetails) return cachedNetworkDetails;
          return {
            ok: false,
            computerName: process.env.COMPUTERNAME || "Este PC",
            localIp: "",
            adapterName: "Adaptador de Rede",
            adapterDesc: "Interface de Rede",
            adapterStatus: "Down",
            mediaType: "Ethernet",
            gateway: "",
            dnsServers: [],
            isDhcp: true,
            ifIndex: 0,
            isConnected: false,
            internetStatus: "Desconectado",
            internetPing: 0,
            error: error?.message || String(error),
          };
        } finally {
          inFlightNetworkDetails = null;
        }
      })();

      return inFlightNetworkDetails;
    });

    // ========================================================
    // 2. DETECÇÃO UNIVERSAL DE TODOS OS ADAPTADORES DE REDE
    // ========================================================
    async function getAdapters() {
      const psScript = `
        $ErrorActionPreference = 'SilentlyContinue'
        $defaultRoute = Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue | Sort-Object RouteMetric | Select-Object -First 1
        $adapters = @(Get-NetAdapter -ErrorAction SilentlyContinue | ForEach-Object {
          $idx = [int]$_.ifIndex
          $ip = @(Get-NetIPAddress -InterfaceIndex $idx -AddressFamily IPv4 -ErrorAction SilentlyContinue | Select-Object -ExpandProperty IPAddress)
          $dns = @(Get-DnsClientServerAddress -InterfaceIndex $idx -AddressFamily IPv4 -ErrorAction SilentlyContinue | Select-Object -ExpandProperty ServerAddresses)
          $ifGuid = $_.InterfaceGuid
          $regIf = if ($ifGuid) { Get-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters\\Interfaces\\$ifGuid" -ErrorAction SilentlyContinue } else { $null }
          $ns = if ($regIf -and $regIf.NameServer) { ([string]$regIf.NameServer).Trim() } else { "" }
          $pns = if ($regIf -and $regIf.ProfileNameServer) { ([string]$regIf.ProfileNameServer).Trim() } else { "" }
          $dhcp = (-not $ns -and -not $pns)
          $isDefault = ($defaultRoute -and $idx -eq [int]$defaultRoute.InterfaceIndex)

          $desc = [string]$_.InterfaceDescription
          $name = [string]$_.Name
          $mType = "Ethernet"
          if ($desc -match "Wi-Fi|Wireless|802\\.11" -or $name -match "Wi-Fi") {
            $mType = "Wi-Fi"
          } elseif ($desc -match "Virtual|TAP|Hyper-V|VPN|vEthernet" -or $name -match "vEthernet") {
            $mType = "Virtual"
          } elseif ($desc -match "Bluetooth") {
            $mType = "Bluetooth"
          }

          [PSCustomObject]@{
            guid = [string]$_.InterfaceGuid
            ifIndex = $idx
            interfaceIndex = $idx
            name = $name
            description = $desc
            status = [string]$_.Status
            mediaType = $mType
            macAddress = [string]$_.MacAddress
            linkSpeed = [string]$_.LinkSpeed
            defaultRoute = [bool]$isDefault
            ipAddresses = @($ip)
            dnsServers = @($dns)
            isDhcp = [bool]$dhcp
          }
        })
        ConvertTo-Json -InputObject @($adapters) -Compress -Depth 3
      `;

      try {
        const { stdout } = await execPromise(
          getPowerShellPath(),
          ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", psScript],
          { windowsHide: true, maxBuffer: 2 * 1024 * 1024, timeout: 8000 }
        );

        const parsed = JSON.parse(String(stdout || "[]").trim());
        const adapters = Array.isArray(parsed) ? parsed : [parsed];

        // Ordena adaptadores: rota padrão primeiro, depois conectados ("Up"), depois outros
        adapters.sort((a, b) => {
          if (a.defaultRoute && !b.defaultRoute) return -1;
          if (!a.defaultRoute && b.defaultRoute) return 1;
          if (a.status === "Up" && b.status !== "Up") return -1;
          if (a.status !== "Up" && b.status === "Up") return 1;
          return 0;
        });

        return { ok: true, adapters };
      } catch (e) {
        console.error("[Get Adapters Error]", e);
        return { ok: false, error: e?.message || String(e), adapters: [] };
      }
    }
    ipcMain.handle("network:get-adapters", getAdapters);
    let activeDns = null;
    let changingDns = false;
    function registerChange(channel, action) {
      ipcMain.handle(channel, async (...args) => {
        if (activeDns || changingDns) return {ok:false, error:"Aguarde a operação de DNS atual."};
        changingDns = true;
        try { return await action(...args); }
        finally { changingDns = false; cachedNetworkDetails = null; }
      });
    }
    async function getSource(ifIndex) {
      const response = await getAdapters();
      const adapter = response.adapters.find(a => a.ifIndex === ifIndex && a.status === "Up");
      const local = adapter?.ipAddresses?.find(ip => net.isIPv4(ip) && !ip.startsWith("169.254."));
      if (!adapter?.guid || !local) throw new Error("Selecione um adaptador conectado com IPv4.");
      return { adapter, local };
    }

    ipcMain.handle("network:cancel-dns", (event, payload) => {
      if (!activeDns || activeDns.owner !== event.sender || payload?.requestId !== activeDns.id) return { ok: false };
      activeDns.controller.abort();
      return { ok: true };
    });
    ipcMain.handle("network:dns-history", async (_event, payload) => {
      if (!checkEntitlement?.("network.dns_advanced_history", resolvedApp)?.allowed) return { ok:false, vipRequired:true };
      try {
        const { adapter } = await getSource(payload?.ifIndex);
        return { ok:true, history:historyStore(getBackupDir(resolvedApp),adapter.guid).read() };
      } catch (error) { return {ok:false, error:error.message}; }
    });
    ipcMain.handle("network:benchmark-dns", async (_e, payload) => {
      if (!checkEntitlement) return { ok:false, error:"Validação de plano indisponível." };
      if (checkEntitlement) {
        const ent = checkEntitlement("network.dns_advanced_benchmark", resolvedApp);
        if (!ent.allowed) {
          return {
            ok: false,
            status: 0,
            vipRequired: true,
            entitlement: "network.dns_advanced_benchmark",
            error: ent.message || "O benchmark comparativo de DNS é exclusivo para assinantes VIP.",
            benefit: ent.benefit
          };
        }
      }
      if (activeDns || changingDns) return {ok:false,error:"Uma operação de DNS já está em andamento."};
      const { ifIndex, requestId } = payload || {};
      if (!Number.isInteger(ifIndex) || ifIndex < 1 || typeof requestId !== "string" || !requestId || requestId.length > 80) {
        return {ok:false, error:"Selecione o adaptador antes de testar."};
      }
      const controller = new AbortController();
      const owner = _e.sender;
      const abort = () => controller.abort();
      activeDns = {controller, owner, id:requestId};
      owner?.once?.("destroyed",abort);
      try {
        const {adapter,local} = await getSource(ifIndex);
        const current = adapter.dnsServers.filter(net.isIPv4).slice(0,2);
        const data = await runStability({
          providers:DNS_PROVIDERS, current, local, signal:controller.signal,
          criterion:payload?.criterion==="median" ? "median" : "stability",
          progress: update => {
            if (owner && !owner.isDestroyed()) owner.send("network:dns-progress",{...update,requestId,ifIndex});
          }
        });
        const confirmed = await getSource(ifIndex);
        controller.signal.throwIfAborted();
        if (confirmed.adapter.guid !== adapter.guid || confirmed.local !== local ||
            confirmed.adapter.dnsServers.filter(net.isIPv4).slice(0,2).join() !== current.join()) {
          throw new Error("A conexão mudou durante a análise. Repita o teste.");
        }
        let history = [];
        let warning = "";
        if (checkEntitlement("network.dns_advanced_history", resolvedApp)?.allowed) {
          try { history = historyStore(getBackupDir(resolvedApp),adapter.guid).append(data); }
          catch { warning = "Não foi possível salvar o histórico neste PC."; }
        }
        return { ok:true,...data,history,warning };
      } catch (error) {
        return {ok:false, cancelled:controller.signal.aborted,error:error.message};
      } finally {
        controller.abort();
        owner?.removeListener?.("destroyed",abort);
        activeDns = null;
      }
    });

    // ========================================================
    // 4. APLICAÇÃO DE DNS COM SEGURANÇA, BACKUP E VERIFICAÇÃO ESTRITA
    // ========================================================
    registerChange("network:set-dns", async (_event, payload = {}) => {
      cachedNetworkDetails = null;
      const startTime = performance.now();
      const req = payload && typeof payload === "object" ? payload : {};

      let ifIndex = Number(req.ifIndex != null ? req.ifIndex : req.interfaceIndex);
      let provId = req.provider ? String(req.provider).toLowerCase().trim() : null;
      let providerName = req.name ? String(req.name).trim() : null;
      let primary = String(req.primary || "").trim();
      let secondary = String(req.secondary || "").trim();
      let primaryIpv6 = String(req.primaryIpv6 || "").trim();
      let secondaryIpv6 = String(req.secondaryIpv6 || "").trim();
      const flushDns = req.flushDns !== false;
      const renewIp = Boolean(req.renewIp);

      // Validação e identificação do provedor no catálogo
      if (provId) {
        const matched = DNS_PROVIDERS.find((p) => p.id === provId);
        if (matched) {
          // O catálogo do provedor selecionado é a fonte da verdade absoluta
          primary = matched.primary;
          secondary = matched.secondary;
          if (!providerName) providerName = matched.name;
          primaryIpv6 = matched.primaryIpv6 || "";
          secondaryIpv6 = matched.secondaryIpv6 || "";
        } else if (provId !== "custom") {
          const errMsg = `Provedor desconhecido: ${req.provider}. Selecione um provedor válido ou utilize DNS personalizado.`;
          writeDnsAuditLog({
            status: 0,
            timestamp: new Date().toISOString(),
            providerId: provId,
            providerName: providerName || provId,
            requestedServers: [primary, secondary].filter(Boolean),
            ifIndex: ifIndex || 0,
            adapterName: "",
            appliedServers: [],
            resolutionOk: false,
            errorMessage: errMsg,
            durationMs: Math.round(performance.now() - startTime)
          });
          return { ok: false, status: 0, error: errMsg };
        }
      }

      if (!providerName) {
        providerName = provId === "custom" ? "DNS Personalizado" : (primary || "Desconhecido");
      }

      // Validação estrita do adaptador de rede
      if (!Number.isInteger(ifIndex) || ifIndex < 1) {
        const errMsg = "Selecione um adaptador de rede válido para aplicar o DNS.";
        writeDnsAuditLog({
          status: 0,
          timestamp: new Date().toISOString(),
          providerId: provId || "unknown",
          providerName,
          requestedServers: [primary, secondary].filter(Boolean),
          ifIndex: ifIndex || 0,
          adapterName: "",
          appliedServers: [],
          resolutionOk: false,
          errorMessage: errMsg,
          durationMs: Math.round(performance.now() - startTime)
        });
        return { ok: false, status: 0, error: errMsg };
      }

      // Validação de IPv4 primário — NUNCA UTILIZA FALLBACK SILENCIOSO PARA GOOGLE
      if (!isValidIPv4(primary)) {
        const errMsg = `Endereço DNS IPv4 primário inválido: '${primary}'. Forneça um endereço IP válido.`;
        writeDnsAuditLog({
          status: 0,
          timestamp: new Date().toISOString(),
          providerId: provId || "unknown",
          providerName,
          requestedServers: [primary, secondary].filter(Boolean),
          ifIndex,
          adapterName: "",
          appliedServers: [],
          resolutionOk: false,
          errorMessage: errMsg,
          durationMs: Math.round(performance.now() - startTime)
        });
        return { ok: false, status: 0, error: errMsg };
      }

      if (secondary && !isValidIPv4(secondary)) {
        return { ok: false, status: 0, error: "Endereço DNS IPv4 secundário inválido." };
      }

      // Validação estrita de IPv6 quando informado
      if ((primaryIpv6 && !isValidIPv6(primaryIpv6)) || (secondaryIpv6 && !isValidIPv6(secondaryIpv6))) {
        const errMsg = "Endereço DNS IPv6 inválido.";
        writeDnsAuditLog({
          status: 0,
          timestamp: new Date().toISOString(),
          providerId: provId || "unknown",
          providerName,
          requestedServers: [primary, secondary, primaryIpv6, secondaryIpv6].filter(Boolean),
          ifIndex,
          adapterName: "",
          appliedServers: [],
          resolutionOk: false,
          errorMessage: errMsg,
          durationMs: Math.round(performance.now() - startTime)
        });
        return { ok: false, status: 0, error: errMsg };
      }

      const serversToApply = [primary];
      if (isValidIPv4(secondary) && secondary !== primary) {
        serversToApply.push(secondary);
      }

      const ipv6ServersToApply = [];
      if (primaryIpv6) ipv6ServersToApply.push(primaryIpv6);
      if (secondaryIpv6 && secondaryIpv6 !== primaryIpv6) ipv6ServersToApply.push(secondaryIpv6);

      // Prepara script PowerShell com validação antes, aplicação e verificação pós-aplicação
      const serverListStr = serversToApply.map((s) => `'${s}'`).join(", ");
      const ipv6ListStr = ipv6ServersToApply.map(s => "'" + s + "'").join(", ");
      try {
        const snapshot = await executePowerShellScriptSafe(dnsBackup.capture(ifIndex));
        const backup = JSON.parse(snapshot);
        const backupFile = path.join(getBackupDir(resolvedApp), `backup_if_${ifIndex}.json`);
        const family = DNS_PROVIDERS.find(p=>p.id==="opendns-family");
        if (family && backup.servers.some(s=>[family.primary,family.secondary].includes(s)) &&
            (primary !== family.primary || secondary !== family.secondary)) {
          throw Error("A rede possui um perfil de proteção familiar. Configuração preservada.");
        }
        dnsBackup.save(backupFile, ifIndex, backup);
        const psScript = dnsBackup.preflight(ifIndex, backup.guid) + `
        if ($adapter.Status -ne 'Up') { throw 'Adaptador desconectado.' }
        $allServers = @(${serverListStr}) + @(${ipv6ListStr})
        Set-DnsClientServerAddress -InterfaceIndex ${ifIndex} -ServerAddresses $allServers -ErrorAction Stop

        Start-Sleep -Milliseconds 250
        $appliedCheck = @(Get-DnsClientServerAddress -InterfaceIndex ${ifIndex} -AddressFamily IPv4 -ErrorAction SilentlyContinue |
          ForEach-Object { $_.ServerAddresses } | Where-Object { $_ })

        $appliedV6 = @(Get-DnsClientServerAddress -InterfaceIndex ${ifIndex} -AddressFamily IPv6 -ErrorAction SilentlyContinue |
          ForEach-Object { $_.ServerAddresses } | Where-Object { $_ })
        [PSCustomObject]@{
          ok = $true
          appliedServersIpv6 = @($appliedV6)
          adapterName = [string]$adapter.Name
          ifIndex = [int]${ifIndex}
          appliedServers = @($appliedCheck)
        } | ConvertTo-Json -Compress
      `;
        const stdout = await executePowerShellScriptSafe(psScript);
        let result;
        try {
          result = JSON.parse(stdout);
        } catch {
          result = null;
        }
        const appliedServers = Array.isArray(result?.appliedServers) ? result.appliedServers : [];
        const appliedV6 = Array.isArray(result?.appliedServersIpv6) ? result.appliedServersIpv6 : [];
        const matches4 = appliedServers.length === serversToApply.length &&
          serversToApply.every((ip, i) => ip === appliedServers[i]);
        // O Windows pode abreviar grupos de zeros nos endereços IPv6.
        const matches6 = !ipv6ServersToApply.length || (appliedV6.length === ipv6ServersToApply.length &&
          ipv6ServersToApply.every((ip, i) => isValidIPv6(appliedV6[i]) &&
            new URL(`http://[${ip}]/`).hostname === new URL(`http://[${appliedV6[i]}]/`).hostname));

        if (result?.ok !== true || !matches4 || !matches6) {
          const requested = [...serversToApply, ...ipv6ServersToApply];
          const observed = [...appliedServers, ...appliedV6];
          const divErrMsg = `Não foi possível confirmar o DNS. Solicitado [${requested.join(", ")}], informado pelo Windows [${observed.join(", ")}].`;
          writeDnsAuditLog({
            status: 0,
            timestamp: new Date().toISOString(),
            providerId: provId || "unknown",
            providerName,
            requestedServers: requested,
            ifIndex,
            adapterName: result?.adapterName,
            appliedServers: observed,
            resolutionOk: false,
            errorMessage: divErrMsg,
            durationMs: Math.round(performance.now() - startTime)
          });

          // Rollback imediato para configuração anterior
          await rollbackDnsConfig(ifIndex, backup);

          return {
            ok: false,
            status: 0,
            divergence: true,
            rolledBack: true,
            appliedServers: observed,
            requestedServers: requested,
            error: `${divErrMsg} A configuração anterior foi restaurada automaticamente para segurança.`
          };
        }

        // Limpa cache DNS do Windows se solicitado
        let flushOutput = null;
        if (flushDns) {
          try {
            await execPromise("ipconfig", ["/flushdns"], { windowsHide: true, timeout: 8000 });
            await execPromise(getPowerShellPath(), ["-NoProfile", "-NonInteractive", "-Command", "Clear-DnsClientCache"], { windowsHide: true, timeout: 8000 }).catch(() => {});
            flushOutput = "Cache DNS liberado com sucesso.";
          } catch (_) {}
        }

        // Renova IP caso explicitamente pedido
        let renewOutput = null;
        if (renewIp && result.adapterName) {
          try {
            await execPromise("ipconfig", ["/renew", result.adapterName], { windowsHide: true, timeout: 8000 });
            renewOutput = "Endereço IP renovado com sucesso.";
          } catch (_) {}
        }

        // Teste de resolução pós-aplicação com fallback automático de proteção
        const testResolver = new Resolver({ timeout: 2500, tries: 1 });
        testResolver.setServers(serversToApply);
        let resolutionOk = false;

        try {
          await testResolver.resolve4("google.com");
          resolutionOk = true;
        } catch (_) {
          try {
            await testResolver.resolve4("cloudflare.com");
            resolutionOk = true;
          } catch (resErr) {
            console.warn("[DNS Resolution Check Failed]", resErr.message);
          }
        }

        // Se a resolução falhou, reverte imediatamente para proteger a conexão do usuário
        if (!resolutionOk) {
          console.warn("[Safe Rollback Triggered] Novos DNS não responderam. Revertendo configuração anterior...");
          await rollbackDnsConfig(ifIndex, backup);

          const resErrMsg = "Os servidores DNS aplicados não responderam a consultas reais. A configuração anterior foi restaurada automaticamente para proteger sua conexão de internet.";
          writeDnsAuditLog({
            status: 0,
            timestamp: new Date().toISOString(),
            providerId: provId || "unknown",
            providerName,
            requestedServers: serversToApply,
            ifIndex,
            adapterName: result.adapterName,
            appliedServers,
            resolutionOk: false,
            errorMessage: resErrMsg,
            durationMs: Math.round(performance.now() - startTime)
          });

          return {
            ok: false,
            status: 0,
            rolledBack: true,
            error: resErrMsg
          };
        }

        // SUCESSO CONFIRMADO: Registra auditoria com status 1
        const totalDuration = Math.round(performance.now() - startTime);
        writeDnsAuditLog({
          status: 1,
          timestamp: new Date().toISOString(),
          providerId: provId || "unknown",
          providerName,
          requestedServers: serversToApply,
          ifIndex,
          adapterName: result.adapterName,
          appliedServers,
          resolutionOk: true,
          errorMessage: null,
          durationMs: totalDuration
        });

        return {
          ok: true,
          status: 1,
          ...result,
          appliedServers,
          requestedServers: serversToApply,
          providerId: provId,
          providerName,
          flushOutput,
          renewOutput,
          durationMs: totalDuration,
          verification: `DNS ${providerName} (${appliedServers.join(", ")}) confirmado no Windows com resolução testada com sucesso.`
        };
      } catch (error) {
        const output = String(error?.stderr || error?.stdout || "").trim();
        const message = output || error?.message || String(error);
        const needsAdmin = /access is denied|acesso negado|administrat|permiss|recurso CIM|PermissionDenied/i.test(message);

        writeDnsAuditLog({
          status: 0,
          timestamp: new Date().toISOString(),
          providerId: provId || "unknown",
          providerName,
          requestedServers: serversToApply,
          ifIndex,
          adapterName: "",
          appliedServers: [],
          resolutionOk: false,
          errorMessage: needsAdmin ? "Privilégio de Administrador necessário" : message,
          durationMs: Math.round(performance.now() - startTime)
        });

        return {
          ok: false,
          status: 0,
          needsAdmin,
          error: needsAdmin
            ? "A alteração do DNS requer privilégios de Administrador. Execute o Raul Otimização como Administrador."
            : `Falha ao aplicar DNS: ${message}`,
        };
      }
    });

    // ========================================================
    // 5. RESTAURAÇÃO: DNS AUTOMÁTICO (DHCP) OU BACKUP ANTERIOR
    // ========================================================
    registerChange("network:restore-dns", async (_event, payload = {}) => {
      cachedNetworkDetails = null;
      const startTime = performance.now();
      const ifIndex = Number(payload.ifIndex != null ? payload.ifIndex : payload.interfaceIndex);
      const mode = String(payload.mode || "auto"); // "auto" (DHCP) ou "previous" (Backup)

      if (!Number.isInteger(ifIndex) || ifIndex < 1) {
        return { ok: false, error: "Identificador de interface de rede inválido para restauração." };
      }

      let psScript = "";

      if (mode === "previous") {
        try {
          const file = path.join(getBackupDir(resolvedApp), `backup_if_${ifIndex}.json`);
          psScript = dnsBackup.restore(ifIndex, JSON.parse(fs.readFileSync(file, "utf8")));
        } catch {
          return {ok:false, error:"Backup ausente, antigo ou inválido para este adaptador. O DNS não foi alterado."};
        }
      } else if (mode === "auto") {
        // Restaura DNS automático via DHCP
        psScript = dnsBackup.preflight(ifIndex) + `
          Set-DnsClientServerAddress -InterfaceIndex ${ifIndex} -ResetServerAddresses -ErrorAction Stop
          Start-Sleep -Milliseconds 200
          $appliedCheck = @(Get-DnsClientServerAddress -InterfaceIndex ${ifIndex} -AddressFamily IPv4 -ErrorAction SilentlyContinue |
            ForEach-Object { $_.ServerAddresses } | Where-Object { $_ })
          [PSCustomObject]@{ ok = $true; mode = 'auto'; adapterName = [string]$adapter.Name; servers = @(); appliedServers = @($appliedCheck) } | ConvertTo-Json -Compress
        `;
      } else return {ok:false,error:"Modo de restauração desconhecido."};

      try {
        const stdout = await executePowerShellScriptSafe(psScript);

        // Limpa cache DNS após restaurar
        try {
          await execPromise("ipconfig", ["/flushdns"], { windowsHide: true, timeout: 8000 });
          await execPromise(getPowerShellPath(), ["-NoProfile", "-NonInteractive", "-Command", "Clear-DnsClientCache"], { windowsHide: true, timeout: 8000 }).catch(() => {});
        } catch (_) {}

        const res = JSON.parse(String(stdout || "{}").trim());
        if (res?.ok !== true || res.mode !== mode || !Array.isArray(res.appliedServers)) {
          throw Error("O Windows não confirmou a restauração do DNS. Verifique a configuração do adaptador.");
        }

        writeDnsAuditLog({
          status: 1,
          timestamp: new Date().toISOString(),
          providerId: mode === "previous" ? "restore-backup" : "restore-dhcp",
          providerName: mode === "previous" ? "Restauração de Backup" : "DNS Automático (DHCP)",
          requestedServers: res.servers || [],
          ifIndex,
          adapterName: res.adapterName || "",
          appliedServers: res.appliedServers || [],
          resolutionOk: true,
          errorMessage: null,
          durationMs: Math.round(performance.now() - startTime)
        });

        return {
          ok: true,
          status: 1,
          message: mode === "previous"
            ? "Configuração anterior de DNS restaurada com sucesso!"
            : "DNS automático (DHCP) restaurado com sucesso!",
          ...res,
        };
      } catch (error) {
        const output = String(error?.stderr || error?.stdout || "").trim();
        const message = output || error?.message || String(error);
        const needsAdmin = /access is denied|acesso negado|administrat|permiss/i.test(message);

        writeDnsAuditLog({
          status: 0,
          timestamp: new Date().toISOString(),
          providerId: mode === "previous" ? "restore-backup" : "restore-dhcp",
          providerName: mode === "previous" ? "Restauração de Backup" : "DNS Automático (DHCP)",
          requestedServers: [],
          ifIndex,
          adapterName: "",
          appliedServers: [],
          resolutionOk: false,
          errorMessage: needsAdmin ? "Privilégio de Administrador necessário" : message,
          durationMs: Math.round(performance.now() - startTime)
        });

        return {
          ok: false,
          status: 0,
          needsAdmin,
          error: needsAdmin
            ? "A restauração do DNS requer privilégios de Administrador."
            : message,
        };
      }
    });

    // ========================================================
    // 5.1. CONSULTA DE AUDITORIA DE DNS (Status 1 e 0)
    // ========================================================
    ipcMain.handle("network:get-dns-audit-logs", async (_event, payload = {}) => {
      const limit = Math.min(Number(payload?.limit || 50), 200);
      const jsonlFile = path.join(getBackupDir(resolvedApp), "dns-audit.jsonl");
      try {
        const content = await fs.promises.readFile(jsonlFile, "utf8");
        const lines = content.split("\n").filter((l) => l.trim().length > 0);
        const logs = lines
          .map((l) => {
            try { return JSON.parse(l); } catch (_) { return null; }
          })
          .filter(Boolean)
          .reverse()
          .slice(0, limit);
        return { ok: true, logs };
      } catch (err) {
        if (err?.code === "ENOENT") return { ok: true, logs: [] };
        return { ok: false, error: err.message, logs: [] };
      }
    });

    // ========================================================
    // 6. LIMPAR CACHE DNS DO WINDOWS
    // ========================================================
    ipcMain.handle("network:flush-dns", async () => {
      cachedNetworkDetails = null;
      try {
        const { stdout } = await execPromise("ipconfig", ["/flushdns"], { windowsHide: true, timeout: 10000 });
        try {
          await execPromise(getPowerShellPath(), ["-NoProfile", "-NonInteractive", "-Command", "Clear-DnsClientCache"], { windowsHide: true, timeout: 10000 });
        } catch (_) {}

        return {
          ok: true,
          output: String(stdout || "Liberação do cache do resolvedor DNS bem-sucedida.").trim(),
        };
      } catch (error) {
        return { ok: false, error: error?.message || String(error) };
      }
    });

    // ========================================================
    // 7. RENOVAR IP DO ADAPTADOR
    // ========================================================
    ipcMain.handle("network:renew-ip", async (_event, payload = {}) => {
      cachedNetworkDetails = null;
      const adapterName = String(payload?.adapterName || "").trim();
      if (adapterName && !/^[\p{L}\p{N}][\p{L}\p{N} ._()-]{0,127}$/u.test(adapterName)) {
        return { ok: false, error: "Nome de adaptador inválido." };
      }
      try {
        const args = adapterName ? ["/renew", adapterName] : ["/renew"];
        const { stdout } = await execPromise("ipconfig", args, { windowsHide: true, timeout: 15000 });
        return {
          ok: true,
          output: String(stdout || "Configuração IP renovada.").trim(),
        };
      } catch (error) {
        return { ok: false, error: error?.message || String(error) };
      }
    });

    // ========================================================
    // 8. RESET WINSOCK & TCP/IP
    // ========================================================
    ipcMain.handle("network:reset-winsock", async () => {
      cachedNetworkDetails = null;
      try {
        const psScript = `
          $ErrorActionPreference = 'Stop'
          $out = (& netsh.exe winsock reset 2>&1 | Out-String)
          if ($LASTEXITCODE -ne 0 -or $out -match 'access is denied|acesso negado|requires elevation|requer eleva') {
            throw $out.Trim()
          }
          $out.Trim()
        `;
        const stdout = await executePowerShellScriptSafe(psScript);
        return { ok: true, output: String(stdout || "").trim() };
      } catch (e) {
        return { ok: false, error: e?.message || String(e) };
      }
    });

    ipcMain.handle("network:reset-tcpip", async () => {
      cachedNetworkDetails = null;
      try {
        const psScript = `
          $ErrorActionPreference = 'Stop'
          $out = (& netsh.exe int ip reset 2>&1 | Out-String)
          if ($LASTEXITCODE -ne 0 -or $out -match 'requires elevation|requer eleva') {
            throw $out.Trim()
          }
          $out.Trim()
        `;
        const stdout = await executePowerShellScriptSafe(psScript);
        return { ok: true, output: String(stdout || "").trim() };
      } catch (e) {
        return { ok: false, error: e?.message || String(e) };
      }
    });

    ipcMain.handle("network:scan", async () => {
      try {
        const scriptPath = getScriptPath("scan-network.ps1");
        const { stdout } = await execPromise(
          getPowerShellPath(),
          ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", scriptPath],
          { windowsHide: true, maxBuffer: 10 * 1024 * 1024, timeout: 20000 }
        );
        const parsed = JSON.parse(String(stdout || "{}").trim());
        return { ok: true, ...parsed };
      } catch (e) {
        return { ok: false, error: e?.message || String(e) };
      }
    });
  }
};
