const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");

const {
  ENTITLEMENT_CATALOG,
  canonicalizeEntitlementPayload,
  checkEntitlement,
  getAllEntitlements,
  saveVerifiedEntitlements,
  clearEntitlementsCache,
} = require("../src/electron/handlers/entitlements.cjs");
const { getPublicKeyPem, DEFAULT_ENTITLEMENTS_PUBLIC_KEY_PEM } = require("../src/electron/handlers/_entitlementsKey.cjs");
const { readUnlockState, getMachineGuid } = require("../src/electron/handlers/communityUnlock.cjs");
const { GLOBAL_ENTITLEMENT_CATALOG } = require("../backend/src/services/entitlementsService.js");

function signPayload(payload, privateKey) {
  const canonical = canonicalizeEntitlementPayload(payload);
  const _sig = crypto.sign(null, Buffer.from(canonical, "utf8"), privateKey).toString("base64");
  return { ...payload, _sig };
}

test("entitlements Ed25519 fail-closed, TTL, comunidade e proteção contra adulteração", async (t) => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "raul-ed25519-"));
  const mockApp = { getPath: () => tmpDir };

  t.after(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // 1. Estado inicial sem cache: fail-closed (FREE)
  clearEntitlementsCache(mockApp);
  assert.equal(checkEntitlement("cleanup.deep_scan", mockApp, publicKey).allowed, false);
  assert.equal(checkEntitlement("community.memory_ram", mockApp, publicKey).allowed, false);
  assert.equal(checkEntitlement("cleanup.basic_scan", mockApp, publicKey).allowed, true);

  // 2. Chave desconhecida sempre retorna UNKNOWN_ENTITLEMENT (fail-closed)
  const unknownRes = checkEntitlement("nonexistent.feature", mockApp, publicKey);
  assert.equal(unknownRes.allowed, false);
  assert.equal(unknownRes.reason, "UNKNOWN_ENTITLEMENT");

  // 3. Bundle VIP válido libera recursos VIP
  const vipBundle = signPayload(
    { userId: "u-vip", plan: "VIP", hasCommunityFeedback: false, updatedAt: new Date().toISOString() },
    privateKey
  );
  assert.equal(saveVerifiedEntitlements(vipBundle, mockApp, publicKey).ok, true);
  assert.equal(checkEntitlement("cleanup.deep_scan", mockApp, publicKey).allowed, true);
  assert.equal(checkEntitlement("tweaks.advanced_profiles", mockApp, publicKey).allowed, true);

  // 4. Bundle FREE com hasCommunityFeedback libera comunidade e bloqueia VIP
  const commBundle = signPayload(
    { userId: "u-comm", plan: "FREE", hasCommunityFeedback: true, updatedAt: new Date().toISOString() },
    privateKey
  );
  assert.equal(saveVerifiedEntitlements(commBundle, mockApp, publicKey).ok, true);
  assert.equal(checkEntitlement("community.memory_ram", mockApp, publicKey).allowed, true);
  assert.equal(checkEntitlement("community.hardware_bios", mockApp, publicKey).allowed, true);
  assert.equal(checkEntitlement("cleanup.deep_scan", mockApp, publicKey).allowed, false);

  // 5. Adulteração no disco falha fechado
  const entFile = path.join(tmpDir, "user-entitlements.json");
  const forged = { ...commBundle, plan: "VIP" };
  fs.writeFileSync(entFile, JSON.stringify(forged), "utf8");
  assert.equal(getAllEntitlements(mockApp).plan, "FREE");
  assert.equal(checkEntitlement("cleanup.deep_scan", mockApp, publicKey).allowed, false);

  // 6. Ausência de _sig falha fechado
  const noSig = { userId: "u-1", plan: "VIP", hasCommunityFeedback: true, updatedAt: new Date().toISOString() };
  assert.equal(saveVerifiedEntitlements(noSig, mockApp, publicKey).ok, false);
  fs.writeFileSync(entFile, JSON.stringify(noSig), "utf8");
  assert.equal(checkEntitlement("cleanup.deep_scan", mockApp, publicKey).allowed, false);

  // 7. Bundle assinado porém expirado (> 30 dias) falha fechado
  const expiredDate = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000).toISOString();
  const expiredBundle = signPayload(
    { userId: "u-old", plan: "VIP", hasCommunityFeedback: true, updatedAt: expiredDate },
    privateKey
  );
  fs.writeFileSync(entFile, JSON.stringify(expiredBundle), "utf8");
  assert.equal(checkEntitlement("cleanup.deep_scan", mockApp, publicKey).allowed, false);

  // 8. Chaves de Object.prototype não contornam checkEntitlement
  for (const protoKey of ["toString", "constructor", "__proto__"]) {
    const protoRes = checkEntitlement(protoKey, mockApp, publicKey);
    assert.equal(protoRes.allowed, false);
    assert.equal(protoRes.reason, "UNKNOWN_ENTITLEMENT");
  }

  // 9. App empacotado ignora RAUL_ENTITLEMENTS_PUBLIC_KEY e usa a chave fixa oficial
  const prevEnvPub = process.env.RAUL_ENTITLEMENTS_PUBLIC_KEY;
  process.env.RAUL_ENTITLEMENTS_PUBLIC_KEY = publicKey;
  try {
    assert.equal(getPublicKeyPem({ isPackaged: true }), DEFAULT_ENTITLEMENTS_PUBLIC_KEY_PEM);
  } finally {
    if (prevEnvPub === undefined) delete process.env.RAUL_ENTITLEMENTS_PUBLIC_KEY;
    else process.env.RAUL_ENTITLEMENTS_PUBLIC_KEY = prevEnvPub;
  }

  // 10. Reuso de payload FREE assinado sem hasCommunityFeedback=true não desbloqueia comunidade
  clearEntitlementsCache(mockApp);
  const unlockDir = path.join(tmpDir, "supremacy-unlock");
  fs.mkdirSync(unlockDir, { recursive: true });
  const unlockFile = path.join(unlockDir, "unlock-state.json");
  const prevEnvForUnlock = process.env.RAUL_ENTITLEMENTS_PUBLIC_KEY;
  process.env.RAUL_ENTITLEMENTS_PUBLIC_KEY = publicKey;
  try {
    const freeSigned = signPayload(
      { userId: null, plan: "FREE", hasCommunityFeedback: false, updatedAt: new Date().toISOString() },
      privateKey
    );
    fs.writeFileSync(
      unlockFile,
      JSON.stringify({ ...freeSigned, isUnlocked: true, machineGuid: getMachineGuid() }),
      "utf8"
    );
    assert.equal(readUnlockState(mockApp).isUnlocked, false);

    // Payload comunitário assinado porém expirado (> 30 dias) também falha fechado
    const expiredComm = signPayload(
      { userId: "u-comm", plan: "FREE", hasCommunityFeedback: true, updatedAt: expiredDate },
      privateKey
    );
    fs.writeFileSync(
      unlockFile,
      JSON.stringify({ ...expiredComm, isUnlocked: true, machineGuid: getMachineGuid() }),
      "utf8"
    );
    assert.equal(readUnlockState(mockApp).isUnlocked, false);
  } finally {
    if (prevEnvForUnlock === undefined) delete process.env.RAUL_ENTITLEMENTS_PUBLIC_KEY;
    else process.env.RAUL_ENTITLEMENTS_PUBLIC_KEY = prevEnvForUnlock;
  }

  // 11. Catálogo do cliente e catálogo do backend estão sincronizados
  for (const key of Object.keys(ENTITLEMENT_CATALOG)) {
    assert.ok(Object.hasOwn(GLOBAL_ENTITLEMENT_CATALOG, key), `Chave ausente no backend: ${key}`);
  }
});
