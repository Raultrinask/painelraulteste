const { execFile } = require("child_process");
const util = require("util");
const os = require("os");
const { getPowerShellPath } = require("./_powershell.cjs");
const { checkIsAdmin } = require("./_runner.cjs");

const execFileAsync = util.promisify(execFile);

let cachedDiag = null;
let lastDiagTime = 0;

const GENERIC_NAME = "(?i)^(To be filled by O\\.E\\.M\\.|System manufacturer|Default string|Base Board|Base Board Product Name|System Product Name|None|N/A|Unknown)$";

// Registro e .NET apenas. O WMI pode travar por minutos e derrubaria a leitura inteira.
const BASIC_SCRIPT = `
  $ErrorActionPreference = 'SilentlyContinue'
  [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

  $nt = Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion'
  $build = [int]$nt.CurrentBuildNumber
  $product = [string]$nt.ProductName
  # O registro do Windows 11 ainda diz "Windows 10".
  if ($build -ge 22000) { $product = $product -replace '^Windows 10', 'Windows 11' }

  $bios = Get-ItemProperty 'HKLM:\\HARDWARE\\DESCRIPTION\\System\\BIOS'
  $v = @($bios.BaseBoardManufacturer, $bios.SystemManufacturer) | Where-Object { $_ -and ($_ -notmatch '${GENERIC_NAME}') }
  $p = @($bios.BaseBoardProduct, $bios.SystemProductName, $bios.SystemFamily) | Where-Object { $_ -and ($_ -notmatch '${GENERIC_NAME}') }
  $vendor = ([string](@($v)[0])).Trim()
  $model = ([string](@($p)[0])).Trim()
  $board = if ($vendor -and $model -and -not $model.ToLower().Contains($vendor.ToLower())) { "$vendor $model" } elseif ($model) { $model } else { $vendor }

  # DEVICEMAP só lista as placas de vídeo presentes agora; a classe guarda também as antigas.
  $map = Get-Item 'HKLM:\\HARDWARE\\DEVICEMAP\\VIDEO'
  $gpuKeys = @($map.GetValueNames() | Where-Object { $_ -like '\\Device\\Video*' } | ForEach-Object {
    'HKLM:\\' + ([string]$map.GetValue($_) -replace '(?i)^\\\\Registry\\\\Machine\\\\', '')
  })
  $gpus = @($gpuKeys | ForEach-Object { Get-ItemProperty -LiteralPath $_ } | Where-Object { $_.DriverDesc })
  if (-not $gpus.Count) {
    $gpus = @(Get-ChildItem 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}' |
      Where-Object PSChildName -match '^\\d{4}$' | ForEach-Object { Get-ItemProperty -LiteralPath $_.PSPath } | Where-Object { $_.DriverDesc })
  }
  $gpu = $gpus | Sort-Object { [int64]$_.'HardwareInformation.qwMemorySize' } -Descending | Select-Object -First 1

  $disks = @([IO.DriveInfo]::GetDrives() | Where-Object { $_.DriveType -eq 'Fixed' -and $_.IsReady } | ForEach-Object {
    [PSCustomObject]@{
      letter = $_.Name.TrimEnd('\\')
      freeGB = [math]::Round($_.TotalFreeSpace / 1GB, 1)
      totalGB = [math]::Round($_.TotalSize / 1GB, 1)
      fs = [string]$_.DriveFormat
    }
  })
  $network = @([Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() | Where-Object {
    "$($_.NetworkInterfaceType)" -match 'Ethernet|Wireless' -and $_.Description -notmatch '(?i)virtual|vpn|tap-|bluetooth'
  } | ForEach-Object {
    [PSCustomObject]@{
      name = [string]$_.Name
      status = if ("$($_.OperationalStatus)" -eq 'Up') { 'Up' } else { 'Disconnected' }
      linkSpeed = if ($_.Speed -ge 1e9) { "$($_.Speed / 1e9) Gbps" } elseif ($_.Speed -gt 0) { "$([math]::Round($_.Speed / 1e6)) Mbps" } else { '0 bps' }
    }
  })

  Add-Type -AssemblyName System.Windows.Forms
  $power = [Windows.Forms.SystemInformation]::PowerStatus
  $flags = [int]$power.BatteryChargeStatus
  $hasBattery = $null -ne $power -and $flags -ne 255 -and ($flags -band 128) -eq 0

  [PSCustomObject]@{
    os = [PSCustomObject]@{
      caption = if ($product) { "Microsoft $product" } else { '' }
      build = [string]$nt.CurrentBuildNumber
      arch = if ([Environment]::Is64BitOperatingSystem) { '64-bit' } else { '32-bit' }
      version = "$([Environment]::OSVersion.Version.Major).$([Environment]::OSVersion.Version.Minor).$build"
    }
    motherboard = $board
    cpu = [PSCustomObject]@{ name = [string](Get-ItemProperty 'HKLM:\\HARDWARE\\DESCRIPTION\\System\\CentralProcessor\\0').ProcessorNameString }
    gpu = [PSCustomObject]@{ name = [string]$gpu.DriverDesc; driver = [string]$gpu.DriverVersion }
    disks = $disks
    secureBoot = (Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\SecureBoot\\State').UEFISecureBootEnabled -eq 1
    rebootPending = (Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Component Based Servicing\\RebootPending') -or
      (Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\WindowsUpdate\\Auto Update\\RebootRequired')
    wmiDisabled = (Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\Winmgmt').Start -eq 4
    power = [PSCustomObject]@{
      isLaptop = $hasBattery
      batteryPercent = if ($hasBattery -and $power.BatteryLifePercent -le 1) { [int]($power.BatteryLifePercent * 100) } else { $null }
    }
    network = $network
  } | ConvertTo-Json -Depth 5 -Compress
`;

// Só o WMI sabe estes itens. Se ele não responder, o resto do diagnóstico continua válido.
const HARDWARE_SCRIPT = `
  $ErrorActionPreference = 'Stop'
  $cpu = @(Get-CimInstance Win32_Processor)
  $mem = @(Get-CimInstance Win32_PhysicalMemory)
  $speeds = @($mem | ForEach-Object { [int]$_.ConfiguredClockSpeed } | Where-Object { $_ -gt 0 })
  if ($speeds.Count -eq 0) { $speeds = @($mem | ForEach-Object { [int]$_.Speed } | Where-Object { $_ -gt 0 }) }
  [PSCustomObject]@{
    cores = [int]($cpu | Measure-Object NumberOfCores -Sum).Sum
    totalGB = [math]::Round(($mem | Measure-Object Capacity -Sum).Sum / 1GB, 1)
    speedMHz = [int]($speeds | Measure-Object -Average).Average
    moduleCount = $mem.Count
  } | ConvertTo-Json -Compress
`;
const PROTECTION_SCRIPT = `
  $ErrorActionPreference = 'Stop'
  $tpm = Get-Tpm
  $bitlocker = if (Get-Command Get-BitLockerVolume -ErrorAction SilentlyContinue) {
    [bool](Get-BitLockerVolume | Where-Object { "$($_.ProtectionStatus)" -eq 'On' })
  } else { $false }
  [PSCustomObject]@{
    tpmPresent = [bool]$tpm.TpmPresent
    tpmEnabled = [bool]($tpm.TpmEnabled -or $tpm.TpmReady)
    bitlockerActive = $bitlocker
  } | ConvertTo-Json -Compress
`;
const BASIC_TIMEOUT_MS = 30_000;
const WMI_TIMEOUT_MS = 12_000;

async function readJson(script, timeout) {
  const { stdout } = await execFileAsync(
    getPowerShellPath(),
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
    { windowsHide: true, maxBuffer: 2 * 1024 * 1024, timeout }
  );
  return JSON.parse(String(stdout || "").replace(/^\uFEFF/, "").trim());
}

const totalRamGB = () => Math.round((os.totalmem() / 1024 / 1024 / 1024) * 10) / 10;

async function getFullDiagnostic(force = false) {
  const now = Date.now();
  if (!force && cachedDiag && now - lastDiagTime < 15000) {
    return cachedDiag;
  }

  const [basicRead, hardware, protection, isAdmin] = await Promise.all([
    readJson(BASIC_SCRIPT, BASIC_TIMEOUT_MS).then((data) => ({ data }), (error) => ({ error })),
    readJson(HARDWARE_SCRIPT, WMI_TIMEOUT_MS).catch(() => null),
    readJson(PROTECTION_SCRIPT, WMI_TIMEOUT_MS).catch(() => null),
    checkIsAdmin().catch(() => false),
  ]);
  const basic = basicRead.data?.os?.build ? basicRead.data : null;

  const unverified = [];
  if (!hardware) unverified.push("frequência da memória", "núcleos do processador");
  if (!protection) unverified.push("TPM", "BitLocker");
  let warning = null;
  if (!basic) {
    const { error } = basicRead;
    const reason = error?.killed || error?.code === "ETIMEDOUT" ? "Tempo de leitura excedido." : "Leitura avançada indisponível.";
    warning = `${reason} Exibindo dados básicos. Os demais itens não foram confirmados.`;
  } else if (unverified.length) {
    const cause = hardware ? ""
      : basic.wmiDisabled ? " O serviço de informações do Windows (WMI) está desativado neste PC."
      : " O serviço de informações do Windows (WMI) não respondeu. Reinicie o PC e tente novamente.";
    warning = `Não foi possível confirmar: ${unverified.join(", ")}.${cause}`;
  }
  if (warning) console.warn("[hardware]", warning);

  const result = {
    ok: true,
    ...(basic ? {} : { partial: true }),
    ...(warning ? { warning, unverified } : {}),
    timestamp: new Date().toISOString(),
    isAdmin: Boolean(isAdmin),
    os: {
      caption: basic?.os?.caption || os.type(),
      build: basic?.os?.build || os.release(),
      arch: basic?.os?.arch || os.arch(),
      version: basic?.os?.version || "Não identificado",
    },
    motherboard: basic?.motherboard?.trim() || "Não identificado",
    cpu: {
      name: basic?.cpu?.name?.trim() || os.cpus()[0]?.model?.trim() || "Não identificado",
      cores: hardware?.cores || null,
      threads: os.cpus().length,
    },
    ram: {
      totalGB: hardware?.totalGB || totalRamGB(),
      speedMHz: hardware?.speedMHz || null,
      moduleCount: hardware?.moduleCount || null,
    },
    gpu: {
      name: basic?.gpu?.name?.trim() || "Não identificado",
      driver: basic?.gpu?.driver?.trim() || "Não identificado",
    },
    disks: Array.isArray(basic?.disks) ? basic.disks : [],
    security: {
      secureBoot: Boolean(basic?.secureBoot),
      tpmPresent: Boolean(protection?.tpmPresent),
      tpmEnabled: Boolean(protection?.tpmEnabled),
      bitlockerActive: Boolean(protection?.bitlockerActive),
      rebootPending: Boolean(basic?.rebootPending),
    },
    power: {
      isLaptop: Boolean(basic?.power?.isLaptop),
      batteryPercent: basic?.power?.batteryPercent ?? null,
    },
    network: Array.isArray(basic?.network) ? basic.network : [],
  };

  cachedDiag = result;
  lastDiagTime = Date.now();
  return result;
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

  if (diag.warning) warnings.push(diag.warning);
  if (diag.unverified?.includes("BitLocker")) {
    const check = checks.find((c) => c.id === "bitlocker");
    check.status = "warn";
    check.message = "Não foi possível verificar o BitLocker. Confira antes de alterar a inicialização ou a BIOS.";
  }
  if (diag.partial) {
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
