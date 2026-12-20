const { execFile } = require("child_process");
const util = require("util");
const os = require("os");
const { getPowerShellPath } = require("./_powershell.cjs");
const { checkIsAdmin } = require("./_runner.cjs");

const execFileAsync = util.promisify(execFile);

let cachedDiag = null;
let lastDiagTime = 0;

async function getFullDiagnostic(force = false) {
  const now = Date.now();
  if (!force && cachedDiag && now - lastDiagTime < 15000) {
    return cachedDiag;
  }

  const psScript = `
    $ErrorActionPreference = 'SilentlyContinue'
    [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

    $os = Get-CimInstance Win32_OperatingSystem -ErrorAction SilentlyContinue
    $genericRegex = '(?i)^(To be filled by O\\.E\\.M\\.|System manufacturer|Default string|Base Board|Base Board Product Name|System Product Name|None|N/A|Unknown)$'
    $bb = Get-CimInstance Win32_BaseBoard -ErrorAction SilentlyContinue | Select-Object -First 1 Manufacturer, Product, Version
    $cs = Get-CimInstance Win32_ComputerSystem -ErrorAction SilentlyContinue | Select-Object -First 1 Manufacturer, Model, SystemFamily
    $reg = Get-ItemProperty 'HKLM:\\HARDWARE\\DESCRIPTION\\System\\BIOS' -ErrorAction SilentlyContinue
    $v = @($bb.Manufacturer, $reg.BaseBoardManufacturer, $cs.Manufacturer, $reg.SystemManufacturer) | Where-Object { $_ -and ($_ -notmatch $genericRegex) }
    $p = @($bb.Product, $reg.BaseBoardProduct, $cs.Model, $reg.SystemProductName, $cs.SystemFamily, $bb.Version) | Where-Object { $_ -and ($_ -notmatch $genericRegex) }
    $mbVendor = if ($v.Count -gt 0) { [string]$v[0].Trim() } else { "" }
    $mbModel = if ($p.Count -gt 0) { [string]$p[0].Trim() } else { "" }

    $cpu = Get-CimInstance Win32_Processor -ErrorAction SilentlyContinue
    $gpu = Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue | Select-Object -First 1
    $mem = @(Get-CimInstance Win32_PhysicalMemory -ErrorAction SilentlyContinue)
    $disks = @(Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3" -ErrorAction SilentlyContinue)

    $secBootVal = (Get-ItemProperty "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\SecureBoot\\State" -ErrorAction SilentlyContinue).UEFISecureBootEnabled
    $secBootCmd = $false
    try { $secBootCmd = [bool](Confirm-SecureBootUEFI -ErrorAction Stop) } catch { $secBootCmd = $false }
    $secBoot = [bool]($secBootCmd -or ($secBootVal -eq 1))

    $tpmCmd = Get-Tpm -ErrorAction SilentlyContinue
    $tpmPnp = Get-CimInstance Win32_PnPEntity -Filter "PNPClass = 'SecurityDevices'" -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '(?i)Trusted Platform Module|TPM' } | Select-Object -First 1
    $tpmPresent = [bool]($tpmCmd.TpmPresent -or $tpmPnp)
    $tpmEnabled = if ($null -ne $tpmCmd) { [bool]($tpmCmd.TpmEnabled -or $tpmCmd.TpmReady) } else { $false }

    $battery = Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue
    $rebootCbs = Test-Path "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Component Based Servicing\\RebootPending"
    $rebootWu = Test-Path "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\WindowsUpdate\\Auto Update\\RebootRequired"

    $totalRamBytes = 0
    foreach ($m in $mem) { $totalRamBytes += [int64]$m.Capacity }
    $speeds = @($mem | ForEach-Object { [int]$_.ConfiguredClockSpeed } | Where-Object { $_ -gt 0 })
    if ($speeds.Count -eq 0) { $speeds = @($mem | ForEach-Object { [int]$_.Speed } | Where-Object { $_ -gt 0 }) }
    $ramSpeed = if ($speeds.Count -gt 0) { ($speeds | Measure-Object -Average).Average } else { 0 }

    $diskList = @()
    foreach ($d in $disks) {
      $diskList += [PSCustomObject]@{
        letter = [string]$d.DeviceID
        freeGB = [math]::Round(($d.FreeSpace / 1GB), 1)
        totalGB = [math]::Round(($d.Size / 1GB), 1)
        fs = [string]$d.FileSystem
      }
    }

    $bitlockerActive = $false
    $bl = Get-BitLockerVolume -ErrorAction SilentlyContinue | Where-Object { $_.ProtectionStatus -eq 'On' }
    if ($bl) { $bitlockerActive = $true }

    $netAdapters = @()
    $nets = @(Get-NetAdapter -Physical -ErrorAction SilentlyContinue)
    foreach ($n in $nets) {
      $netAdapters += [PSCustomObject]@{
        name = [string]$n.Name
        status = [string]$n.Status
        linkSpeed = [string]$n.LinkSpeed
      }
    }

    [PSCustomObject]@{
      os = [PSCustomObject]@{
        caption = [string]$os.Caption
        build = [string]$os.BuildNumber
        arch = [string]$os.OSArchitecture
        version = [string]$os.Version
      }
      motherboard = if ($mbVendor -and $mbModel) {
        if ($mbModel.ToLower().Contains($mbVendor.ToLower())) { $mbModel } else { "$mbVendor $mbModel" }
      } elseif ($mbModel) { $mbModel } elseif ($mbVendor) { $mbVendor } else { "Não foi possível identificar a placa-mãe" }
      cpu = [PSCustomObject]@{
        name = [string]$cpu.Name
        cores = [int]$cpu.NumberOfCores
        threads = [int]$cpu.NumberOfLogicalProcessors
      }
      ram = [PSCustomObject]@{
        totalGB = [math]::Round(($totalRamBytes / 1GB), 1)
        speedMHz = [int]$ramSpeed
        moduleCount = $mem.Count
      }
      gpu = [PSCustomObject]@{
        name = [string]$gpu.Name
        driver = [string]$gpu.DriverVersion
      }
      disks = @($diskList)
      security = [PSCustomObject]@{
        secureBoot = [bool]$secBoot
        tpmPresent = [bool]$tpmPresent
        tpmEnabled = [bool]$tpmEnabled
        bitlockerActive = [bool]$bitlockerActive
        rebootPending = [bool]($rebootCbs -or $rebootWu)
      }
      power = [PSCustomObject]@{
        isLaptop = [bool]($null -ne $battery)
        batteryPercent = if ($battery) { [int]$battery.EstimatedChargeRemaining } else { $null }
      }
      network = @($netAdapters)
    } | ConvertTo-Json -Depth 5 -Compress
  `;

  try {
    const [{ stdout }, isAdmin] = await Promise.all([
      execFileAsync(
        getPowerShellPath(),
        ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", psScript],
        { windowsHide: true, maxBuffer: 2 * 1024 * 1024, timeout: 30000 }
      ),
      checkIsAdmin(),
    ]);

    const parsed = JSON.parse(String(stdout || "").replace(/^\\uFEFF/,"").trim());
    if (!parsed?.os || !parsed?.cpu) throw Error("Leitura incompleta");

    const result = {
      ok: true,
      timestamp: new Date().toISOString(),
      isAdmin: Boolean(isAdmin),
      os: {
        caption: parsed.os?.caption || os.type(),
        build: parsed.os?.build || os.release(),
        arch: parsed.os?.arch || os.arch(),
        version: parsed.os?.version || "Não identificado",
      },
      motherboard: parsed.motherboard?.trim() || "Não identificado",
      cpu: {
        name: parsed.cpu?.name?.trim() || os.cpus()[0]?.model || "Não identificado",
        cores: parsed.cpu?.cores || os.cpus().length,
        threads: parsed.cpu?.threads || os.cpus().length,
      },
      ram: {
        totalGB: parsed.ram?.totalGB || Math.round((os.totalmem() / 1024 / 1024 / 1024) * 10) / 10,
        speedMHz: parsed.ram?.speedMHz || null,
        moduleCount: parsed.ram?.moduleCount || null,
      },
      gpu: {
        name: parsed.gpu?.name?.trim() || "Não identificado",
        driver: parsed.gpu?.driver?.trim() || "Não identificado",
      },
      disks: Array.isArray(parsed.disks) ? parsed.disks : [],
      security: {
        secureBoot: Boolean(parsed.security?.secureBoot),
        tpmPresent: Boolean(parsed.security?.tpmPresent),
        tpmEnabled: Boolean(parsed.security?.tpmEnabled),
        bitlockerActive: Boolean(parsed.security?.bitlockerActive),
        rebootPending: Boolean(parsed.security?.rebootPending),
      },
      power: {
        isLaptop: Boolean(parsed.power?.isLaptop),
        batteryPercent: parsed.power?.batteryPercent ?? null,
      },
      network: Array.isArray(parsed.network) ? parsed.network : [],
    };

    cachedDiag = result;
    lastDiagTime = Date.now();
    return result;
  } catch (error) {
    const reason = error?.killed || error?.code === "ETIMEDOUT" ? "Tempo de leitura excedido." : "Leitura avançada indisponível.";
    console.warn("[hardware]", reason);
    const isAdmin = await checkIsAdmin().catch(()=>false);
    const fallback = {
      ok: true,
      partial: true,
      warning: reason+" Exibindo dados básicos. Os demais itens não foram confirmados.",
      isAdmin: Boolean(isAdmin),
      os: { caption: os.type(), build: os.release(), arch: os.arch(), version: "Não identificado" },
      motherboard: "Não identificado",
      cpu: { name: os.cpus()[0]?.model || "Não identificado", cores: os.cpus().length, threads: os.cpus().length },
      ram: { totalGB: Math.round((os.totalmem() / 1024 / 1024 / 1024) * 10) / 10, speedMHz: null, moduleCount: null },
      gpu: { name: "Não identificado", driver: "Não identificado" },
      disks: [],
      security: { secureBoot: false, tpmPresent: false, tpmEnabled: false, bitlockerActive: false, rebootPending: false },
      power: { isLaptop: false, batteryPercent: null },
      network: [],
    };
    cachedDiag = fallback;
    lastDiagTime = Date.now();
    return fallback;
  }
}

async function getSecurityAudit() {
  const diag = await getFullDiagnostic();
  const warnings = [];
  const checks = [];

  const adminOk = Boolean(diag.isAdmin);
  checks.push({
    id: "admin",
    name: "Privilégios de Administrador",
    status: adminOk ? "pass" : "fail",
    critical: true,
    message: adminOk
      ? "O painel está sendo executado com privilégios elevados de Administrador."
      : "O painel não possui privilégios de Administrador. Operações de Registro e Serviços falharão.",
  });
  if (!adminOk) warnings.push("Execute o painel como Administrador para aplicar otimizações.");

  const bitlocker = Boolean(diag.security?.bitlockerActive);
  checks.push({
    id: "bitlocker",
    name: "Criptografia de Disco (BitLocker)",
    status: bitlocker ? "warn" : "pass",
    critical: false,
    message: bitlocker
      ? "BitLocker ativo detectado no disco do sistema. Certifique-se de ter sua chave de recuperação de 48 dígitos salva antes de alterar configurações de inicialização ou BIOS."
      : "Criptografia BitLocker inativa ou desativada no disco do sistema.",
  });
  if (bitlocker) warnings.push("BitLocker ativo: mantenha sua chave de recuperação acessível.");

  const isLaptop = Boolean(diag.power?.isLaptop);
  const batteryPct = diag.power?.batteryPercent;
  const batteryLow = isLaptop && batteryPct !== null && batteryPct < 25;
  checks.push({
    id: "power",
    name: "Alimentação & Bateria",
    status: batteryLow ? "warn" : "pass",
    critical: false,
    message: isLaptop
      ? `Dispositivo portátil detectado (${batteryPct}% de bateria). ${batteryLow ? "Bateria baixa: conecte à tomada!" : "Conecte à tomada durante otimizações."}`
      : "Computador Desktop (alimentação contínua via rede elétrica).",
  });
  if (batteryLow) warnings.push("Bateria baixa: conecte o notebook à tomada antes de prosseguir.");

  const cDrive = (diag.disks || []).find((d) => d.letter?.toUpperCase().includes("C:"));
  if (!cDrive) {
    checks.push({
      id: "storage",
      name: "Espaço Livre na Unidade C:",
      status: "warn",
      critical: false,
      message: "Não foi possível consultar o espaço livre da unidade C: no momento.",
    });
    warnings.push("Verifique manualmente o espaço livre na unidade C: antes de prosseguir.");
  } else {
    const freeGB = Number(cDrive.freeGB);
    const diskOk = Number.isFinite(freeGB) && freeGB >= 2.0;
    checks.push({
      id: "storage",
      name: "Espaço Livre na Unidade C:",
      status: diskOk ? "pass" : "fail",
      critical: true,
      message: diskOk
        ? `Espaço suficiente: ${freeGB} GB livres na unidade C: (mínimo exigido: 2.0 GB).`
        : `Espaço em disco insuficiente: apenas ${freeGB} GB livres. Libere espaço antes de criar backups.`,
    });
    if (!diskOk) warnings.push("Menos de 2 GB livres no disco C:. Libere espaço.");
  }

  const rebootPending = Boolean(diag.security?.rebootPending);
  checks.push({
    id: "reboot",
    name: "Ciclo de Reinicialização do Windows",
    status: rebootPending ? "warn" : "pass",
    critical: false,
    message: rebootPending
      ? "Existe uma reinicialização pendente do Windows (após atualizações do sistema). Recomendado reiniciar o PC antes de aplicar novos tweaks."
      : "Nenhuma reinicialização pendente detectada.",
  });
  if (rebootPending) warnings.push("Reinicialização do Windows pendente. Recomendado reiniciar antes de otimizar.");

  if (diag.partial) {
    warnings.push(diag.warning);
    for (const check of checks) {
      if (check.id !== "admin") {
        check.status="warn";
        check.message="Não foi possível verificar este item. Faça uma nova leitura antes de aplicar ajustes.";
      }
    }
  }
  const allPassed = !diag.partial && checks.every((c) => c.status !== "fail");

  return {
    ok: true,
    isAdmin: adminOk,
    canProceed: allPassed,
    allPassed,
    hasWarnings: warnings.length > 0,
    warnings,
    checks,
    diagnostic: diag,
  };
}

module.exports = {
  getFullDiagnostic,
  getSecurityAudit,
  registerSystemSecurityHandlers: (ipcMain) => {
    ipcMain.handle("system:full-diagnostic", async (_e, payload) => {
      return getFullDiagnostic(Boolean(payload?.force));
    });

    ipcMain.handle("system:security-audit", async () => {
      return getSecurityAudit();
    });
  },
};
