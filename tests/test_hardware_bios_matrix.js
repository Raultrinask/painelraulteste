const path = require("path");
const assert = require("assert");
const { buildDiagnosticReport } = require(path.resolve(__dirname, "../src/electron/handlers/BiosOptimization.cjs"));

console.log("============================================================");
console.log("SUÍTE DE TESTES: DETECÇÃO UNIVERSAL DE HARDWARE E BIOS (15 CENÁRIOS)");
console.log("============================================================\n");

const scenarios = [
  {
    name: "Cenário 1: AMD Ryzen 7 5800X3D + NVIDIA RTX 3070 (ASUS ROG B550-F)",
    raw: {
      boardVendor: "ASUSTeK COMPUTER INC.",
      boardModel: "ROG STRIX B550-F GAMING",
      boardIdentified: true,
      biosVer: "3202",
      biosDate: "2023-05-10",
      biosVendor: "American Megatrends Inc.",
      cpuName: "AMD Ryzen 7 5800X3D 8-Core Processor",
      cpuCores: 8,
      cpuThreads: 16,
      cpuVirt: true,
      activeGpu: { name: "NVIDIA GeForce RTX 3070", vramGB: 8, driverVersion: "551.86", isDedicated: true, hasActiveDisplay: true },
      allGpus: [{ name: "NVIDIA GeForce RTX 3070", vramGB: 8, isDedicated: true, hasActiveDisplay: true }],
      totalRamGB: 32,
      configuredSpeed: 3600,
      ratedSpeed: 3600,
      ddrType: "DDR4",
      slotsUsed: 2,
      slotsTotal: 4,
      ramModules: [
        { capacityGB: 16, speed: 3600, configuredSpeed: 3600, bankLabel: "P0 CHANNEL A", deviceLocator: "DIMM 1" },
        { capacityGB: 16, speed: 3600, configuredSpeed: 3600, bankLabel: "P0 CHANNEL B", deviceLocator: "DIMM 1" }
      ],
      hasNvme: true,
      allDisks: [{ model: "Samsung SSD 980 PRO 1TB", mediaType: "SSD NVMe", busType: "NVMe PCIe" }],
      isUefi: true,
      secureBootState: "ATIVADO",
      tpmState: "PRONTO",
      tpmSpec: "TPM 2.0 Ativo e Operacional",
      pcieVerifiable: true,
      pcieWidthCurrent: 16,
      pcieWidthMax: 16,
      pcieGenCurrent: 4,
      pcieGenMax: 4,
      qpcMHz: 10.0
    },
    validate: (res) => {
      assert.strictEqual(res.header.fullBoard, "ASUS ROG STRIX B550-F GAMING");
      assert.strictEqual(res.header.isX3D, true);
      assert.strictEqual(res.header.cpuArch, "AMD 3D V-Cache");
      const ramCheck = res.evaluatedChecks.find(c => c.id === "ram_xmp");
      assert.strictEqual(ramCheck.status, "CONFIRMADO");
      const dcCheck = res.evaluatedChecks.find(c => c.id === "dual_channel");
      assert.strictEqual(dcCheck.status, "CONFIRMADO");
      const csmCheck = res.evaluatedChecks.find(c => c.id === "csm");
      assert.strictEqual(csmCheck.status, "NÃO VERIFICÁVEL");
      assert.strictEqual(res.score.unverified >= 1, true);
    }
  },
  {
    name: "Cenário 2: AMD Ryzen 5 5600 + AMD Radeon RX 6700 XT (MSI B450 TOMAHAWK)",
    raw: {
      boardVendor: "Micro-Star International Co., Ltd.",
      boardModel: "B450 TOMAHAWK MAX",
      boardIdentified: true,
      biosVer: "7C02v3H",
      cpuName: "AMD Ryzen 5 5600 6-Core Processor",
      cpuCores: 6,
      cpuThreads: 12,
      cpuVirt: true,
      activeGpu: { name: "AMD Radeon RX 6700 XT", vramGB: 12, driverVersion: "31.0.24033.1003", isDedicated: true, hasActiveDisplay: true },
      allGpus: [{ name: "AMD Radeon RX 6700 XT", vramGB: 12, isDedicated: true, hasActiveDisplay: true }],
      totalRamGB: 16,
      configuredSpeed: 3200,
      ddrType: "DDR4",
      slotsUsed: 2,
      slotsTotal: 4,
      ramModules: [
        { capacityGB: 8, configuredSpeed: 3200, bankLabel: "CHANNEL A", deviceLocator: "DIMM 2" },
        { capacityGB: 8, configuredSpeed: 3200, bankLabel: "CHANNEL B", deviceLocator: "DIMM 2" }
      ],
      hasNvme: true,
      allDisks: [{ model: "Kingston NV2 1TB", mediaType: "SSD NVMe", busType: "NVMe PCIe" }],
      isUefi: true,
      secureBootState: "ATIVADO",
      tpmState: "PRONTO",
      pcieVerifiable: false // Radeon sem nvidia-smi
    },
    validate: (res) => {
      assert.strictEqual(res.header.fullBoard, "MSI B450 TOMAHAWK MAX");
      const pcieCheck = res.evaluatedChecks.find(c => c.id === "gpu_pcie");
      assert.strictEqual(pcieCheck.status, "NÃO VERIFICÁVEL");
      assert.ok(pcieCheck.reason.includes("utilitário dedicado"));
    }
  },
  {
    name: "Cenário 3: Intel Core i7-13700K + NVIDIA RTX 4080 (Gigabyte Z790 AORUS)",
    raw: {
      boardVendor: "Gigabyte Technology Co., Ltd.",
      boardModel: "Z790 AORUS ELITE AX",
      boardIdentified: true,
      cpuName: "13th Gen Intel(R) Core(TM) i7-13700K",
      cpuCores: 16,
      cpuThreads: 24,
      cpuVirt: true,
      activeGpu: { name: "NVIDIA GeForce RTX 4080", vramGB: 16, driverVersion: "560.81", isDedicated: true, hasActiveDisplay: true },
      totalRamGB: 32,
      configuredSpeed: 6000,
      ddrType: "DDR5",
      slotsUsed: 2,
      slotsTotal: 4,
      ramModules: [
        { capacityGB: 16, configuredSpeed: 6000, bankLabel: "CHANNEL A" },
        { capacityGB: 16, configuredSpeed: 6000, bankLabel: "CHANNEL B" }
      ],
      hasNvme: true,
      isUefi: true,
      secureBootState: "ATIVADO",
      tpmState: "PRONTO",
      pcieVerifiable: true,
      pcieWidthCurrent: 16,
      pcieWidthMax: 16,
      pcieGenCurrent: 4,
      pcieGenMax: 4
    },
    validate: (res) => {
      assert.strictEqual(res.header.fullBoard, "Gigabyte Z790 AORUS ELITE AX");
      assert.strictEqual(res.header.cpuArch, "Intel Core");
      const ramCheck = res.evaluatedChecks.find(c => c.id === "ram_xmp");
      assert.strictEqual(ramCheck.value, "6000 MT/s (DDR5)");
      assert.strictEqual(ramCheck.status, "CONFIRMADO");
    }
  },
  {
    name: "Cenário 4: Intel Core i5-12400 com Vídeo Integrado (ASRock B660M Pro RS)",
    raw: {
      boardVendor: "ASRock",
      boardModel: "B660M Pro RS",
      boardIdentified: true,
      cpuName: "12th Gen Intel(R) Core(TM) i5-12400",
      cpuCores: 6,
      cpuThreads: 12,
      cpuVirt: true,
      activeGpu: { name: "Intel(R) UHD Graphics 730", vramGB: 0, driverVersion: "31.0.101.4575", isIntegrated: true, hasActiveDisplay: true },
      allGpus: [{ name: "Intel(R) UHD Graphics 730", isIntegrated: true, hasActiveDisplay: true }],
      totalRamGB: 16,
      configuredSpeed: 3200,
      ddrType: "DDR4",
      slotsUsed: 2,
      slotsTotal: 4,
      ramModules: [{ capacityGB: 8, bankLabel: "A" }, { capacityGB: 8, bankLabel: "B" }],
      hasNvme: true,
      isUefi: true,
      secureBootState: "ATIVADO",
      tpmState: "PRONTO"
    },
    validate: (res) => {
      assert.strictEqual(res.header.fullBoard, "ASRock B660M Pro RS");
      const monitorCheck = res.evaluatedChecks.find(c => c.id === "monitor_cable");
      assert.ok(monitorCheck.value.includes("Vídeo Integrado"));
      assert.strictEqual(monitorCheck.status, "CONFIRMADO");
    }
  },
  {
    name: "Cenário 5: Notebook Dell G15 Híbrido (Intel i7 + RTX 3060 Laptop)",
    raw: {
      boardVendor: "Dell Inc.",
      boardModel: "Dell G15 5520",
      boardIdentified: true,
      cpuName: "12th Gen Intel(R) Core(TM) i7-12700H",
      cpuCores: 14,
      cpuThreads: 20,
      activeGpu: { name: "NVIDIA GeForce RTX 3060 Laptop GPU", vramGB: 6, isDedicated: true, hasActiveDisplay: false },
      allGpus: [
        { name: "Intel(R) Iris(R) Xe Graphics", isIntegrated: true, hasActiveDisplay: true },
        { name: "NVIDIA GeForce RTX 3060 Laptop GPU", isDedicated: true, hasActiveDisplay: false }
      ],
      totalRamGB: 16,
      configuredSpeed: 4800,
      ddrType: "DDR5",
      slotsUsed: 2,
      slotsTotal: 2,
      ramModules: [{ capacityGB: 8, bankLabel: "A" }, { capacityGB: 8, bankLabel: "B" }],
      hasNvme: true,
      isUefi: true,
      secureBootState: "ATIVADO",
      tpmState: "PRONTO"
    },
    validate: (res) => {
      assert.strictEqual(res.header.fullBoard, "Dell G15 5520");
      assert.strictEqual(res.summary.gpu, "NVIDIA GeForce RTX 3060 Laptop GPU");
      const monitorCheck = res.evaluatedChecks.find(c => c.id === "monitor_cable");
      assert.ok(monitorCheck.subtitle.includes("híbrida"));
    }
  },
  {
    name: "Cenário 6: Placa-mãe ASUS com fabricante ASUSTeK",
    raw: {
      boardVendor: "ASUSTeK COMPUTER INC.",
      boardModel: "TUF GAMING B650-PLUS",
      boardIdentified: true,
      cpuName: "AMD Ryzen 7 7700X 8-Core Processor",
      totalRamGB: 32,
      isUefi: true
    },
    validate: (res) => {
      assert.strictEqual(res.header.fullBoard, "ASUS TUF GAMING B650-PLUS");
    }
  },
  {
    name: "Cenário 7: Placa-mãe Gigabyte",
    raw: {
      boardVendor: "Gigabyte Technology Co., Ltd.",
      boardModel: "B550M AORUS ELITE",
      boardIdentified: true,
      cpuName: "AMD Ryzen 5 5600X",
      totalRamGB: 16,
      isUefi: true
    },
    validate: (res) => {
      assert.strictEqual(res.header.fullBoard, "Gigabyte B550M AORUS ELITE");
    }
  },
  {
    name: "Cenário 8: Placa-mãe MSI",
    raw: {
      boardVendor: "Micro-Star International Co., Ltd.",
      boardModel: "MAG B650 TOMAHAWK WIFI",
      boardIdentified: true,
      cpuName: "AMD Ryzen 7 7800X3D",
      totalRamGB: 32,
      isUefi: true
    },
    validate: (res) => {
      assert.strictEqual(res.header.fullBoard, "MSI MAG B650 TOMAHAWK WIFI");
    }
  },
  {
    name: "Cenário 9: Placa-mãe ASRock",
    raw: {
      boardVendor: "ASRock",
      boardModel: "B550 Phantom Gaming 4",
      boardIdentified: true,
      cpuName: "AMD Ryzen 5 3600",
      totalRamGB: 16,
      isUefi: true
    },
    validate: (res) => {
      assert.strictEqual(res.header.fullBoard, "ASRock B550 Phantom Gaming 4");
    }
  },
  {
    name: "Cenário 10: SMBIOS Incompleto (To be filled by O.E.M.)",
    raw: {
      boardVendor: "",
      boardModel: "",
      boardIdentified: false,
      boardFailureReason: "Propriedade SMBIOS DMI não preenchida pelo fabricante do firmware (To be filled by O.E.M.)",
      cpuName: "Intel(R) Core(TM) i5-10400F",
      totalRamGB: 16,
      isUefi: true
    },
    validate: (res) => {
      assert.strictEqual(res.header.boardIdentified, false);
      assert.strictEqual(res.header.fullBoard, "Não foi possível identificar o modelo da placa-mãe.");
      assert.ok(res.header.boardFailureReason.includes("SMBIOS DMI"));
    }
  },
  {
    name: "Cenário 11: Usuário sem privilégios administrativos (Confirm-SecureBoot negado mas registro OK)",
    raw: {
      boardVendor: "HP",
      boardModel: "OMEN 25L Desktop",
      boardIdentified: true,
      cpuName: "Intel(R) Core(TM) i7-11700F",
      totalRamGB: 16,
      isUefi: true,
      secureBootState: "ATIVADO", // Detectado pelo registro mesmo sem elevação
      tpmState: "PRONTO",        // Detectado por Win32_PnPEntity mesmo sem Get-Tpm
      tpmSpec: "Trusted Platform Module 2.0"
    },
    validate: (res) => {
      const sbCheck = res.evaluatedChecks.find(c => c.id === "secure_boot");
      assert.strictEqual(sbCheck.status, "CONFIRMADO");
      const tpmCheck = res.evaluatedChecks.find(c => c.id === "tpm");
      assert.strictEqual(tpmCheck.status, "CONFIRMADO");
    }
  },
  {
    name: "Cenário 12: TPM Desativado ou Ausente",
    raw: {
      boardVendor: "Gigabyte",
      boardModel: "GA-78LMT-USB3",
      boardIdentified: true,
      cpuName: "AMD FX-8320",
      totalRamGB: 8,
      isUefi: false,
      tpmState: "NÃO DETECTADO",
      tpmReason: "Nenhum módulo fTPM ou PTT detectado nos dispositivos de segurança."
    },
    validate: (res) => {
      const tpmCheck = res.evaluatedChecks.find(c => c.id === "tpm");
      assert.strictEqual(tpmCheck.status, "INCOMPATÍVEL");
      assert.strictEqual(tpmCheck.value, "Não detectado");
    }
  },
  {
    name: "Cenário 13: Windows em modo Legacy BIOS (sem UEFI)",
    raw: {
      boardVendor: "ASUS",
      boardModel: "P8Z77-V",
      boardIdentified: true,
      cpuName: "Intel(R) Core(TM) i7-3770K",
      totalRamGB: 16,
      isUefi: false,
      secureBootState: "NÃO SUPORTADO",
      secureBootReason: "Sistema inicializado em modo Legacy BIOS, que não oferece suporte a Secure Boot."
    },
    validate: (res) => {
      const bootCheck = res.evaluatedChecks.find(c => c.id === "boot_mode");
      assert.strictEqual(bootCheck.status, "ATENÇÃO");
      assert.strictEqual(bootCheck.value, "Legacy BIOS (Herdado)");
      const csmCheck = res.evaluatedChecks.find(c => c.id === "csm");
      assert.strictEqual(csmCheck.status, "ATENÇÃO");
      assert.ok(csmCheck.value.includes("Legacy BIOS"));
      const sbCheck = res.evaluatedChecks.find(c => c.id === "secure_boot");
      assert.strictEqual(sbCheck.status, "INCOMPATÍVEL");
    }
  },
  {
    name: "Cenário 14: PC com múltiplos discos (NVMe + SATA SSD + HDD)",
    raw: {
      boardVendor: "MSI",
      boardModel: "PRO Z690-A",
      boardIdentified: true,
      cpuName: "Intel(R) Core(TM) i5-12600K",
      totalRamGB: 32,
      isUefi: true,
      hasNvme: true,
      allDisks: [
        { model: "WD_BLACK SN770 1TB", mediaType: "SSD NVMe", busType: "NVMe PCIe" },
        { model: "Crucial MX500 1TB", mediaType: "SSD SATA", busType: "SATA" },
        { model: "Seagate Barracuda 2TB", mediaType: "Disco Rígido (HDD)", busType: "SATA" }
      ]
    },
    validate: (res) => {
      const diskCheck = res.evaluatedChecks.find(c => c.id === "nvme_pcie");
      assert.strictEqual(diskCheck.status, "CONFIRMADO");
      assert.strictEqual(diskCheck.value, "SSD NVMe PCIe Detectado");
    }
  },
  {
    name: "Cenário 15: RAM com velocidade base JEDEC (sem XMP ativado) e 1 pente",
    raw: {
      boardVendor: "ASUS",
      boardModel: "PRIME B450M-A II",
      boardIdentified: true,
      cpuName: "AMD Ryzen 5 4500",
      totalRamGB: 8,
      configuredSpeed: 2133,
      ddrType: "DDR4",
      slotsUsed: 1,
      slotsTotal: 4,
      ramModules: [{ capacityGB: 8, configuredSpeed: 2133, bankLabel: "CHANNEL A", deviceLocator: "DIMM 1" }],
      isUefi: true
    },
    validate: (res) => {
      const ramCheck = res.evaluatedChecks.find(c => c.id === "ram_xmp");
      assert.strictEqual(ramCheck.status, "ATENÇÃO");
      assert.ok(ramCheck.subtitle.includes("JEDEC"));
      const dcCheck = res.evaluatedChecks.find(c => c.id === "dual_channel");
      assert.strictEqual(dcCheck.status, "ATENÇÃO");
      assert.strictEqual(dcCheck.value, "Single Channel (1 pente instalado)");
    }
  },
  {
    name: "Cenário 16: Fallback isUefi=null não reporta falsamente Legacy BIOS / CSM ativo",
    raw: {
      boardVendor: "Generic",
      boardModel: "System",
      boardIdentified: false,
      cpuName: "CPU Test",
      totalRamGB: 16,
      isUefi: null,
    },
    validate: (res) => {
      const bootCheck = res.evaluatedChecks.find(c => c.id === "boot_mode");
      const csmCheck = res.evaluatedChecks.find(c => c.id === "csm");
      assert.strictEqual(bootCheck.status, "NÃO VERIFICÁVEL");
      assert.strictEqual(csmCheck.status, "NÃO VERIFICÁVEL");
    }
  }
];

let passedCount = 0;
for (const sc of scenarios) {
  try {
    const report = buildDiagnosticReport(sc.raw);
    sc.validate(report);
    console.log(`[PASS] ${sc.name}`);
    passedCount++;
  } catch (err) {
    console.error(`[FAIL] ${sc.name}:`, err.message);
    process.exit(1);
  }
}

console.log(`\n============================================================`);
console.log(`SUCESSO: ${passedCount} de ${scenarios.length} cenários validados com 100% de precisão!`);
console.log(`============================================================`);
