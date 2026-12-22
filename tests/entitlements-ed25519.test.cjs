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
  verifyPayloadSignature,
  saveVerifiedEntitlements,
  clearEntitlementsCache,
} = require("../src/electron/handlers/entitlements.cjs");
const { getPublicKeyPem, DEFAULT_ENTITLEMENTS_PUBLIC_KEY_PEM } = require("../src/electron/handlers/_entitlementsKey.cjs");
const { readUnlockState, getMachineGuid } = require("../src/electron/handlers/communityUnlock.cjs");
const { saveSecureSession, clearSecureSession, getMachineHWID, readSecureSession } = require("../src/electron/handlers/authDesktop.cjs");
const { GLOBAL_ENTITLEMENT_CATALOG } = require("../backend/src/services/entitlementsService.js");

function signPayload(payload, privateKey) {
  const canonical = canonicalizeEntitlementPayload(payload);
  const _sig = crypto.sign(null, Buffer.from(canonical, "utf8"), privateKey).toString("base64");
  return { ...payload, _sig };
}

function activateSession(app, userId) {
  saveSecureSession(app, { sessionToken: `session-${userId}`, user: { id: userId } });
}

test("entitlements Ed25519 fail-closed, TTL, comunidade e proteção contra adulteração", async (t) => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "raul-ed25519-"));
  const mockApp = { getPath: () => tmpDir };

  t.after(() => {
    clearSecureSession(mockApp);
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
  activateSession(mockApp, "u-vip");
  assert.equal(saveVerifiedEntitlements(vipBundle, mockApp, publicKey).ok, true);
  assert.equal(checkEntitlement("cleanup.deep_scan", mockApp, publicKey).allowed, true);
  assert.equal(checkEntitlement("tweaks.advanced_profiles", mockApp, publicKey).allowed, true);

  // 4. Bundle FREE com hasCommunityFeedback libera comunidade e bloqueia VIP
  const commBundle = signPayload(
    { userId: "u-comm", plan: "FREE", hasCommunityFeedback: true, updatedAt: new Date().toISOString() },
    privateKey
  );
  activateSession(mockApp, "u-comm");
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

  // 7. Bundle assinado porém expirado (> 7 dias) falha fechado
  const expiredDate = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString();
  const expiredBundle = signPayload(
    { userId: "u-old", plan: "VIP", hasCommunityFeedback: true, updatedAt: expiredDate },
    privateKey
  );
  fs.writeFileSync(entFile, JSON.stringify(expiredBundle), "utf8");
  assert.equal(checkEntitlement("cleanup.deep_scan", mockApp, publicKey).allowed, false);

  // 8. Bundle válido copiado para outra sessão não herda VIP/comunidade
  activateSession(mockApp, "u-recipient");
  fs.writeFileSync(entFile, JSON.stringify(vipBundle), "utf8");
  assert.equal(checkEntitlement("cleanup.deep_scan", mockApp, publicKey).allowed, false);

  // 9. Bundle válido sem sessão segura ativa também falha fechado
  clearSecureSession(mockApp);
  fs.writeFileSync(entFile, JSON.stringify(vipBundle), "utf8");
  assert.equal(checkEntitlement("cleanup.deep_scan", mockApp, publicKey).allowed, false);

  // 10. Alterar o vínculo de dispositivo da sessão invalida o cache legítimo
  activateSession(mockApp, "u-vip");
  assert.equal(saveVerifiedEntitlements(vipBundle, mockApp, publicKey).ok, true);
  const boundSession = readSecureSession(mockApp);
  saveSecureSession(mockApp, {
    ...boundSession,
    entitlementBinding: { ...boundSession.entitlementBinding, deviceId: `${getMachineHWID()}-other-device` },
  });
  assert.equal(checkEntitlement("cleanup.deep_scan", mockApp, publicKey).allowed, false);

  // 11. Chaves de Object.prototype não contornam checkEntitlement
  for (const protoKey of ["toString", "constructor", "__proto__"]) {
    const protoRes = checkEntitlement(protoKey, mockApp, publicKey);
    assert.equal(protoRes.allowed, false);
    assert.equal(protoRes.reason, "UNKNOWN_ENTITLEMENT");
  }

  // 12. App empacotado ignora RAUL_ENTITLEMENTS_PUBLIC_KEY e usa a chave fixa oficial
  const prevEnvPub = process.env.RAUL_ENTITLEMENTS_PUBLIC_KEY;
  process.env.RAUL_ENTITLEMENTS_PUBLIC_KEY = publicKey;
  try {
    assert.equal(getPublicKeyPem({ isPackaged: true }), DEFAULT_ENTITLEMENTS_PUBLIC_KEY_PEM);
  } finally {
    if (prevEnvPub === undefined) delete process.env.RAUL_ENTITLEMENTS_PUBLIC_KEY;
    else process.env.RAUL_ENTITLEMENTS_PUBLIC_KEY = prevEnvPub;
  }

  // 13. Campos locais adicionados fora da assinatura são rejeitados pelo schema exato
  clearEntitlementsCache(mockApp);
  const unlockDir = path.join(tmpDir, "supremacy-unlock");
  fs.mkdirSync(unlockDir, { recursive: true });
  const unlockFile = path.join(unlockDir, "unlock-state.json");
  const prevEnvForUnlock = process.env.RAUL_ENTITLEMENTS_PUBLIC_KEY;
  process.env.RAUL_ENTITLEMENTS_PUBLIC_KEY = publicKey;
  try {
    const freeSigned = signPayload(
      { userId: "u-free", plan: "FREE", hasCommunityFeedback: false, updatedAt: new Date().toISOString() },
      privateKey
    );
    assert.equal(
      verifyPayloadSignature({ ...freeSigned, isUnlocked: true, machineGuid: getMachineGuid() }, publicKey),
      false
    );
    fs.writeFileSync(
      unlockFile,
      JSON.stringify({ ...freeSigned, isUnlocked: true, machineGuid: getMachineGuid() }),
      "utf8"
    );
    assert.equal(readUnlockState(mockApp).isUnlocked, false);

    // Payload comunitário assinado porém expirado (> 7 dias) também falha fechado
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

  // 14. Catálogo do cliente e catálogo do backend estão sincronizados
  for (const key of Object.keys(ENTITLEMENT_CATALOG)) {
    assert.ok(Object.hasOwn(GLOBAL_ENTITLEMENT_CATALOG, key), `Chave ausente no backend: ${key}`);
  }
});

test("session and paid cache are isolated by profile", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "raul-session-scope-"));
  const appA = { getPath: () => path.join(root, "a") };
  const appB = { getPath: () => path.join(root, "b") };
  t.after(() => { clearSecureSession(appA); clearSecureSession(appB); fs.rmSync(root, { recursive: true, force: true }); });
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const bundle = signPayload({ userId: "user-a", plan: "VIP", hasCommunityFeedback: true, updatedAt: new Date().toISOString() }, privateKey);
  activateSession(appA, "user-a");
  assert.equal(saveVerifiedEntitlements(bundle, appA, publicKey).ok, true);
  assert.equal(checkEntitlement("cleanup.deep_scan", appA, publicKey).allowed, true);
  assert.equal(readSecureSession(appB), null);
  fs.mkdirSync(appB.getPath(), { recursive: true });
  fs.copyFileSync(path.join(appA.getPath(), "user-entitlements.json"), path.join(appB.getPath(), "user-entitlements.json"));
  assert.equal(checkEntitlement("cleanup.deep_scan", appB, publicKey).allowed, false);
  assert.equal(checkEntitlement("community.memory_ram", appB, publicKey).allowed, false);
  assert.equal(checkEntitlement("cleanup.basic_scan", appB, publicKey).allowed, true);
  clearSecureSession(appA);
  assert.equal(checkEntitlement("cleanup.deep_scan", appA, publicKey).allowed, false);
});

test("arquivo antigo inacessível não substitui a sessão em memória", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "raul-stale-"));
  const app = { getPath: () => dir };
  const file = path.join(dir, "auth-session-secure.dat");
  fs.writeFileSync(file, "stale");
  const remove = fs.rmSync;
  t.mock.method(fs, "rmSync", (target, options) => {
    if (target === file) throw new Error("locked");
    return remove(target, options);
  });
  t.after(() => {
    t.mock.restoreAll();
    clearSecureSession(app);
    remove(dir, { recursive: true, force: true });
  });
  activateSession(app, "current");
  assert.equal(readSecureSession(app)?.sessionToken, "session-current");
  clearSecureSession(app);
  assert.equal(readSecureSession(app), null);
});

test("resposta positiva sem benefícios assinados mantém feedback em validação", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "raul-feedback-"));
  const app = { getPath: () => dir };
  const env = process.env.NODE_ENV;
  t.after(() => {
    if (env === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = env;
    clearSecureSession(app);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  process.env.NODE_ENV = "production";
  activateSession(app, "feedback");
  t.mock.method(require("../src/electron/handlers/authDesktop.cjs"), "ensureLocalBackendRunning", async () => true);
  t.mock.method(globalThis, "fetch", async () => Response.json({ ok: true }));
  const handlers = {};
  require("../src/electron/handlers/communityUnlock.cjs").registerCommunityUnlockHandlers({
    handle: (name, fn) => { handlers[name] = fn; },
  }, app);
  const result = await handlers["unlock:submit-request"](null, {
    discordTag: "tester", messageLink: "123456789012345678",
  });
  assert.equal(result.request.status, "VALIDANDO");
  assert.equal(result.approved, false);
  assert.equal(result.isUnlocked, false);
});

test("resposta de sincronização após logout não restaura a sessão", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "raul-logout-"));
  const app = { getPath: () => dir };
  t.after(() => { clearSecureSession(app); fs.rmSync(dir, { recursive: true, force: true }); });
  const auth = require("../src/electron/handlers/authDesktop.cjs");
  activateSession(app, "before");
  let requested = false;
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url.endsWith("/pull-latest")) {
      requested = true;
      await auth.logout(app);
      return Response.json({ ok: true, sessionToken: "late", user: { id: "before" } });
    }
    return Response.json({ ok: true });
  });
  const result = await auth.pullLatestLogin(app);
  assert.equal(requested, true);
  assert.equal(result.ok, false);
  assert.equal(readSecureSession(app), null);
});
