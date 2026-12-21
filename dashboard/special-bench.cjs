// Mesmos dados de optimization::tests::special::samples, em diretório temporário.
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const assert = require("node:assert/strict");
const { inspectBackup } = require("../src/electron/handlers/tweakSnapshots.cjs");
const guid = "12345678-1234-1234-1234-123456789abc";
const samples = {
  disable_nagle: {
    registry: ["TcpAckFrequency", "TCPNoDelay", "TcpDelAckTicks"].map((name,i) => ({
      path: `HKLM:\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters\\Interfaces\\{${guid}}`,
      name, kind: "DWord", exists: i !== 0, value: i || null,
    })),
  },
  disable_nic_eee: { adapters: [{guid, name: guid, value: [1]}] },
  disable_nic_interrupt_moderation: { adapters: [{guid, name: guid, value: [0]}] },
  disable_telemetry_tasks: { tasks: [
    {path: "\\Microsoft\\Windows\\Power Efficiency Diagnostics\\", name:"AnalyzeSystem", state:"Disabled"},
    {path: "\\Microsoft\\Windows\\Maps\\", name:"MapsUpdateTask", state:"Ready"},
  ] },
  disable_usb_selective_suspend: {plan: guid, ac:1, dc:0},
};
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "raul-"));
try {
  for (const [tweak, data] of Object.entries(samples)) {
    fs.writeFileSync(path.join(dir, tweak + ".snapshot.json"),
      JSON.stringify({tweak, registry:[], tasks:[], adapters:[], ...data}));
  }
  const ids = Object.keys(samples);
  const times = [];
  for (let batch = 0; batch < 25; batch++) {
    const start = performance.now();
    for (let i = 0; i < 500; i++) {
      for (const id of ids) assert.equal(inspectBackup(dir,id).backup, "valid");
    }
    if (batch >= 4) times.push((performance.now() - start)*2);
  }
  times.sort((a,b) => a-b);
  console.log(process.versions.electron, "5 backups us", times[10]);
} finally {
  fs.rmSync(dir,{recursive:true,force:true});
}
