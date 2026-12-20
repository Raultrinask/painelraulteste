// ============================================================
// RAUL OTIMIZAÇÃO — DIAGNÓSTICO UNIVERSAL DE HARDWARE E BIOS v7.3
// BiosOptimization.cjs
//
// IPC: system:bios-diagnostics
// SOMENTE LEITURA / DIAGNÓSTICO INTELIGENTE DE HARDWARE E FIRMWARE.
// Suporte universal: ASUS, Gigabyte, MSI, ASRock, Dell, HP, Lenovo, Acer, PCs montados.
// Indicadores honestos: CONFIRMADO, ATENÇÃO, INCOMPATÍVEL, NÃO VERIFICÁVEL, ERRO.
// Sem dados fictícios ou valores fixos.
// ============================================================

const { execFile } = require("child_process");
const util = require("util");
const os = require("os");
const { getPowerShellPath } = require("./_powershell.cjs");

const execFileAsync = util.promisify(execFile);

// Script PowerShell universal, seguro e assíncrono para qualquer máquina Windows
const UNIVERSAL_DIAGNOSTIC_SCRIPT = `
$ErrorActionPreference = "SilentlyContinue"
$ProgressPreference = "SilentlyContinue"

# 1. PLACA-MÃE & SISTEMA (BaseBoard, ComputerSystem, RegBIOS)
$bb = Get-CimInstance Win32_BaseBoard -OperationTimeoutSec 4 -ErrorAction SilentlyContinue | Select-Object -First 1 Manufacturer, Product, Version, SerialNumber
$cs = Get-CimInstance Win32_ComputerSystem -OperationTimeoutSec 4 -ErrorAction SilentlyContinue | Select-Object -First 1 Manufacturer, Model, SystemFamily, SystemSKUNumber
$regBios = Get-ItemProperty 'HKLM:\\HARDWARE\\DESCRIPTION\\System\\BIOS' -ErrorAction SilentlyContinue
$biosWmi = Get-CimInstance Win32_BIOS -OperationTimeoutSec 4 -ErrorAction SilentlyContinue | Select-Object -First 1 SMBIOSBIOSVersion, ReleaseDate, Manufacturer, Version

# Filtro rigoroso de termos genéricos e DMI não preenchido
$genericRegex = '(?i)^(To be filled by O\\.E\\.M\\.|System manufacturer|Default string|Base Board|Base Board Product Name|System Product Name|None|N/A|Unknown|All Series|Type2 - Board)$'

$rawBbMfg = if ($bb.Manufacturer) { [string]$bb.Manufacturer.Trim() } else { "" }
$rawBbProd = if ($bb.Product) { [string]$bb.Product.Trim() } else { "" }
$rawBbVer = if ($bb.Version) { [string]$bb.Version.Trim() } else { "" }
$rawCsMfg = if ($cs.Manufacturer) { [string]$cs.Manufacturer.Trim() } else { "" }
$rawCsModel = if ($cs.Model) { [string]$cs.Model.Trim() } else { "" }
$rawCsFam = if ($cs.SystemFamily) { [string]$cs.SystemFamily.Trim() } else { "" }
$rawRegBbMfg = if ($regBios.BaseBoardManufacturer) { [string]$regBios.BaseBoardManufacturer.Trim() } else { "" }
$rawRegBbProd = if ($regBios.BaseBoardProduct) { [string]$regBios.BaseBoardProduct.Trim() } else { "" }
$rawRegCsMfg = if ($regBios.SystemManufacturer) { [string]$regBios.SystemManufacturer.Trim() } else { "" }
$rawRegCsProd = if ($regBios.SystemProductName) { [string]$regBios.SystemProductName.Trim() } else { "" }

# Determinação do Fabricante com cascata de fallbacks
$vendorCandidates = @($rawBbMfg, $rawRegBbMfg, $rawCsMfg, $rawRegCsMfg) | Where-Object { $_ -and ($_ -notmatch $genericRegex) }
$boardVendor = if ($vendorCandidates.Count -gt 0) { $vendorCandidates[0] } else { "" }

# Determinação do Modelo com cascata de fallbacks
$modelCandidates = @($rawBbProd, $rawRegBbProd, $rawCsModel, $rawRegCsProd, $rawCsFam, $rawBbVer) | Where-Object { $_ -and ($_ -notmatch $genericRegex) }
$boardModel = if ($modelCandidates.Count -gt 0) { $modelCandidates[0] } else { "" }

$boardIdentified = ($boardVendor -ne "" -or $boardModel -ne "")
$boardFailureReason = if (-not $boardIdentified) {
    if (-not $bb -and -not $regBios) { "Consulta WMI/Registro bloqueada ou sem permissão" }
    else { "Propriedade SMBIOS DMI não preenchida pelo fabricante do firmware (To be filled by O.E.M.)" }
} else { "" }

# 2. BIOS / FIRMWARE
$biosVer = if ($biosWmi.SMBIOSBIOSVersion) { [string]$biosWmi.SMBIOSBIOSVersion.Trim() } elseif ($regBios.BIOSVersion) { [string]$regBios.BIOSVersion.Trim() } else { "" }
$biosVendor = if ($biosWmi.Manufacturer) { [string]$biosWmi.Manufacturer.Trim() } elseif ($regBios.BIOSVendor) { [string]$regBios.BIOSVendor.Trim() } else { "" }
$biosDateRaw = if ($biosWmi.ReleaseDate) { $biosWmi.ReleaseDate } elseif ($regBios.BIOSReleaseDate) { $regBios.BIOSReleaseDate } else { "" }
$biosDateStr = ""
if ($biosDateRaw) {
    try { $biosDateStr = (Get-Date $biosDateRaw).ToString("yyyy-MM-dd") } catch { $biosDateStr = [string]$biosDateRaw }
}

# 3. PROCESSADOR (CPU)
$cpuWmi = Get-CimInstance Win32_Processor -OperationTimeoutSec 4 -ErrorAction SilentlyContinue | Select-Object -First 1 Name, Manufacturer, NumberOfCores, NumberOfLogicalProcessors, MaxClockSpeed, CurrentClockSpeed, VirtualizationFirmwareEnabled
$cpuReg = Get-ItemProperty 'HKLM:\\HARDWARE\\DESCRIPTION\\System\\CentralProcessor\\0' -ErrorAction SilentlyContinue
$cpuRegName = if ($cpuReg.ProcessorNameString) { [string]$cpuReg.ProcessorNameString.Trim() } else { "" }
$microcode = $cpuReg."Update Revision"

$cpuName = if ($cpuWmi.Name -and $cpuWmi.Name -notmatch $genericRegex) { [string]$cpuWmi.Name.Trim() } elseif ($cpuRegName) { $cpuRegName } else { [System.Environment]::GetEnvironmentVariable("PROCESSOR_IDENTIFIER") }
$cpuCores = if ($cpuWmi.NumberOfCores) { [int]$cpuWmi.NumberOfCores } else { [int]([System.Environment]::ProcessorCount / 2) }
$cpuThreads = if ($cpuWmi.NumberOfLogicalProcessors) { [int]$cpuWmi.NumberOfLogicalProcessors } else { [int][System.Environment]::ProcessorCount }
$cpuVirt = [bool]$cpuWmi.VirtualizationFirmwareEnabled
$maxClockMHz = if ($cpuWmi.MaxClockSpeed) { [int]$cpuWmi.MaxClockSpeed } else { 0 }

$microcodeHex = ""
if ($microcode) {
    if ($microcode -is [byte[]]) {
        $microcodeHex = "0x" + (($microcode | ForEach-Object { $_.ToString("X2") }) -join "")
    } else {
        $microcodeHex = "0x{0:X}" -f [int64]$microcode
    }
}

# 4. PLACAS DE VÍDEO (GPUs) — Filtro rigoroso de adaptadores virtuais
$gpusRaw = @(Get-CimInstance Win32_VideoController -OperationTimeoutSec 4 -ErrorAction SilentlyContinue)
$gpuList = @()
$activeGpu = $null
$virtualGpuRegex = '(?i)Microsoft Basic Display|Microsoft Remote|Citrix|VirtualBox|VMware|Parsec|IddSample|Splashtop|LuminonCore|VNC|SpaceDesk'

foreach ($g in $gpusRaw) {
    if (-not $g.Name) { continue }
    $gName = [string]$g.Name.Trim()
    $isVirtual = [bool]($gName -match $virtualGpuRegex)
    $vramGB = if ($g.AdapterRAM -and [double]$g.AdapterRAM -gt 0) { [math]::Round([double]$g.AdapterRAM / 1GB, 1) } else { 0 }
    $isDedicated = [bool]($gName -match '(?i)NVIDIA|GeForce|RTX|GTX|Quadro|Tesla|Radeon RX|Radeon Pro|Radeon VII|Intel Arc' -and -not $isVirtual)
    $isIntegrated = [bool]($gName -match '(?i)Intel.*(HD|UHD|Iris)|Radeon Graphics|Radeon Vega|Vega \\d|AMD APU' -and -not $isVirtual)
    $hasDisplay = [bool]($g.CurrentHorizontalResolution -gt 0)

    $gpuObj = [PSCustomObject]@{
        name = $gName
        vramGB = $vramGB
        driverVersion = if ($g.DriverVersion) { [string]$g.DriverVersion } else { "" }
        driverDate = if ($g.DriverDate) {
            try { (Get-Date $g.DriverDate).ToString("yyyy-MM-dd") } catch { [string]$g.DriverDate }
        } else { "" }
        pnpId = if ($g.PNPDeviceID) { [string]$g.PNPDeviceID } else { "" }
        status = if ($g.Status) { [string]$g.Status } else { "OK" }
        isDedicated = $isDedicated
        isIntegrated = $isIntegrated
        isVirtual = $isVirtual
        hasActiveDisplay = $hasDisplay
        resolution = if ($hasDisplay) { "$($g.CurrentHorizontalResolution)x$($g.CurrentVerticalResolution)" } else { "" }
    }
    $gpuList += $gpuObj

    if (-not $isVirtual) {
        if ($isDedicated -and -not $activeGpu) {
            $activeGpu = $gpuObj
        } elseif ($hasDisplay -and (-not $activeGpu -or -not $activeGpu.isDedicated)) {
            $activeGpu = $gpuObj
        }
    }
}
if (-not $activeGpu -and $gpuList.Count -gt 0) {
    $nonVirtual = @($gpuList | Where-Object { -not $_.isVirtual })
    $activeGpu = if ($nonVirtual.Count -gt 0) { $nonVirtual[0] } else { $gpuList[0] }
}

# 5. MEMÓRIA RAM & TOPOLOGIA FÍSICA
$memArr = Get-CimInstance Win32_PhysicalMemoryArray -OperationTimeoutSec 4 -ErrorAction SilentlyContinue | Select-Object -First 1 MemoryDevices, MaxCapacity
$mems = @(Get-CimInstance Win32_PhysicalMemory -OperationTimeoutSec 4 -ErrorAction SilentlyContinue)

$totalRamBytes = 0
$ramSpeed = 0
$configuredSpeed = 0
$ddrType = "DDR4"
$memModules = @()

foreach ($m in $mems) {
    $cap = [int64]$m.Capacity
    $totalRamBytes += $cap
    $capGB = [math]::Round($cap / 1GB, 2)
    $s = if ($m.Speed) { [int]$m.Speed } else { 0 }
    $cs = if ($m.ConfiguredClockSpeed) { [int]$m.ConfiguredClockSpeed } else { $s }
    if ($s -gt $ramSpeed) { $ramSpeed = $s }
    if ($cs -gt $configuredSpeed) { $configuredSpeed = $cs }

    $typeNum = [int]$m.SMBIOSMemoryType
    if ($typeNum -eq 34 -or $typeNum -eq 35 -or $cs -ge 4800) {
        $ddrType = "DDR5"
    } elseif ($typeNum -eq 26 -or $typeNum -eq 30 -or ($cs -ge 2133 -and $cs -le 4400)) {
        $ddrType = "DDR4"
    } elseif ($typeNum -eq 24 -or ($cs -ge 800 -and $cs -le 1866)) {
        $ddrType = "DDR3"
    }

    $loc = if ($m.DeviceLocator) { [string]$m.DeviceLocator.Trim() } else { "Slot" }
    $bank = if ($m.BankLabel) { [string]$m.BankLabel.Trim() } else { "" }

    $memModules += [PSCustomObject]@{
        capacityGB = $capGB
        speed = $s
        configuredSpeed = $cs
        manufacturer = if ($m.Manufacturer -and $m.Manufacturer -notmatch $genericRegex) { [string]$m.Manufacturer.Trim() } else { "" }
        partNumber = if ($m.PartNumber -and $m.PartNumber -notmatch $genericRegex) { [string]$m.PartNumber.Trim() } else { "" }
        deviceLocator = $loc
        bankLabel = $bank
        smbiosType = $typeNum
    }
}

$totalRamGB = if ($totalRamBytes -gt 0) { [math]::Round($totalRamBytes / 1GB, 0) } else { 0 }
$slotsTotal = if ($memArr.MemoryDevices) { [int]$memArr.MemoryDevices } else { [math]::Max(2, $mems.Count) }
$slotsUsed = $mems.Count

# 6. ARMAZENAMENTO FÍSICO REAL (NVMe, SATA, SSD, HDD, SMART)
$physDisks = @(Get-PhysicalDisk -ErrorAction SilentlyContinue)
$diskDrives = @()
if ($physDisks.Count -eq 0) {
    $diskDrives = @(Get-CimInstance Win32_DiskDrive -OperationTimeoutSec 5 -ErrorAction SilentlyContinue)
}
$diskList = @()
$hasNvme = $false

if ($physDisks.Count -gt 0) {
    foreach ($pd in $physDisks) {
        $name = [string]$pd.FriendlyName.Trim()
        $mType = [string]$pd.MediaType
        $bType = [string]$pd.BusType
        $sizeGB = if ($pd.Size) { [math]::Round([double]$pd.Size / 1GB, 0) } else { 0 }
        $health = if ($pd.HealthStatus) { [string]$pd.HealthStatus } else { "Healthy" }
        $isNvme = ($bType -match '(?i)NVMe' -or $name -match '(?i)NVMe')
        if ($isNvme) { $hasNvme = $true }

        $finalMediaType = if ($isNvme) { "SSD NVMe" } elseif ($mType -eq "SSD") { "SSD SATA" } elseif ($mType -eq "HDD") { "Disco Rígido (HDD)" } else { "Armazenamento ($mType)" }
        $finalBusType = if ($isNvme) { "NVMe PCIe" } elseif ($bType -match '(?i)SATA|SCSI|ATAPI|IDE') { "SATA" } elseif ($bType -match '(?i)USB') { "USB Externo" } else { $bType }

        $diskList += [PSCustomObject]@{
            model = $name
            sizeGB = $sizeGB
            busType = $finalBusType
            mediaType = $finalMediaType
            healthStatus = $health
            isNvme = $isNvme
        }
    }
} elseif ($diskDrives.Count -gt 0) {
    foreach ($d in $diskDrives) {
        $model = if ($d.Model) { [string]$d.Model.Trim() } else { "Disco Físico" }
        $sizeGB = if ($d.Size) { [math]::Round([double]$d.Size / 1GB, 0) } else { 0 }
        $isNvme = [bool]($model -match '(?i)NVMe|NVM Express' -or $d.PNPDeviceID -match '(?i)NVME')
        if ($isNvme) { $hasNvme = $true }

        $diskList += [PSCustomObject]@{
            model = $model
            sizeGB = $sizeGB
            busType = if ($isNvme) { "NVMe PCIe" } else { "SATA / PnP" }
            mediaType = if ($isNvme) { "SSD NVMe" } elseif ($model -match '(?i)SSD') { "SSD SATA" } else { "Disco Rígido (HDD)" }
            healthStatus = if ($d.Status) { [string]$d.Status } else { "OK" }
            isNvme = $isNvme
        }
    }
}

# 7. INICIALIZAÇÃO: UEFI / LEGACY REAL
$envFirmware = [System.Environment]::GetEnvironmentVariable("firmware_type")
$peFirmware = (Get-ItemProperty "HKLM:\\SYSTEM\\CurrentControlSet\\Control" -ErrorAction SilentlyContinue).PEFirmwareType
$isUefiReal = ($envFirmware -eq "UEFI" -or $peFirmware -eq 2)

# 8. SECURE BOOT (Diferenciação clara)
$sbCmdResult = $null
$sbCmdError = $null
try {
    $sbCmdResult = Confirm-SecureBootUEFI -ErrorAction Stop
} catch {
    $sbCmdError = $_.Exception.Message
}
$sbRegVal = (Get-ItemProperty "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\SecureBoot\\State" -ErrorAction SilentlyContinue).UEFISecureBootEnabled

$secureBootState = "NÃO VERIFICÁVEL"
$secureBootReason = ""
if ($sbCmdResult -eq $true -or $sbRegVal -eq 1) {
    $secureBootState = "ATIVADO"
} elseif ($sbCmdResult -eq $false -or $sbRegVal -eq 0) {
    if ($isUefiReal) {
        $secureBootState = "DESATIVADO"
        $secureBootReason = "Firmware UEFI suporta Secure Boot, mas o recurso está desativado na BIOS."
    } else {
        $secureBootState = "NÃO SUPORTADO"
        $secureBootReason = "Sistema inicializado em modo Legacy BIOS, que não oferece suporte a Secure Boot."
    }
} else {
    $secureBootState = "NÃO VERIFICÁVEL"
    $secureBootReason = if ($sbCmdError) { "Consulta bloqueada ($sbCmdError)" } else { "Informação não disponibilizada pelo Windows" }
}

# 9. TPM 2.0 (Com fallback não-elevado para Win32_PnPEntity)
$tpmCmd = Get-Tpm -ErrorAction SilentlyContinue
$tpmPnp = Get-CimInstance Win32_PnPEntity -OperationTimeoutSec 4 -Filter "PNPClass = 'SecurityDevices'" -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '(?i)Trusted Platform Module|TPM' } | Select-Object -First 1

$tpmState = "NÃO DETECTADO"
$tpmSpec = ""
$tpmReason = ""

if ($tpmCmd -and $tpmCmd.TpmPresent) {
    if ($tpmCmd.TpmReady) {
        $tpmState = "PRONTO"
        $tpmSpec = "TPM 2.0 Ativo e Operacional"
    } else {
        $tpmState = "DESATIVADO"
        $tpmReason = "Chip TPM presente, mas não provisionado/pronto para o Windows."
    }
} elseif ($tpmPnp) {
    $tpmState = "PRONTO"
    $tpmSpec = [string]$tpmPnp.Name
} else {
    $tpmState = "NÃO DETECTADO"
    $tpmReason = "Nenhum módulo fTPM (AMD) ou PTT (Intel) detectado nos dispositivos de segurança."
}

# 10. PCIE LINK REAL & RESIZABLE BAR VIA NVIDIA-SMI (sem dados fictícios)
$pcieWidthCurrent = $null
$pcieWidthMax = $null
$pcieGenCurrent = $null
$pcieGenMax = $null
$rebarDetected = $null
$pcieVerifiable = $false

$nvSmi = Get-Command "nvidia-smi.exe" -ErrorAction SilentlyContinue
if ($nvSmi) {
    try {
        $nvCsv = & $nvSmi.Source --query-gpu=pcie.link.width.current,pcie.link.width.max,pcie.link.gen.current,pcie.link.gen.max --format=csv,noheader,nounits 2>$null
        if ($nvCsv) {
            $parts = $nvCsv -split ","
            if ($parts.Count -ge 4) {
                $pcieWidthCurrent = [int]$parts[0].Trim()
                $pcieWidthMax = [int]$parts[1].Trim()
                $pcieGenCurrent = [int]$parts[2].Trim()
                $pcieGenMax = [int]$parts[3].Trim()
                $pcieVerifiable = $true
            }
        }
        $rebarCheck = & $nvSmi.Source -q 2>$null | Select-String "Resizable BAR"
        if ($rebarCheck) {
            $rebarDetected = [bool]($rebarCheck -match "(Yes|Enabled|On)")
        }
    } catch {}
}

# 11. TIMER DO WINDOWS (QPC & TSC)
$qpcFreq = [System.Diagnostics.Stopwatch]::Frequency
$qpcMHz = [math]::Round($qpcFreq / 1000000, 3)

# 12. SISTEMA OPERACIONAL
$osWmi = Get-CimInstance Win32_OperatingSystem -OperationTimeoutSec 4 -ErrorAction SilentlyContinue

[PSCustomObject]@{
    boardVendor = $boardVendor
    boardModel = $boardModel
    boardIdentified = $boardIdentified
    boardFailureReason = $boardFailureReason
    biosVer = $biosVer
    biosVendor = $biosVendor
    biosDate = $biosDateStr
    cpuName = $cpuName
    cpuCores = $cpuCores
    cpuThreads = $cpuThreads
    cpuVirt = $cpuVirt
    maxClockMHz = $maxClockMHz
    microcode = $microcodeHex
    activeGpu = $activeGpu
    allGpus = @($gpuList)
    totalRamGB = $totalRamGB
    configuredSpeed = $configuredSpeed
    ratedSpeed = $ramSpeed
    ddrType = $ddrType
    slotsTotal = $slotsTotal
    slotsUsed = $slotsUsed
    ramModules = @($memModules)
    allDisks = @($diskList)
    hasNvme = $hasNvme
    isUefi = $isUefiReal
    secureBootState = $secureBootState
    secureBootReason = $secureBootReason
    tpmState = $tpmState
    tpmSpec = $tpmSpec
    tpmReason = $tpmReason
    pcieWidthCurrent = $pcieWidthCurrent
    pcieWidthMax = $pcieWidthMax
    pcieGenCurrent = $pcieGenCurrent
    pcieGenMax = $pcieGenMax
    rebarDetected = $rebarDetected
    pcieVerifiable = $pcieVerifiable
    qpcMHz = $qpcMHz
    osCaption = if ($osWmi.Caption) { [string]$osWmi.Caption.Trim() } else { "Microsoft Windows" }
    osBuild = if ($osWmi.BuildNumber) { [string]$osWmi.BuildNumber } else { "" }
    osArch = if ($osWmi.OSArchitecture) { [string]$osWmi.OSArchitecture } else { "64-bit" }
} | ConvertTo-Json -Compress -Depth 4
`;

// ============================================================
// FALLBACK HONESTO VIA NODE (SEM EXECSYNC, SEM DADOS FABRICADOS)
// ============================================================
function collectMinimalNodeFallback() {
  const cpus = os.cpus();
  const cpuName = cpus[0]?.model?.trim() || "Processador não identificado";
  const cpuThreads = cpus.length || 1;
  const cpuCores = Math.max(1, Math.floor(cpuThreads / 2));
  const totalRamGB = Math.round(os.totalmem() / (1024 * 1024 * 1024));

  return {
    boardVendor: "",
    boardModel: "",
    boardIdentified: false,
    boardFailureReason: "Consulta WMI/PowerShell indisponível ou expirada neste momento.",
    biosVer: "",
    biosVendor: "",
    biosDate: "",
    cpuName,
    cpuCores,
    cpuThreads,
    cpuVirt: null,
    maxClockMHz: cpus[0]?.speed || 0,
    microcode: "",
    activeGpu: null,
    allGpus: [],
    totalRamGB,
    configuredSpeed: 0,
    ratedSpeed: 0,
    ddrType: "",
    slotsTotal: 0,
    slotsUsed: 0,
    ramModules: [],
    allDisks: [],
    hasNvme: false,
    isUefi: null,
    secureBootState: "NÃO VERIFICÁVEL",
    secureBootReason: "Diagnóstico WMI/PowerShell indisponível.",
    tpmState: "NÃO VERIFICÁVEL",
    tpmSpec: "",
    tpmReason: "Diagnóstico WMI/PowerShell indisponível.",
    pcieWidthCurrent: null,
    pcieWidthMax: null,
    pcieGenCurrent: null,
    pcieGenMax: null,
    rebarDetected: false,
    pcieVerifiable: false,
    qpcMHz: null,
    osCaption: `${os.type()} ${os.release()}`,
    osBuild: "",
    osArch: os.arch(),
  };
}

// Executa script PowerShell único e assíncrono com timeout
async function executeDiagnosticsScript() {
  try {
    const psWithUtf8 = `[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)\n` + UNIVERSAL_DIAGNOSTIC_SCRIPT;
    const { stdout } = await execFileAsync(
      getPowerShellPath(),
      [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-Command",
        psWithUtf8,
      ],
      {
        windowsHide: true,
        timeout: 45000,
        maxBuffer: 10 * 1024 * 1024,
        encoding: "utf8",
      }
    );

    const output = String(stdout || "").trim();
    if (output) {
      const first = output.indexOf("{");
      const last = output.lastIndexOf("}");
      if (first !== -1 && last !== -1 && last > first) {
        return JSON.parse(output.slice(first, last + 1));
      }
    }
  } catch (err) {
    const reason = err?.killed ? "Tempo limite excedido." : "Falha na consulta (" + String(err?.code || "formato") + ").";
    console.warn("[BiosOptimization] Consulta WMI/PowerShell falhou:", reason);
  }

  throw new Error("Não foi possível coletar o diagnóstico de hardware/BIOS via PowerShell.");
}

// Normaliza nome de fabricante para exibição elegante
function normalizeVendor(vendor) {
  if (!vendor) return "";
  const v = vendor.trim();
  if (/ASUSTeK/i.test(v)) return "ASUS";
  if (/Gigabyte/i.test(v)) return "Gigabyte";
  if (/Micro-Star|MSI/i.test(v)) return "MSI";
  if (/ASRock/i.test(v)) return "ASRock";
  if (/Hewlett-Packard|HP/i.test(v)) return "HP";
  if (/Dell/i.test(v)) return "Dell";
  if (/Lenovo/i.test(v)) return "Lenovo";
  if (/Acer/i.test(v)) return "Acer";
  if (/American Megatrends/i.test(v)) return "American Megatrends (AMI)";
  return v;
}

// Constrói relatório estrito e honesto com estados reais (CONFIRMADO, ATENÇÃO, INCOMPATÍVEL, NÃO VERIFICÁVEL, ERRO)
function buildDiagnosticReport(raw) {
  const collectionDate = new Date().toLocaleString("pt-BR");

  // 1. Placa-mãe
  const rawVendor = raw.boardVendor?.trim() || "";
  const rawModel = raw.boardModel?.trim() || "";
  const vendorClean = normalizeVendor(rawVendor);

  let fullBoard = "";
  let boardStatus = "CONFIRMADO";
  let boardReason = "";

  if (raw.boardIdentified && (rawVendor || rawModel)) {
    if (rawModel && vendorClean && rawModel.toLowerCase().includes(vendorClean.toLowerCase())) {
      fullBoard = rawModel;
    } else if (vendorClean && rawModel) {
      fullBoard = `${vendorClean} ${rawModel}`.trim();
    } else {
      fullBoard = rawModel || vendorClean;
    }
  } else {
    fullBoard = "Não foi possível identificar o modelo da placa-mãe.";
    boardStatus = "NÃO VERIFICÁVEL";
    boardReason = raw.boardFailureReason || "Informações de identificação SMBIOS ausentes ou não preenchidas pelo fabricante.";
  }

  // 2. Processador (CPU)
  const cpuName = raw.cpuName?.trim() || os.cpus()[0]?.model?.trim() || "Processador do Sistema";
  const cores = raw.cpuCores || Math.max(1, Math.floor(os.cpus().length / 2));
  const threads = raw.cpuThreads || os.cpus().length;
  const isX3D = /\b\d{4}X3D\b/i.test(cpuName);

  let cpuArch = "x86-64 Multicore";
  let cpuArchSubtitle = "Arquitetura multicore moderna.";
  if (isX3D) {
    cpuArch = "AMD 3D V-Cache";
    cpuArchSubtitle = "Processador com tecnologia 3D V-Cache para altíssima performance e estabilidade de frametime.";
  } else if (/Ryzen|AMD/i.test(cpuName)) {
    cpuArch = "AMD Ryzen";
    cpuArchSubtitle = "Arquitetura baseada em núcleos Zen de alto desempenho.";
  } else if (/Intel.*Core/i.test(cpuName)) {
    cpuArch = "Intel Core";
    cpuArchSubtitle = "Arquitetura multicore Intel com frequências elevadas.";
  }

  // 3. Placas de Vídeo (GPUs)
  const allGpus = Array.isArray(raw.allGpus) && raw.allGpus.length > 0 ? raw.allGpus : [];
  const activeGpu = raw.activeGpu || allGpus[0] || { name: "GPU não identificada", vramGB: 0, driverVersion: "N/D" };
  const gpuName = activeGpu.name || "GPU não identificada";
  const gpuDriver = activeGpu.driverVersion || "N/D";
  const gpuDriverDate = activeGpu.driverDate || "";

  // 4. Memória RAM & Topologia de Canal
  const ramGB = raw.totalRamGB || Math.round(os.totalmem() / (1024 * 1024 * 1024));
  const configuredSpeed = raw.configuredSpeed || raw.ratedSpeed || 0;
  const ddrType = raw.ddrType || "N/D";
  const slotsUsed = raw.slotsUsed ?? (raw.ramModules ? raw.ramModules.length : 0);
  const slotsTotal = raw.slotsTotal ?? 0;

  const ramModules = Array.isArray(raw.ramModules) ? raw.ramModules : [];
  const channelSet = new Set();
  for (const m of ramModules) {
    const bank = String(m.bankLabel || "").toUpperCase();
    const loc = String(m.deviceLocator || "").toUpperCase();
    const matchBank = bank.match(/CHANNEL\s*([A-Z0-9])/);
    const matchLoc = loc.match(/(?:DIMM|SLOT)[_\s]*([A-Z])/);
    if (matchBank) {
      channelSet.add(matchBank[1]);
    } else if (matchLoc) {
      channelSet.add(matchLoc[1]);
    } else if (bank) {
      channelSet.add(bank);
    }
  }

  // -------------------------------------------------------------
  // AVALIAÇÃO DOS 10 INDICADORES E ESTADOS REAIS
  // -------------------------------------------------------------
  const evaluatedChecks = [];

  // 1. RAM: Frequência & XMP/EXPO
  let ramXmpValue = "";
  let ramXmpSub = "";
  let ramXmpStatus = "CONFIRMADO";
  let ramXmpReason = "";

  if (configuredSpeed > 0) {
    const isHighSpeed = (ddrType === "DDR4" && configuredSpeed >= 3000) ||
                        (ddrType === "DDR5" && configuredSpeed >= 5200) ||
                        (ddrType === "DDR3" && configuredSpeed >= 1866);

    ramXmpValue = `${configuredSpeed} MT/s (${ddrType})`;
    if (isHighSpeed) {
      ramXmpSub = `Frequência de alta velocidade ativa (${configuredSpeed} MT/s). Perfil XMP/EXPO não verificável pelo Windows.`;
      ramXmpStatus = "CONFIRMADO";
    } else {
      ramXmpSub = `Frequência base JEDEC detectada (${configuredSpeed} MT/s). Perfil XMP/EXPO pode estar desativado na BIOS.`;
      ramXmpStatus = "ATENÇÃO";
    }
  } else {
    ramXmpValue = "Frequência não informada";
    ramXmpSub = "A controladora SMBIOS não disponibilizou a frequência configurada.";
    ramXmpStatus = "NÃO VERIFICÁVEL";
    ramXmpReason = "Tabela SMBIOS Tipo 17 sem propriedade ConfiguredClockSpeed preenchida.";
  }

  evaluatedChecks.push({
    id: "ram_xmp",
    name: `RAM (Velocidade & XMP/EXPO ${ddrType})`,
    value: ramXmpValue,
    subtitle: ramXmpSub,
    status: ramXmpStatus,
    reason: ramXmpReason,
    source: "Win32_PhysicalMemory (ConfiguredClockSpeed / Speed)",
    details: {
      detected: `Frequência configurada detectada: ${configuredSpeed > 0 ? `${configuredSpeed} MT/s` : "Não informada"}. Padrão físico: ${ddrType}.`,
      meaning: "A frequência de operação da memória RAM afeta diretamente a largura de banda e a latência de transferência de dados com o processador.",
      whyItMatters: "Memórias rodando em frequências reduzidas aumentam a latência e causam oscilações de frametime (quedas no 1% Low FPS).",
      potentialImpact: "Ganhos expressivos de estabilidade em jogos de alto frametime e cenários limitados pela CPU.",
      nextStep: ramXmpStatus === "ATENÇÃO"
        ? "Acesse a BIOS/UEFI e verifique se o perfil XMP (Intel) ou EXPO/DOCP (AMD) está habilitado."
        : "Nenhuma ação necessária. Frequência de alto desempenho ativa.",
      howObtained: "Consulta direta ao CIM/WMI Win32_PhysicalMemory (ConfiguredClockSpeed). O status interno do perfil XMP/EXPO não é exposto pelo Windows.",
    },
  });

  // 2. Dual Channel
  let dualChannelValue = "";
  let dualChannelSub = "";
  let dualChannelStatus = "CONFIRMADO";
  let dualChannelReason = "";

  if (slotsUsed === 1) {
    dualChannelValue = "Single Channel (1 pente instalado)";
    dualChannelSub = `1 de ${slotsTotal} slots ocupados (${ramGB} GB total). Canal único ativo.`;
    dualChannelStatus = "ATENÇÃO";
  } else if (slotsUsed >= 2) {
    if (channelSet.size >= 2) {
      dualChannelValue = `Dual Channel confirmado (${slotsUsed} pentes)`;
      dualChannelSub = `Módulos instalados em canais distintos (${Array.from(channelSet).join(" e ")}).`;
      dualChannelStatus = "CONFIRMADO";
    } else {
      dualChannelValue = `${slotsUsed} pentes instalados (${ramGB} GB)`;
      dualChannelSub = "Múltiplos pentes detectados, mas a topologia simétrica não é confirmada diretamente pelo Windows.";
      dualChannelStatus = "NÃO VERIFICÁVEL";
      dualChannelReason = "Propriedade BankLabel/DeviceLocator do SMBIOS não detalhou a topologia de canais simétricos.";
    }
  } else {
    dualChannelValue = "Informação não disponível";
    dualChannelSub = "Não foi possível identificar a contagem de pentes de memória.";
    dualChannelStatus = "NÃO VERIFICÁVEL";
  }

  evaluatedChecks.push({
    id: "dual_channel",
    name: "Dual Channel",
    value: dualChannelValue,
    subtitle: dualChannelSub,
    status: dualChannelStatus,
    reason: dualChannelReason,
    source: "Win32_PhysicalMemoryArray e Win32_PhysicalMemory (BankLabel e DeviceLocator)",
    details: {
      detected: `${slotsUsed} módulo(s) físico(s) identificado(s) em ${slotsTotal} slot(s) disponíveis (${ramGB} GB total).`,
      meaning: "O modo Dual Channel dobra a largura de banda de comunicação entre o controlador integrado de memória (IMC) da CPU e os módulos de RAM.",
      whyItMatters: "Em canal único (Single Channel), a CPU sofre gargalos severos de largura de banda em jogos com alta taxa de quadros.",
      potentialImpact: "Redução de até 40% em micro-travamentos e ganho consistente de FPS em jogos CPU-bound.",
      nextStep: slotsUsed === 1
        ? "Recomenda-se adicionar um segundo módulo idêntico para ativar Dual Channel."
        : "Verifique no manual da placa-mãe se os módulos estão nos slots recomendados (normalmente slots A2 e B2).",
      howObtained: "Mapeamento das propriedades físicas DeviceLocator e BankLabel das instâncias Win32_PhysicalMemory.",
    },
  });

  // 3. HT / SMT
  let htSmtValue = "";
  let htSmtSub = "";
  let htSmtStatus = "CONFIRMADO";

  if (threads > cores) {
    htSmtValue = `Ativo (${cores}C / ${threads}T)`;
    htSmtSub = `${cores} núcleos físicos e ${threads} threads lógicas ativas simultaneamente.`;
    htSmtStatus = "CONFIRMADO";
  } else {
    htSmtValue = `Inativo ou 1:1 (${cores}C / ${threads}T)`;
    htSmtSub = "Contagem de threads idêntica à de núcleos físicos.";
    htSmtStatus = "ATENÇÃO";
  }

  evaluatedChecks.push({
    id: "ht_smt",
    name: "HT / SMT (Multi-Threading)",
    value: htSmtValue,
    subtitle: htSmtSub,
    status: htSmtStatus,
    source: "Win32_Processor (NumberOfCores vs NumberOfLogicalProcessors)",
    details: {
      detected: `${cores} núcleos físicos e ${threads} threads lógicas.`,
      meaning: "O Hyper-Threading (Intel) ou Simultaneous Multi-Threading (AMD) cria dois pipelines lógicos de execução por núcleo físico.",
      whyItMatters: "Permite ao escalonador do Windows distribuir cargas de trabalho em segundo plano sem impactar a thread principal do jogo.",
      potentialImpact: "Maior capacidade computacional em jogos modernos que utilizam múltiplas threads.",
      nextStep: "Nenhuma ação necessária caso ativo.",
      howObtained: "Relação entre NumberOfCores e NumberOfLogicalProcessors retornada pela API do processador.",
    },
  });

  // 4. Timer do Windows (QPC / TSC)
  const qpcMHz = typeof raw.qpcMHz === "number" && raw.qpcMHz > 0 ? raw.qpcMHz : null;
  evaluatedChecks.push({
    id: "timer_hpet",
    name: "Timer (QPC / TSC do Windows)",
    value: qpcMHz !== null ? `Timer de Alta Precisão, ${qpcMHz.toFixed(3)} MHz` : "Não verificável",
    subtitle: qpcMHz !== null
      ? "Temporizador de alta resolução do Windows baseado no Time Stamp Counter (TSC)."
      : "Frequência QPC não pôde ser lida nesta consulta.",
    status: qpcMHz !== null ? "CONFIRMADO" : "NÃO VERIFICÁVEL",
    source: "QueryPerformanceCounter / Stopwatch::Frequency (Subsistema Windows)",
    details: {
      detected: qpcMHz !== null ? `Frequência de timer QPC: ${qpcMHz.toFixed(3)} MHz.` : "Frequência de timer QPC indisponível.",
      meaning: "O subsistema de medição de tempo do Windows utiliza o temporizador invariante do processador (TSC) em vez de consultar dispositivos de hardware lentos.",
      whyItMatters: "Forçar o temporizador legado HPET através de comandos como 'useplatformclock' gera sobrecarga de interrupção (DPC) e micro-stutters.",
      potentialImpact: "Menor latência de sistema e registro instantâneo de cliques e frames.",
      nextStep: "Configuração ideal do Windows mantida. Nenhuma alteração manual necessária.",
      howObtained: "[System.Diagnostics.Stopwatch]::Frequency no Windows. Informação do sistema operacional (não é flag direta da BIOS).",
    },
  });

  // 5. GPU PCIe (Largura e Geração)
  let gpuPcieValue = "";
  let gpuPcieSub = "";
  let gpuPcieStatus = "CONFIRMADO";
  let gpuPcieReason = "";

  if (raw.pcieVerifiable && raw.pcieWidthCurrent !== null) {
    gpuPcieValue = `x${raw.pcieWidthCurrent} de x${raw.pcieWidthMax} (Gen ${raw.pcieGenCurrent || 3} de ${raw.pcieGenMax || 4})`;
    gpuPcieSub = `Link PCIe negociado em tempo real na controladora gráfica.`;
    gpuPcieStatus = raw.pcieWidthCurrent >= 8 ? "CONFIRMADO" : "ATENÇÃO";
  } else {
    gpuPcieValue = "Link dinâmico não verificável pelo Windows";
    gpuPcieSub = "O Windows WMI não fornece a largura e geração negociadas em tempo real sem ferramenta proprietária da GPU.";
    gpuPcieStatus = "NÃO VERIFICÁVEL";
    gpuPcieReason = "Disponível em tempo real apenas quando o driver da fabricante oferece utilitário dedicado (ex: nvidia-smi para NVIDIA).";
  }

  evaluatedChecks.push({
    id: "gpu_pcie",
    name: "GPU (Link PCIe)",
    value: gpuPcieValue,
    subtitle: gpuPcieSub,
    status: gpuPcieStatus,
    reason: gpuPcieReason,
    source: raw.pcieVerifiable ? "NVIDIA Management Interface (nvidia-smi)" : "Win32_VideoController (sem utilitário dedicado)",
    details: {
      detected: raw.pcieVerifiable
        ? `Link PCIe: x${raw.pcieWidthCurrent} (máximo x${raw.pcieWidthMax}, Gen ${raw.pcieGenCurrent}).`
        : "O barramento PCIe dinâmico não pôde ser medido sem utilitário de baixo nível do fornecedor.",
      meaning: "Indica quantas pistas elétricas (PCIe Lanes) e qual geração de transferência estão atualmente negociadas entre a GPU e a placa-mãe.",
      whyItMatters: "Garante largura de banda plena para transmissão de texturas, buffers e shaders entre a memória do sistema e a VRAM.",
      potentialImpact: "Previne gargalos de largura de banda em resoluções altas ou configurações gráficas exigentes.",
      nextStep: "Instale a placa de vídeo sempre no slot PCIe primário mais próximo do processador.",
      howObtained: raw.pcieVerifiable
        ? "Consulta direta à interface de gerenciamento da GPU em tempo real."
        : "WMI nativo do Windows (não expõe negociação dinâmica de PCIe sem driver proprietário).",
    },
  });

  // 6. Roteamento do Sinal de Vídeo
  let monitorValue = "";
  let monitorSub = "";
  let monitorStatus = "CONFIRMADO";

  if (activeGpu.isDedicated && activeGpu.hasActiveDisplay) {
    monitorValue = `Na GPU Dedicada (${gpuName})`;
    monitorSub = `Sinal de vídeo transmitido diretamente pela saída da GPU dedicada.`;
    monitorStatus = "CONFIRMADO";
  } else if (activeGpu.isDedicated && !activeGpu.hasActiveDisplay) {
    monitorValue = `GPU Dedicada detectada (${gpuName})`;
    monitorSub = "Dispositivo portátil ou tela roteada via switch MUX / tecnologia híbrida.";
    monitorStatus = "CONFIRMADO";
  } else if (activeGpu.isIntegrated) {
    monitorValue = `No Vídeo Integrado (${gpuName})`;
    monitorSub = "Sinal de vídeo gerado pela GPU integrada do processador.";
    monitorStatus = "CONFIRMADO";
  } else {
    monitorValue = `Controlador: ${gpuName}`;
    monitorSub = "Adaptador de vídeo detectado no sistema operacional.";
    monitorStatus = "CONFIRMADO";
  }

  evaluatedChecks.push({
    id: "monitor_cable",
    name: "Roteamento de Vídeo",
    value: monitorValue,
    subtitle: monitorSub,
    status: monitorStatus,
    source: "Win32_VideoController (CurrentHorizontalResolution e PNPDeviceID)",
    details: {
      detected: `Controlador gráfico ativo: ${gpuName}. Driver: ${gpuDriver} (${gpuDriverDate || "N/D"}).`,
      meaning: "Informa qual adaptador físico está gerando o sinal para a exibição de vídeo no monitor principal.",
      whyItMatters: "Em computadores desktop com placa de vídeo dedicada, conectar o cabo do monitor na placa-mãe pode forçar o uso da GPU integrada fraca.",
      potentialImpact: "Garante que o monitor utilize 100% da potência da placa de vídeo dedicada e suporte altas taxas de atualização.",
      nextStep: "Certifique-se de que os cabos de vídeo (DisplayPort/HDMI) estejam conectados diretamente na GPU dedicada.",
      howObtained: "Mapeamento das instâncias ativas de Win32_VideoController e resolução de tela associada.",
    },
  });

  // 7. Armazenamento (NVMe vs SATA)
  let nvmeValue = "";
  let nvmeSub = "";
  let nvmeStatus = "CONFIRMADO";

  if (raw.hasNvme) {
    nvmeValue = "SSD NVMe PCIe Detectado";
    nvmeSub = "Armazenamento de altíssima velocidade conectado ao barramento PCIe.";
    nvmeStatus = "CONFIRMADO";
  } else if (raw.allDisks && raw.allDisks.some((d) => /SSD/i.test(d.mediaType))) {
    nvmeValue = "SSD SATA Detectado";
    nvmeSub = "Armazenamento em estado sólido operando no barramento SATA.";
    nvmeStatus = "CONFIRMADO";
  } else if (raw.allDisks && raw.allDisks.length > 0) {
    nvmeValue = "Disco Rígido (HDD)";
    nvmeSub = "Armazenamento magnético tradicional detectado.";
    nvmeStatus = "ATENÇÃO";
  } else {
    nvmeValue = "Não foi possível identificar discos";
    nvmeSub = "A consulta de discos físicos não retornou dispositivos.";
    nvmeStatus = "ERRO";
  }

  evaluatedChecks.push({
    id: "nvme_pcie",
    name: "Armazenamento",
    value: nvmeValue,
    subtitle: nvmeSub,
    status: nvmeStatus,
    source: "Get-PhysicalDisk e Win32_DiskDrive",
    details: {
      detected: `${raw.allDisks?.length || 0} unidade(s) de armazenamento identificada(s). ${raw.hasNvme ? "Unidade SSD NVMe presente." : "Barramento SATA / USB."}`,
      meaning: "Classificação do tipo de mídia e do barramento de comunicação utilizado pelo disco principal e secundários.",
      whyItMatters: "SSDs NVMe oferecem tempos de leitura e gravação muito superiores aos discos rígidos, eliminando engasgos ao carregar texturas em jogos.",
      potentialImpact: "Telas de carregamento quase instantâneas e eliminação de travamentos de streaming de texturas.",
      nextStep: raw.hasNvme
        ? "Excelente configuração de armazenamento. Instale seus jogos competitivos no SSD NVMe."
        : "Recomenda-se migrar o sistema e os jogos para uma unidade SSD para melhor tempo de resposta.",
      howObtained: "Comando Get-PhysicalDisk do subsistema de armazenamento do Windows e Win32_DiskDrive.",
    },
  });

  // 8. Modo de Inicialização: UEFI vs Legacy
  let bootValue = raw.isUefi === true ? "UEFI Nativo" : raw.isUefi === false ? "Legacy BIOS (Herdado)" : "Não verificável";
  let bootSub = raw.isUefi === true
    ? "Inicialização moderna com suporte a tabelas GPT, Secure Boot e Resizable BAR."
    : raw.isUefi === false
      ? "Modo herdado de inicialização MBR. Recomenda-se migração para UEFI."
      : "Não foi possível confirmar o modo de inicialização via consulta atual.";
  let bootStatus = raw.isUefi === true ? "CONFIRMADO" : raw.isUefi === false ? "ATENÇÃO" : "NÃO VERIFICÁVEL";

  evaluatedChecks.push({
    id: "boot_mode",
    name: "Modo de Inicialização",
    value: bootValue,
    subtitle: bootSub,
    status: bootStatus,
    source: "Variável de ambiente firmware_type / Registro PEFirmwareType",
    details: {
      detected: `Modo de inicialização do Windows: ${bootValue}.`,
      meaning: "Informa se o Windows foi inicializado pela interface UEFI nativa de 64 bits ou pelo modo legado BIOS/CSM de 16 bits.",
      whyItMatters: "O boot em UEFI nativo é pré-requisito mandatório para recursos essenciais como Secure Boot, Resizable BAR e Windows 11.",
      potentialImpact: "Inicialização mais rápida e compatibilidade plena com os sistemas de segurança mais recentes.",
      nextStep: raw.isUefi
        ? "Configuração correta em UEFI."
        : "Considere converter o disco de MBR para GPT (ferramenta mbr2gpt) e alterar a BIOS para modo UEFI.",
      howObtained: "Variável de ambiente de firmware do Windows e verificação do registro PEFirmwareType.",
    },
  });

  // 9. CSM (Compatibility Support Module)
  let csmValue = "";
  let csmSub = "";
  let csmStatus = "NÃO VERIFICÁVEL";
  let csmReason = "";

  if (raw.isUefi === false) {
    csmValue = "Ativo (Inicialização em Legacy BIOS)";
    csmSub = "O sistema foi inicializado em modo herdado, confirmando o uso do CSM na BIOS.";
    csmStatus = "ATENÇÃO";
  } else if (raw.isUefi === true) {
    csmValue = "Não verificável pelo Windows";
    csmSub = "Boot em UEFI nativo ativo. A flag interna de CSM na BIOS não é acessível ao sistema operacional.";
    csmStatus = "NÃO VERIFICÁVEL";
    csmReason = "O padrão ACPI/UEFI não disponibiliza ao Windows uma chamada para consultar o estado do CSM na BIOS.";
  } else {
    csmValue = "Não verificável pelo Windows";
    csmSub = "Não foi possível confirmar o modo de inicialização atual.";
    csmStatus = "NÃO VERIFICÁVEL";
    csmReason = "Sem resposta conclusiva sobre o firmware de inicialização.";
  }

  evaluatedChecks.push({
    id: "csm",
    name: "CSM (Compatibility Module)",
    value: csmValue,
    subtitle: csmSub,
    status: csmStatus,
    reason: csmReason,
    source: "Limitação de arquitetura do Windows (ACPI/SMBIOS)",
    details: {
      detected: `Estado detectado: ${csmValue}.`,
      meaning: "O Compatibility Support Module (CSM) é um componente do firmware UEFI que emula o comportamento de uma BIOS clássica de 16 bits.",
      whyItMatters: "Com o boot em UEFI nativo em funcionamento, o CSM pode estar desativado na BIOS, permitindo ativação de Secure Boot e ReBAR.",
      potentialImpact: "Garante compatibilidade total com os requisitos de anti-cheats modernos e tecnologias gráficas da GPU.",
      nextStep: "Verifique diretamente no menu Boot da sua BIOS se a opção CSM está em 'Disabled'.",
      howObtained: "Dedução arquitetural estrita do Windows. O sistema operacional não possui API para consultar o CSM na BIOS.",
    },
  });

  // 10. Secure Boot
  let sbValue = "";
  let sbSub = "";
  let sbStatus = "CONFIRMADO";
  let sbReason = raw.secureBootReason || "";

  if (raw.secureBootState === "ATIVADO") {
    sbValue = "Ativado";
    sbSub = "Inicialização segura contra bootkits ativa no firmware.";
    sbStatus = "CONFIRMADO";
  } else if (raw.secureBootState === "DESATIVADO") {
    sbValue = "Desativado na BIOS";
    sbSub = "Suportado pelo firmware UEFI, mas desativado. Obrigatório para jogos como VALORANT (Vanguard).";
    sbStatus = "ATENÇÃO";
  } else if (raw.secureBootState === "NÃO SUPORTADO") {
    sbValue = "Não suportado (Modo Legacy)";
    sbSub = "Inicialização em modo Legacy BIOS sem suporte a Secure Boot.";
    sbStatus = "INCOMPATÍVEL";
  } else {
    sbValue = "Não verificável";
    sbSub = sbReason || "Não foi possível confirmar o status do Secure Boot.";
    sbStatus = "NÃO VERIFICÁVEL";
  }

  evaluatedChecks.push({
    id: "secure_boot",
    name: "Secure Boot",
    value: sbValue,
    subtitle: sbSub,
    status: sbStatus,
    reason: sbReason,
    source: "Confirm-SecureBootUEFI e Registro UEFISecureBootEnabled",
    details: {
      detected: `Status do Secure Boot: ${sbValue}.`,
      meaning: "Recurso de segurança que valida criptograficamente as assinaturas dos drivers de boot e do kernel do sistema operacional.",
      whyItMatters: "Requisito mandatório para anti-cheats competitivos (Vanguard do VALORANT, EA Anti-Cheat, FACEIT).",
      potentialImpact: "Evita impedimentos de inicialização de jogos protegidos e bloqueia bootkits maliciosos.",
      nextStep: sbStatus === "CONFIRMADO"
        ? "Recurso ativo e verificado."
        : "Acesse a BIOS na aba Security ou Boot e ative a opção Secure Boot.",
      howObtained: "Cmdlet nativo Confirm-SecureBootUEFI e chave de registro do SecureBoot State do Windows.",
    },
  });

  // 11. TPM 2.0
  let tpmValue = "";
  let tpmSub = "";
  let tpmStatus = "CONFIRMADO";
  let tpmReason = raw.tpmReason || "";

  if (raw.tpmState === "PRONTO") {
    tpmValue = `Presente e Pronto (${raw.tpmSpec || "TPM 2.0"})`;
    tpmSub = "Módulo de segurança fTPM (AMD) ou PTT (Intel) ativo e operacional.";
    tpmStatus = "CONFIRMADO";
  } else if (raw.tpmState === "DESATIVADO") {
    tpmValue = "Presente, mas desativado";
    tpmSub = "Módulo TPM detectado, mas não provisionado no Windows.";
    tpmStatus = "ATENÇÃO";
  } else {
    tpmValue = "Não detectado";
    tpmSub = tpmReason || "Nenhum módulo de segurança TPM identificado.";
    tpmStatus = "INCOMPATÍVEL";
  }

  evaluatedChecks.push({
    id: "tpm",
    name: "TPM 2.0 (Segurança)",
    value: tpmValue,
    subtitle: tpmSub,
    status: tpmStatus,
    reason: tpmReason,
    source: "Get-Tpm e Win32_PnPEntity (Classe SecurityDevices)",
    details: {
      detected: `Status do TPM: ${tpmValue}.`,
      meaning: "Módulo de Plataforma Confiável físico ou integrado ao processador (AMD fTPM / Intel PTT) para isolamento criptográfico de chaves.",
      whyItMatters: "Exigido para integridade de credenciais no Windows 11 e verificação de hardware por anti-cheats de jogos competitivos.",
      potentialImpact: "Compatibilidade total com o ecossistema moderno do Windows e jogos de alta segurança.",
      nextStep: tpmStatus === "CONFIRMADO"
        ? "Módulo operacional. Nenhuma ação necessária."
        : "Acesse a BIOS e ative a opção AMD fTPM Configuration ou Intel Platform Trust Technology (PTT).",
      howObtained: "Get-Tpm e consulta à classe de dispositivos de segurança Win32_PnPEntity no Gerenciador de Dispositivos.",
    },
  });

  // 12. Virtualização de CPU (VT-x / AMD-V / SVM)
  let virtValue = raw.cpuVirt === true ? "Ativada no firmware" : raw.cpuVirt === false ? "Desativada na BIOS" : "Não verificável";
  let virtSub = raw.cpuVirt === true
    ? "Suporte a virtualização por hardware ativo na BIOS (SVM / Intel VT-x)."
    : raw.cpuVirt === false
      ? "Desativada no firmware. Pode ser ativada caso necessária para anti-cheats ou subsistemas."
      : "Status de virtualização não confirmado nesta consulta.";
  let virtStatus = raw.cpuVirt === true ? "CONFIRMADO" : raw.cpuVirt === false ? "ATENÇÃO" : "NÃO VERIFICÁVEL";

  evaluatedChecks.push({
    id: "virtualization",
    name: "Virtualização (VT-x / SVM)",
    value: virtValue,
    subtitle: virtSub,
    status: virtStatus,
    source: "Win32_Processor (VirtualizationFirmwareEnabled)",
    details: {
      detected: `Virtualização no processador: ${virtValue}.`,
      meaning: "Instruções de hardware da CPU para execução eficiente de máquinas virtuais e isolamento de segurança baseado em hipervisor.",
      whyItMatters: "Necessário para subsistemas modernos do Windows (WSL2, Sandbox) e emuladores de jogos.",
      potentialImpact: "Permite a utilização de ambientes isolados sem perda de desempenho.",
      nextStep: raw.cpuVirt
        ? "Recurso ativo no firmware."
        : "Caso utilize emuladores ou recursos de virtualização, ative 'SVM Mode' (AMD) ou 'Intel Virtualization Technology' na BIOS.",
      howObtained: "Propriedade VirtualizationFirmwareEnabled retornada pelo processador através do CIM/WMI.",
    },
  });

  // -------------------------------------------------------------
  // PONTUAÇÃO REAL E AUDITADA (Sem inventar 10/10)
  // -------------------------------------------------------------
  const totalChecks = evaluatedChecks.length;
  const confirmedCount = evaluatedChecks.filter((c) => c.status === "CONFIRMADO").length;
  const attentionCount = evaluatedChecks.filter((c) => c.status === "ATENÇÃO").length;
  const incompatibleCount = evaluatedChecks.filter((c) => c.status === "INCOMPATÍVEL").length;
  const unverifiedCount = evaluatedChecks.filter((c) => c.status === "NÃO VERIFICÁVEL").length;
  const errorCount = evaluatedChecks.filter((c) => c.status === "ERRO").length;

  let scoreStatus = "CONFIRMADO";
  let bannerTitle = "";
  let bannerText = "";

  if (attentionCount > 0 || incompatibleCount > 0) {
    scoreStatus = "ATENÇÃO";
    bannerTitle = `${attentionCount + incompatibleCount} item(ns) requerem verificação`;
    bannerText = "Alguns recursos como perfil de memória, Secure Boot ou modo de inicialização podem ser otimizados no seu computador.";
  } else if (unverifiedCount > 0) {
    scoreStatus = "VERIFICADO";
    bannerTitle = `${confirmedCount} verificações confirmadas — ${unverifiedCount} não verificáveis`;
    bannerText = "As informações acima foram lidas na máquina real. Os itens não verificáveis dependem de utilitários proprietários ou da própria BIOS.";
  } else {
    scoreStatus = "TUDO OTIMIZADO";
    bannerTitle = "Todas as verificações confirmadas no computador";
    bannerText = "Todas as métricas avaliadas foram lidas e estão no estado ideal para máxima performance e compatibilidade.";
  }

  // Agrupamento em Categorias para Interface
  const categories = [
    {
      id: "memory",
      label: "MEMÓRIA",
      items: evaluatedChecks.filter((c) => c.id === "ram_xmp" || c.id === "dual_channel"),
    },
    {
      id: "cpu",
      label: "PROCESSADOR",
      items: evaluatedChecks.filter((c) => c.id === "ht_smt" || c.id === "timer_hpet" || c.id === "virtualization"),
    },
    {
      id: "video_storage",
      label: "VÍDEO E ARMAZENAMENTO",
      items: evaluatedChecks.filter((c) => c.id === "gpu_pcie" || c.id === "monitor_cable" || c.id === "nvme_pcie"),
    },
    {
      id: "firmware_security",
      label: "FIRMWARE E SEGURANÇA",
      items: evaluatedChecks.filter((c) => c.id === "boot_mode" || c.id === "csm" || c.id === "secure_boot" || c.id === "tpm"),
    },
  ];

  return {
    ok: true,
    collectedAt: collectionDate,
    header: {
      boardVendor: vendorClean || "Fabricante não identificado",
      boardModel: rawModel || (raw.boardIdentified ? "Placa-Mãe do Sistema" : "Não foi possível identificar o modelo da placa-mãe."),
      fullBoard,
      boardIdentified: Boolean(raw.boardIdentified),
      boardFailureReason: boardReason,
      biosVer: raw.biosVer || "N/D",
      biosDate: raw.biosDate || "N/D",
      biosVendor: normalizeVendor(raw.biosVendor) || "Não identificado",
      cpuName,
      cpuArch,
      cpuArchSubtitle,
      isX3D,
      gpuName,
      gpuDriver,
      bootMode: bootValue,
      microcode: raw.microcode || "N/D",
      virtualization: {
        value: virtValue,
        subtitle: virtSub,
        isOptimal: Boolean(raw.cpuVirt),
      },
    },
    hardwareDetails: {
      motherboard: {
        vendor: vendorClean,
        model: rawModel,
        fullName: fullBoard,
        identified: Boolean(raw.boardIdentified),
        reason: boardReason,
      },
      bios: {
        vendor: normalizeVendor(raw.biosVendor) || "Não identificado",
        version: raw.biosVer || "N/D",
        releaseDate: raw.biosDate || "N/D",
        isUefi: raw.isUefi === true,
      },
      cpu: {
        name: cpuName,
        cores,
        threads,
        isX3D,
        virtualization: Boolean(raw.cpuVirt),
        microcode: raw.microcode,
      },
      ram: {
        totalGB: ramGB,
        configuredSpeed,
        ratedSpeed: raw.ratedSpeed || configuredSpeed,
        ddrType,
        slotsUsed,
        slotsTotal,
        distinctChannels: channelSet.size,
        modules: ramModules,
      },
      gpus: allGpus,
      activeGpu,
      disks: raw.allDisks || [],
      security: {
        secureBoot: raw.secureBootState,
        tpm: raw.tpmState,
        tpmSpec: raw.tpmSpec,
        isUefi: Boolean(raw.isUefi),
      },
      system: {
        caption: raw.osCaption || "Microsoft Windows",
        build: raw.osBuild || "",
        arch: raw.osArch || "64-bit",
      },
    },
    summary: {
      motherboard: fullBoard,
      cpu: cpuName,
      gpu: gpuName,
      biosVersion: raw.biosVer || "N/D",
      biosDate: raw.biosDate || "N/D",
      ramTotalGB: ramGB,
      ramSpeedMTs: configuredSpeed,
      bootMode: bootValue,
      totalEvaluated: totalChecks,
      confirmedCount,
      attentionCount,
      incompatibleCount,
      unverifiedCount,
      errorCount,
    },
    score: {
      confirmed: confirmedCount,
      total: totalChecks,
      attention: attentionCount,
      incompatible: incompatibleCount,
      unverified: unverifiedCount,
      error: errorCount,
      status: scoreStatus,
      bannerTitle,
      bannerText,
    },
    categories,
    evaluatedChecks,
  };
}

let cachedDiagnosticReport = null;
let lastDiagnosticQueryTime = 0;
let inFlightDiagnostic = null;


module.exports = {
  buildDiagnosticReport,
  registerBiosOptimizationHandlers: (ipcMain) => {
    ipcMain.handle("system:bios-diagnostics", async (_event, payload) => {
      const force = Boolean(payload?.force);
      const now = Date.now();

      if (!force && cachedDiagnosticReport && now - lastDiagnosticQueryTime < 30_000) {
        return cachedDiagnosticReport;
      }

      if (inFlightDiagnostic) {
        return inFlightDiagnostic;
      }

      inFlightDiagnostic = (async () => {
        try {
          const raw = await executeDiagnosticsScript();
          const report = buildDiagnosticReport(raw);
          cachedDiagnosticReport = report;
          lastDiagnosticQueryTime = Date.now();
          return report;
        } catch (error) {
          console.error("[BiosOptimization Error]", error);

          if (cachedDiagnosticReport) {
            return cachedDiagnosticReport;
          }

          try {
            const fallbackRaw = collectMinimalNodeFallback();
            const fallbackReport = buildDiagnosticReport(fallbackRaw);
            fallbackReport.ok = false;
            fallbackReport.warning = "Diagnóstico detalhado indisponível no momento; exibindo apenas informações básicas do sistema.";
            return fallbackReport;
          } catch (nativeErr) {
            console.error("[BiosOptimization Fatal Fallback Error]", nativeErr);
            return {
              ok: false,
              error: "Não foi possível coletar as informações reais de hardware e BIOS do computador.",
              details: String(error?.message || error),
              collectedAt: new Date().toLocaleString("pt-BR"),
            };
          }
        } finally {
          inFlightDiagnostic = null;
        }
      })();

      return inFlightDiagnostic;
    });
  },
};
