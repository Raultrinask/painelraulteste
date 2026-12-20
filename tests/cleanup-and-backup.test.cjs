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
