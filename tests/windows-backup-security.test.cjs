const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { createBackupManagerForTests } = require("../src/electron/handlers/backupManager.cjs");

const REGISTRY_ROOTS = {
  "systemprofile.reg": "HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile",
  "gamebar-dvr.reg": "HKEY_CURRENT_USER\\System\\GameConfigStore",
  "gamedvr-user.reg": "HKEY_CURRENT_USER\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\GameDVR",
  "desktop-effects.reg": "HKEY_CURRENT_USER\\Control Panel\\Desktop",
  "explorer-advanced.reg": "HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced",
  "priority-control.reg": "HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Control\\PriorityControl",
  "tcp-parameters.reg": "HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters",
};

function utf16Registry(root) {
  const text = `Windows Registry Editor Version 5.00\r\n\r\n[${root}]\r\n"CodexTest"=dword:00000001\r\n`;
  return Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, "utf16le")]);
}

function securityAdapter(root, commands) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const thumbprint = crypto.createHash("sha1")
    .update(publicKey.export({ type: "spki", format: "der" }))
    .digest("hex").toUpperCase();
  return {
    async execFileAsync(command, args) {
      commands.push({ command: path.basename(command).toLowerCase(), args: [...args] });
      const executable = path.basename(command).toLowerCase();
      if (executable === "reg.exe" && args[0] === "export") {
        const destination = args[2];
        const expectedRoot = REGISTRY_ROOTS[path.basename(destination)];
        if (!expectedRoot) throw new Error("Exportação simulada fora da lista permitida");
        fs.writeFileSync(destination, utf16Registry(expectedRoot));
        return { stdout: "" };
      }
      if (executable === "powercfg.exe" && args[0] === "/getactivescheme") {
        return { stdout: "Power Scheme GUID: 12345678-1234-1234-1234-123456789abc" };
      }
      const script = String(args.at(-1) || "");
      if (script.includes("Get-Service")) {
        return { stdout: JSON.stringify([{ name: "TestService", startType: "Manual" }]) };
      }
      if (script.includes("Get-NetIPConfiguration")) {
        return { stdout: JSON.stringify([{ interfaceIndex: 1, alias: "Test", dnsV4: [] }]) };
      }
      throw new Error(`Comando inesperado no teste isolado: ${executable}`);
    },
    async signManifestBytes(bytes) {
      return {
        ok: true,
        thumbprint,
        signature: crypto.sign("sha256", bytes, privateKey).toString("base64"),
      };
    },
    async verifyManifestBytes(bytes, signature) {
      return signature.certificateThumbprint === thumbprint &&
        crypto.verify("sha256", bytes, publicKey, Buffer.from(signature.signature, "base64"));
    },
    async prepareProtectedPath(segments, requireNewFrom) {
      let current = path.join(root, "protected-test-double");
      fs.mkdirSync(current, { recursive: true });
      for (let index = 0; index < segments.length; index++) {
        current = path.join(current, segments[index]);
        if (fs.existsSync(current)) {
          if (index >= requireNewFrom) throw new Error("Colisão no caminho protegido simulado");
        } else {
          fs.mkdirSync(current);
        }
      }
      return current;
    },
  };
}

test("backup assinado com operações isoladas rejeita adulteração, renomeação e legado", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "raul-windows-backup-security-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const commands = [];
  const manager = createBackupManagerForTests(securityAdapter(root, commands));

  const created = await manager.createFullBackup({ customDir: path.join(root, "published") });
  assert.equal(created.ok, true);
  assert.equal(path.basename(created.folder), created.manifest.backupId);
  assert.equal((await manager.verifyBackupIntegrity(created.folder)).valid, true);

  const originalManifest = fs.readFileSync(path.join(created.folder, "manifest.json"));
  const tamperedManifest = JSON.parse(originalManifest.toString("utf8"));
  tamperedManifest.machine = "attacker-controlled";
  fs.writeFileSync(path.join(created.folder, "manifest.json"), JSON.stringify(tamperedManifest));
  assert.equal((await manager.verifyBackupIntegrity(created.folder)).valid, false);
  assert.equal((await manager.restoreBackupItem(created.folder, "registry", { customDir: path.dirname(created.folder) })).ok, false);
  fs.writeFileSync(path.join(created.folder, "manifest.json"), originalManifest);
  assert.equal((await manager.verifyBackupIntegrity(created.folder)).valid, true);

  const renamedFolder = path.join(path.dirname(created.folder), "backup_renamed_by_attacker");
  fs.renameSync(created.folder, renamedFolder);
  assert.equal((await manager.verifyBackupIntegrity(renamedFolder)).valid, false);

  const legacyFolder = path.join(path.dirname(renamedFolder), "backup_unsigned_legacy");
  fs.mkdirSync(legacyFolder);
  fs.writeFileSync(path.join(legacyFolder, "manifest.json"), JSON.stringify({
    backupId: path.basename(legacyFolder),
    timestamp: new Date().toISOString(),
    status: "completed",
    items: [],
  }));
  const listed = await manager.listBackups(path.dirname(legacyFolder));
  const legacy = listed.find((backup) => backup.id === path.basename(legacyFolder));
  assert.ok(legacy);
  assert.equal(legacy.integrity.valid, false);

  assert.equal(commands.some(({ command, args }) =>
    (command === "reg.exe" && args[0] === "import") ||
    (command === "sc.exe" && args[0] === "config")
  ), false);
});

test("Windows: assinatura e DACL nativas com capturas e importações simuladas", {
  skip: process.env.RAUL_TEST_NATIVE_BACKUP !== "1",
}, async (t) => {
  assert.equal(process.platform, "win32");
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "raul-native-backup-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const commands = [];
  const fixture = securityAdapter(root, commands);
  const importPaths = [];
  const manager = createBackupManagerForTests({
    nativeSecurity: true,
    async execFileAsync(command, args) {
      if (path.basename(command).toLowerCase() === "reg.exe" && args[0] === "import") {
        // Only inspect the real protected staging file. Never invoke reg import.
        assert.ok(fs.statSync(args[1]).isFile());
        assert.ok(args[1].includes("Raul Otimizacao Secure"));
        importPaths.push(args[1]);
        return { stdout: "" };
      }
      return fixture.execFileAsync(command, args);
    },
  });
  const published = path.join(root, "published");
  const result = await manager.createFullBackup({ customDir: published });
  assert.equal(result.ok, true, result.error || result.integrity?.reason);
  assert.equal((await manager.verifyBackupIntegrity(result.folder)).valid, true);
  const signaturePath = path.join(result.folder, "manifest.sig");
  const signature = fs.readFileSync(signaturePath);
  fs.writeFileSync(signaturePath, "{}");
  assert.equal((await manager.restoreBackupItem(result.folder, "registry", { customDir: published })).ok, false);
  assert.equal(importPaths.length, 0);
  fs.writeFileSync(signaturePath, signature);
  const restored = await manager.restoreBackupItem(result.folder, "registry", { customDir: published });
  assert.equal(restored.ok, true, restored.error || restored.message);
  assert.equal(importPaths.length, Object.keys(REGISTRY_ROOTS).length);
  assert.ok(importPaths.every(file => !fs.existsSync(file)), "protected staging must be cleaned");
});

test("Windows: restauração da aba Registro rejeita manifesto modificado antes de importar", {
  skip: process.env.RAUL_TEST_NATIVE_BACKUP !== "1",
}, async (t) => {
  assert.equal(process.platform, "win32");
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  const manager = require("../src/electron/handlers/backupManager.cjs");
  const { registerRegistryHandlers } = require("../src/electron/handlers/registry.cjs");
  const handlers = new Map();
  registerRegistryHandlers({ handle: (name, fn) => handlers.set(name, fn) }, () => "unused");
  const dir = await manager.createRegistrySnapshotDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const backupFile = path.join(dir, "manifest.json");
  const manifest = { backupId: path.basename(dir), type: "registry-run", items: [], exports: [] };
  fs.writeFileSync(backupFile, JSON.stringify(manifest));
  assert.equal((await manager.signBackupManifest(dir)).ok, true);
  assert.equal((await manager.loadAuthenticatedManifest(dir)).valid, true);
  fs.appendFileSync(backupFile, " ");
  const result = await handlers.get("registry:restore")({}, { backupFile });
  assert.equal(result.ok, false);
  assert.match(result.error, /assinatura/i);
});

test("Windows: cada instalação recebe uma pasta protegida exclusiva", {
  skip: process.env.RAUL_TEST_NATIVE_BACKUP !== "1",
}, async (t) => {
  assert.equal(process.platform, "win32");
  const { createComponentDirectory } = require("../src/electron/handlers/backupManager.cjs");
  const folders = new Set();
  for (let i = 0; i < 2; i++) {
    const dir = await createComponentDirectory();
    assert.equal(path.basename(path.dirname(dir)), "components");
    assert.equal(path.basename(path.dirname(path.dirname(dir))), "Raul Otimizacao Secure");
    t.after(() => fs.rmdirSync(dir));
    assert.ok(fs.lstatSync(dir).isDirectory());
    folders.add(dir.toLowerCase());
  }
  assert.equal(folders.size, 2);
});
