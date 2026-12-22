const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");

const { TASKS, normalizeSelectionIds } = require("../src/electron/handlers/cleanup.cjs");
const {
  validateRegistryExport,
  deleteBackup,
  assertInsideBackupRoot,
  createBackupManagerForTests,
} = require("../src/electron/handlers/backupManager.cjs");

function testSecurity(root, execFileAsync = async () => ({ stdout: "" })) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const certificateThumbprint = crypto.createHash("sha1")
    .update(publicKey.export({ type: "spki", format: "der" }))
    .digest("hex").toUpperCase();
  const adapter = {
    execFileAsync,
    async signManifestBytes(bytes) {
      return {
        ok: true,
        thumbprint: certificateThumbprint,
        signature: crypto.sign("sha256", bytes, privateKey).toString("base64"),
      };
    },
    async verifyManifestBytes(bytes, signature) {
      if (signature.certificateThumbprint !== certificateThumbprint) return false;
      return crypto.verify("sha256", bytes, publicKey, Buffer.from(signature.signature, "base64"));
    },
    async prepareProtectedPath(segments, requireNewFrom) {
      let current = path.join(root, ".protected-test-staging");
      fs.mkdirSync(current, { recursive: true });
      for (let index = 0; index < segments.length; index++) {
        current = path.join(current, segments[index]);
        if (fs.existsSync(current)) {
          if (index >= requireNewFrom) throw new Error("Colisão no staging de teste");
        } else {
          fs.mkdirSync(current);
        }
      }
      return current;
    },
  };
  const signFolder = async (folder) => {
    const bytes = fs.readFileSync(path.join(folder, "manifest.json"));
    const signed = await adapter.signManifestBytes(bytes);
    fs.writeFileSync(path.join(folder, "manifest.sig"), JSON.stringify({
      version: 1,
      algorithm: "RSASSA-PKCS1-v1_5-SHA256",
      certificateThumbprint: signed.thumbprint,
      signature: signed.signature,
    }));
  };
  return { manager: createBackupManagerForTests(adapter), signFolder };
}

function registryExportBytes(text) {
  return Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, "utf16le")]);
}

test("backup de registro aceita a raiz exportada e rejeita chaves privilegiadas fora do escopo", () => {
  const valid = registryExportBytes([
    "Windows Registry Editor Version 5.00",
    "",
    "[HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile\\Tasks\\Games]",
    '"GPU Priority"=dword:00000008',
  ].join("\r\n"));
  assert.deepEqual(validateRegistryExport("systemprofile.reg", valid), { ok: true });

  const planted = registryExportBytes([
    "Windows Registry Editor Version 5.00",
    "",
    "[HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run]",
    '"Persistence"="C:\\\\malware.exe"',
  ].join("\r\n"));
  assert.equal(validateRegistryExport("systemprofile.reg", planted).ok, false);

  const deletion = registryExportBytes([
    "Windows Registry Editor Version 5.00",
    "",
    "[-HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile]",
  ].join("\r\n"));
  assert.equal(validateRegistryExport("systemprofile.reg", deletion).ok, false);
});

test("backupManager exige assinatura LocalMachine protegida antes da restauração no Windows", () => {
  const source = fs.readFileSync(path.join(__dirname, "../src/electron/handlers/backupManager.cjs"), "utf8");
  assert.match(source, /Cert:\\\\LocalMachine\\\\My/);
  assert.ok(source.includes("KeyExportPolicy = 'NonExportable'"));
  assert.ok(source.includes("O:BAG:BAD:P(A;;FA;;;SY)(A;;FA;;;BA)"));
  assert.ok(source.includes("O:BAG:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)"));
  assert.ok(source.includes('readBoundedFile(path.join(backupFolder, BACKUP_SIGNATURE_FILE)'));
  assert.ok(source.includes("Manifesto sem assinatura confiável"));
  assert.ok(source.includes("[Environment]::GetFolderPath([Environment+SpecialFolder]::CommonApplicationData)"));
  assert.ok(source.includes("[IO.Directory]::CreateDirectory($candidate, $expected)"));
  assert.doesNotMatch(source, /process\.env\.(?:ProgramData|ALLUSERSPROFILE)/);
  const authentication = source.indexOf("loadAuthenticatedManifest(safeFolder, context)");
  const registryImport = source.indexOf('context.execFileAsync("reg.exe", ["import"');
  assert.notEqual(authentication, -1);
  assert.notEqual(registryImport, -1);
  assert.ok(authentication < registryImport);
});

test("cleanup.cjs remove tarefas arriscadas e isola caches de shader GPU em troubleshooting", () => {
  for (const removedId of ["winrm_old", "prefetch", "spotify_cache", "locallow"]) {
    assert.equal(Object.hasOwn(TASKS, removedId), false, `${removedId} não deve existir em TASKS`);
  }

  for (const gpuId of ["gpu_cache", "nvidia_cache", "amd_cache"]) {
    assert.ok(TASKS[gpuId], `${gpuId} deve existir`);
    assert.equal(TASKS[gpuId].category, "troubleshooting");
    assert.equal(TASKS[gpuId].troubleshooting, true);
  }

  assert.deepEqual(normalizeSelectionIds(["gpu_cache", "nvidia_cache", "unknown_x", null]), ["gpu_cache"]);
});

test("backupManager cria, verifica integridade SHA-256, detecta corrupção e bloqueia traversal em os.tmpdir()", async (t) => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "raul-backup-test-"));
  const backupId = "backup_2026-12-06_test";
  const backupDir = path.join(tmpRoot, backupId);
  fs.mkdirSync(backupDir, { recursive: true });
  const { manager, signFolder } = testSecurity(tmpRoot);

  t.after(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  const sampleFile = path.join(backupDir, "services.json");
  const content = JSON.stringify({ ok: true, items: ["DiagTrack"] });
  fs.writeFileSync(sampleFile, content, "utf8");
  const sha256 = crypto.createHash("sha256").update(Buffer.from(content, "utf8")).digest("hex");

  fs.writeFileSync(
    path.join(backupDir, "manifest.json"),
    JSON.stringify({
      backupId,
      timestamp: new Date().toISOString(),
      panelVersion: "7.4.0",
      status: "completed",
      items: [{ category: "services", file: "services.json", sha256 }],
    }),
    "utf8"
  );
  await signFolder(backupDir);

  const listRes = await manager.listBackups(tmpRoot);
  assert.equal(listRes.length, 1);
  assert.equal(listRes[0].id, backupId);
  assert.equal(listRes[0].integrity.valid, true);

  // Corrompe arquivo e verifica detecção de integridade
  fs.writeFileSync(sampleFile, content + " ", "utf8");
  const badIntegrity = await manager.verifyBackupIntegrity(backupDir);
  assert.equal(badIntegrity.valid, false);
  assert.equal(badIntegrity.corruptedCount, 1);

  // Traversal é bloqueado
  assert.throws(() => assertInsideBackupRoot("../escape", tmpRoot, false));
  const traversalDel = await deleteBackup(path.join(tmpRoot, "..", "other"), { customDir: tmpRoot });
  assert.equal(traversalDel.ok, false);

  // Exclusão legítima limpa a pasta isolada
  const delRes = await deleteBackup(backupDir, { customDir: tmpRoot });
  assert.equal(delRes.ok, true);
  assert.equal(fs.existsSync(backupDir), false);
});

function backupFixture(t, succeed = false) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "raul-restore-"));
  const folder = path.join(root, "backup_test");
  fs.mkdirSync(path.join(folder, "registry"), { recursive: true });
  const commands = [];
  const execFileAsync = async (cmd) => {
    commands.push(cmd);
    if (succeed) return { stdout: "" };
    throw new Error("Comando simulado");
  };
  const { manager, signFolder } = testSecurity(root, execFileAsync);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const save = (file, data) => {
    const bytes = JSON.stringify(data);
    fs.writeFileSync(path.join(folder, file), bytes);
    return crypto.createHash("sha256").update(bytes).digest("hex");
  };
  const saveRaw = (file, bytes) => {
    fs.writeFileSync(path.join(folder, file), bytes);
    return crypto.createHash("sha256").update(bytes).digest("hex");
  };
  return { root, folder, commands, manager, save, saveRaw, signFolder };
}

test("falha de todas as capturas não gera confirmação de backup completo", async (t) => {
  const { root, manager, commands } = backupFixture(t);
  const result = await manager.createFullBackup({ customDir: root });
  assert.ok(commands.length > 0);
  assert.equal(result.ok, false);
  assert.ok(result.error);
  assert.equal(result.manifest.status, "incomplete");
});

for (const problem of ["ausente", "corrompida", "vazia", "válida com erro de execução", "válida"]) {
  test("restauração completa com rede " + problem, async (t) => {
    const { root, folder, manager, commands, save, saveRaw, signFolder } = backupFixture(t, problem === "válida");
    const guid = "12345678-1234-1234-1234-123456789abc";
    const registry = registryExportBytes([
      "Windows Registry Editor Version 5.00",
      "",
      "[HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile]",
      '"SystemResponsiveness"=dword:00000014',
    ].join("\r\n"));
    const items = [
      { category: "registry", files: [{ name: "systemprofile.reg", sha256: saveRaw("registry/systemprofile.reg", registry) }] },
      { category: "services", file: "services-snapshot.json", sha256: save("services-snapshot.json", [{ name: "Test", startType: "Manual" }]) },
      { category: "power", file: "power-scheme.json", guid, sha256: save("power-scheme.json", { activeGuid: guid }) },
    ];
    const file = "network-snapshot.json";
    const sha256 = save(file, problem === "vazia" ? [] : [{ interfaceIndex: 1, dnsV4: [] }]);
    if (problem !== "ausente") items.push({ category: "network", file, sha256 });
    if (problem === "corrompida") save(file, []);
    save("manifest.json", { backupId: path.basename(folder), status: "completed", items });
    await signFolder(folder);
    const result = await manager.restoreFullBackup(folder, { customDir: root });
    assert.equal(result.ok, problem === "válida");
    if (problem.startsWith("válida")) {
      assert.equal(commands.length, 4);
      assert.equal(result.results.length, 4);
    } else {
      assert.deepEqual(commands, []);
      assert.match(result.error, /restauração/i);
    }
  });
}
