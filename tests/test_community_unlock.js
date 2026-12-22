// ============================================================
// RAUL OTIMIZAÇÃO x SUPREMACY — SUÍTE DE TESTES (HARDENED)
// test_community_unlock.js
//
// Isolado em os.tmpdir(), valida segurança fail-closed + Ed25519
// sem canais administrativos de autoaprovação local.
// ============================================================

process.env.NODE_ENV = "test";

const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const assert = require("assert");

console.log("============================================================");
console.log("INICIANDO SUÍTE DE TESTES: DESBLOQUEIO RAUL x SUPREMACY");
console.log("============================================================\n");

const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519", {
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});

const prevPublicKeyEnv = process.env.RAUL_ENTITLEMENTS_PUBLIC_KEY;
process.env.RAUL_ENTITLEMENTS_PUBLIC_KEY = publicKey;

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "raul-unlock-test-"));
const mockApp = { getPath: () => tmpDir };

const handlers = new Map();
const mockIpcMain = {
  handle: (channel, fn) => handlers.set(channel, fn),
  removeHandler: (channel) => handlers.delete(channel),
};

const entitlements = require("../src/electron/handlers/entitlements.cjs");
const { saveSecureSession, clearSecureSession } = require("../src/electron/handlers/authDesktop.cjs");
const communityUnlock = require("../src/electron/handlers/communityUnlock.cjs");
const {
  getMachineGuid,
  isValidDiscordInviteUrl,
  isCommunityUnlocked,
  readUnlockState,
  registerCommunityUnlockHandlers,
} = communityUnlock;

registerCommunityUnlockHandlers(mockIpcMain, mockApp);

async function invoke(channel, ...args) {
  const handler = handlers.get(channel);
  if (!handler) throw new Error(`Handler não registrado para canal: ${channel}`);
  return handler({ sender: {} }, ...args);
}

function signUnlockState(fields) {
  const signedFields = {
    userId: fields.userId,
    plan: fields.plan,
    hasCommunityFeedback: fields.hasCommunityFeedback,
    updatedAt: fields.updatedAt,
  };
  const canonical = entitlements.canonicalizeEntitlementPayload(signedFields);
  const _sig = crypto.sign(null, Buffer.from(canonical, "utf8"), privateKey).toString("base64");
  return { ...fields, _sig };
}

let passedTests = 0;
let totalTests = 0;

function runTest(name, fn) {
  totalTests++;
  try {
    fn();
    console.log(`[PASS] Teste ${totalTests}: ${name}`);
    passedTests++;
  } catch (err) {
    console.error(`[FAIL] Teste ${totalTests}: ${name}`);
    console.error(`       Erro: ${err.message}`);
  }
}

async function runAsyncTest(name, fn) {
  totalTests++;
  try {
    await fn();
    console.log(`[PASS] Teste ${totalTests}: ${name}`);
    passedTests++;
  } catch (err) {
    console.error(`[FAIL] Teste ${totalTests}: ${name}`);
    console.error(`       Erro: ${err.message}`);
  }
}

(async () => {
  try {
    await runTest("Nenhum canal unlock:admin-action existe no handler ou preload", () => {
      assert.strictEqual(handlers.has("unlock:admin-action"), false);
      const preload = fs.readFileSync(path.join(__dirname, "../src/electron/preload.cjs"), "utf8");
      assert.strictEqual(preload.includes("unlock:admin-action"), false);
    });

    await runAsyncTest("Novo usuário inicia BLOQUEADO (fail-closed)", async () => {
      const res = await invoke("unlock:get-status");
      assert.strictEqual(res.ok, true);
      assert.strictEqual(res.isUnlocked, false);
      assert.strictEqual(res.status, "BLOQUEADO");
      assert.ok(res.machineGuidMasked.length > 5);
    });

    await runTest("Validação estrita de URLs de convite Discord", () => {
      assert.strictEqual(isValidDiscordInviteUrl("https://discord.gg/VPS2ERa2w"), true);
      assert.strictEqual(isValidDiscordInviteUrl("https://discord.com/invite/supremacy"), true);
      assert.strictEqual(isValidDiscordInviteUrl("http://discord.gg/VPS2ERa2w"), false);
      assert.strictEqual(isValidDiscordInviteUrl("https://evil.example/phishing"), false);
      assert.strictEqual(isValidDiscordInviteUrl("javascript:alert(1)"), false);
    });

    await runAsyncTest("Validação de entradas inválidas em unlock:submit-request", async () => {
      const emptyTag = await invoke("unlock:submit-request", { discordTag: "", messageLink: "https://discord.com" });
      assert.strictEqual(emptyTag.ok, false);
      assert.ok(emptyTag.error.includes("Discord"));

      const emptyLink = await invoke("unlock:submit-request", { discordTag: "user#1234", messageLink: "" });
      assert.strictEqual(emptyLink.ok, false);
      assert.ok(emptyLink.error.includes("link ou ID"));
    });

    let requestId = null;
    await runAsyncTest("Envio de feedback cria solicitação VALIDANDO sem autoaprovação", async () => {
      const res = await invoke("unlock:submit-request", {
        discordTag: "raul_tester#9999",
        messageLink: "https://discord.com/channels/108392183921820160/109827361524312890/123456789012345678",
        feedbackType: "sugestao",
        comment: "Painel excelente e estável nos benchmarks.",
      });
      assert.strictEqual(res.ok, true);
      assert.strictEqual(res.request.status, "VALIDANDO");
      requestId = res.request.id;

      const statusRes = await invoke("unlock:get-status");
      assert.strictEqual(statusRes.status, "VALIDANDO");
      assert.strictEqual(statusRes.isUnlocked, false);
      assert.strictEqual(isCommunityUnlocked(mockApp), false);
    });

    await runAsyncTest("Estado local com campos fora da assinatura não libera comunidade", async () => {
      const machineGuid = getMachineGuid();
      const stateDir = path.join(tmpDir, "supremacy-unlock");
      fs.mkdirSync(stateDir, { recursive: true });
      const stateFilePath = path.join(stateDir, "unlock-state.json");

      const validState = signUnlockState({
        isUnlocked: true,
        machineGuid,
        userId: "user-1",
        plan: "FREE",
        hasCommunityFeedback: true,
        updatedAt: new Date().toISOString(),
        unlockedAt: new Date().toISOString(),
        discordTag: "raul_tester#9999",
        requestId,
      });
      fs.writeFileSync(stateFilePath, JSON.stringify(validState), "utf8");

      const okState = readUnlockState(mockApp);
      assert.strictEqual(okState.isUnlocked, false);
      assert.strictEqual(okState.status, "BLOQUEADO");

      const recheck = await invoke("unlock:recheck-status");
      assert.strictEqual(recheck.isUnlocked, false);
      assert.strictEqual(isCommunityUnlocked(mockApp), false);

      // Tampering 1: outro machineGuid
      fs.writeFileSync(stateFilePath, JSON.stringify({ ...validState, machineGuid: "forged-guid" }), "utf8");
      assert.strictEqual(readUnlockState(mockApp).isUnlocked, false);

      // Tampering 2: assinatura inválida
      fs.writeFileSync(stateFilePath, JSON.stringify({ ...validState, _sig: "aW52YWxpZA==" }), "utf8");
      assert.strictEqual(readUnlockState(mockApp).isUnlocked, false);

      // Tampering 3: sem _sig
      const noSig = { ...validState };
      delete noSig._sig;
      fs.writeFileSync(stateFilePath, JSON.stringify(noSig), "utf8");
      assert.strictEqual(readUnlockState(mockApp).isUnlocked, false);
    });

    await runAsyncTest("Entitlements assinados com hasCommunityFeedback=true liberam RAM e BIOS", async () => {
      const stateFilePath = path.join(tmpDir, "supremacy-unlock", "unlock-state.json");
      if (fs.existsSync(stateFilePath)) fs.unlinkSync(stateFilePath);

      const bundle = signUnlockState({
        userId: "user-comm-1",
        plan: "FREE",
        hasCommunityFeedback: true,
        updatedAt: new Date().toISOString(),
      });
      saveSecureSession(mockApp, { sessionToken: "community-session", user: { id: bundle.userId } });
      const saveRes = entitlements.saveVerifiedEntitlements(bundle, mockApp, publicKey);
      assert.strictEqual(saveRes.ok, true);

      assert.strictEqual(entitlements.checkEntitlement("community.memory_ram", mockApp, publicKey).allowed, true);
      assert.strictEqual(entitlements.checkEntitlement("community.hardware_bios", mockApp, publicKey).allowed, true);
      assert.strictEqual(entitlements.checkEntitlement("cleanup.deep_scan", mockApp, publicKey).allowed, false);
    });

    runTest("Integridade do asset oficial supremacy-partner.png", () => {
      const partnerAsset = path.join(__dirname, "..", "src", "assets", "supremacy-partner.png");
      assert.ok(fs.existsSync(partnerAsset), "Asset oficial supremacy-partner.png deve existir");
      assert.ok(fs.statSync(partnerAsset).size > 10000);
    });

    console.log("\n============================================================");
    console.log(`RELATÓRIO DE EXECUÇÃO: ${passedTests}/${totalTests} TESTES APROVADOS COM SUCESSO!`);
    console.log("============================================================\n");
  } finally {
    clearSecureSession(mockApp);
    if (prevPublicKeyEnv === undefined) delete process.env.RAUL_ENTITLEMENTS_PUBLIC_KEY;
    else process.env.RAUL_ENTITLEMENTS_PUBLIC_KEY = prevPublicKeyEnv;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  process.exit(passedTests === totalTests ? 0 : 1);
})();
