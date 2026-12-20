const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");

const { TASKS, normalizeSelectionIds } = require("../src/electron/handlers/cleanup.cjs");
const {
  verifyBackupIntegrity,
  listBackups,
  deleteBackup,
  assertInsideBackupRoot,
} = require("../src/electron/handlers/backupManager.cjs");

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
      timestamp: new Date().toISOString(),
      panelVersion: "7.4.0",
      items: [{ category: "services", file: "services.json", sha256 }],
    }),
    "utf8"
  );

  const listRes = await listBackups(tmpRoot);
  assert.equal(listRes.length, 1);
  assert.equal(listRes[0].id, backupId);
  assert.equal(listRes[0].integrity.valid, true);

  // Corrompe arquivo e verifica detecção de integridade
  fs.writeFileSync(sampleFile, content + " ", "utf8");
  const badIntegrity = await verifyBackupIntegrity(backupDir);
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
  const child = require("node:child_process");
  const moduleId = require.resolve("../src/electron/handlers/backupManager.cjs");
  const previous = require.cache[moduleId];
  delete require.cache[moduleId];
  const original = child.execFile;
  child.execFile = (cmd, args, options, done) => {
    commands.push(cmd);
    if (succeed) done(null, { stdout: "" });
    else done(new Error("Comando simulado"));
  };
  let manager;
  try {
    manager = require(moduleId);
  } finally {
    child.execFile = original;
    require.cache[moduleId] = previous;
  }
  manager.registerBackupHandlers({ handle() {} }, { getPath: () => root });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const save = (file, data) => {
    const bytes = JSON.stringify(data);
    fs.writeFileSync(path.join(folder, file), bytes);
    return crypto.createHash("sha256").update(bytes).digest("hex");
  };
  return { root, folder, commands, manager, save };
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
    const { root, folder, manager, commands, save } = backupFixture(t, problem === "válida");
    const guid = "12345678-1234-1234-1234-123456789abc";
    const items = [
      { category: "registry", files: [{ name: "a.reg", sha256: save("registry/a.reg", "test") }] },
      { category: "services", file: "services-snapshot.json", sha256: save("services-snapshot.json", [{ name: "Test", startType: "Manual" }]) },
      { category: "power", file: "power-scheme.json", guid, sha256: save("power-scheme.json", { activeGuid: guid }) },
    ];
    const file = "network-snapshot.json";
    const sha256 = save(file, problem === "vazia" ? [] : [{ interfaceIndex: 1, dnsV4: [] }]);
    if (problem !== "ausente") items.push({ category: "network", file, sha256 });
    if (problem === "corrompida") save(file, []);
    save("manifest.json", { items });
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
