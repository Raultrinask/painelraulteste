const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const WMI_COMMAND = /Get-CimInstance|Get-WmiObject|Get-Net\w+|Get-Dns\w+|Get-Tpm|Get-BitLockerVolume/;
const timedOut = () => Object.assign(new Error("Command failed: powershell.exe segredo"), { killed: true, cmd: "powershell.exe segredo" });

test("WMI travado não derruba o diagnóstico inteiro", async () => {
  const cp = require("node:child_process");
  const runner = require("../src/electron/handlers/_runner.cjs");
  const { execFile } = cp;
  const { checkIsAdmin } = runner;
  const file = require.resolve("../src/electron/handlers/systemSecurity.cjs");
  try {
    delete require.cache[file];
    runner.checkIsAdmin = async () => true;
    cp.execFile = (_exe, args, _options, done) => {
      if (WMI_COMMAND.test(args.at(-1))) return done(timedOut());
      done(null, { stdout: JSON.stringify({
        os: { caption: "Microsoft Windows 10 Pro", build: "19045" },
        gpu: { name: "Placa Teste", driver: "1.2.3" },
        disks: [{ letter: "C:", freeGB: 50, totalGB: 100 }],
      }) });
    };
    const security = require(file);
    const report = await security.getFullDiagnostic(true);
    assert.equal(report.partial, undefined);
    assert.equal(report.os.caption, "Microsoft Windows 10 Pro");
    assert.equal(report.gpu.name, "Placa Teste");
    assert.equal(report.cpu.cores, null, "não inventa núcleos físicos");
    assert.match(report.warning, /BitLocker/);
    const audit = await security.getSecurityAudit();
    assert.equal(audit.canProceed, true);
    assert.equal(audit.checks.find((c) => c.id === "bitlocker").status, "warn");
    assert.equal(audit.checks.find((c) => c.id === "storage").status, "pass");
  } finally {
    delete require.cache[file];
    cp.execFile = execFile;
    runner.checkIsAdmin = checkIsAdmin;
  }
});

function backupManager(t, { failServices = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "raul-7111-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const { createBackupManagerForTests } = require("../src/electron/handlers/backupManager.cjs");
  const hash = (bytes) => crypto.createHash("sha256").update(bytes).digest("base64");
  const manager = createBackupManagerForTests({
    async execFileAsync(command, args) {
      const exe = path.basename(command).toLowerCase();
      if (exe === "reg.exe") { fs.writeFileSync(args[2], "x"); return { stdout: "" }; }
      if (exe === "powercfg.exe") return { stdout: "12345678-1234-1234-1234-123456789abc" };
      const script = args.at(-1).replace(/#.*$/gm, "");
      if (WMI_COMMAND.test(script)) throw timedOut();
      if (script.includes("Get-Service")) {
        if (failServices) throw timedOut();
        return { stdout: '[{"name":"SysMain","startType":"Auto"}]' };
      }
      return { stdout: '[{"interfaceIndex":1,"dnsV4":[]}]' };
    },
    signManifestBytes: async (bytes) => ({ ok: true, thumbprint: "A".repeat(40), signature: hash(bytes) }),
    verifyManifestBytes: async (bytes, signature) => signature.signature === hash(bytes),
    async prepareProtectedPath(segments) {
      const dir = path.join(root, "stage", ...segments);
      fs.mkdirSync(dir, { recursive: true });
      return dir;
    },
  });
  return manager.createFullBackup({ customDir: path.join(root, "backups") });
}

test("WMI travado não impede o backup", async (t) => {
  const result = await backupManager(t);
  assert.equal(result.ok, true, result.error);
});

test("falha do backup diz qual parte não foi lida, sem vazar o comando", async (t) => {
  const result = await backupManager(t, { failServices: true });
  assert.equal(result.ok, false);
  assert.match(result.error, /serviços \(o Windows demorou demais/);
  assert.doesNotMatch(result.error, /segredo|rede/);
});
