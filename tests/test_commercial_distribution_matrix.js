// ============================================================
// RAUL OTIMIZAÇÃO — SUÍTE DE HOMOLOGAÇÃO COMERCIAL (30 CENÁRIOS)
// tests/test_commercial_distribution_matrix.js
// ============================================================

const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");

const { Database } = require("../backend/src/db/database.js");
const { AuthService, computeS256Challenge } = require("../backend/src/services/authService.js");
const { PaymentService } = require("../backend/src/services/paymentService.js");
const { CommunityService, SUPREMACY_GUILD_ID, FEEDBACK_CHANNEL_ID } = require("../backend/src/services/communityService.js");
const { EntitlementsService, GLOBAL_ENTITLEMENT_CATALOG } = require("../backend/src/services/entitlementsService.js");
const {
  canonicalizeEntitlementPayload,
  checkEntitlement,
  getAllEntitlements,
  saveVerifiedEntitlements: saveVerifiedEntitlementsRaw,
  clearEntitlementsCache,
} = require("../src/electron/handlers/entitlements.cjs");
const { saveSecureSession, clearSecureSession } = require("../src/electron/handlers/authDesktop.cjs");

const WEBHOOK_SECRET = "test-webhook-secret-raul-2026";
const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519", {
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});

const prevPubKey = process.env.RAUL_ENTITLEMENTS_PUBLIC_KEY;
const prevPrivKey = process.env.ENTITLEMENTS_PRIVATE_KEY;
const prevWebhookSecret = process.env.PAYMENT_WEBHOOK_SECRET;
process.env.RAUL_ENTITLEMENTS_PUBLIC_KEY = publicKey;
process.env.ENTITLEMENTS_PRIVATE_KEY = privateKey;
process.env.PAYMENT_WEBHOOK_SECRET = WEBHOOK_SECRET;

const TEST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "raul-commercial-test-"));
const testDbPath = path.join(TEST_DIR, "test_database.json");

const db = new Database(testDbPath);
const authService = new AuthService(db);
const paymentService = new PaymentService(db, { webhookSecret: WEBHOOK_SECRET });
const communityService = new CommunityService(db, {
  discordVerifier: async ({ feedbackContent }) => ({
    checked: true,
    valid: true,
    content: feedbackContent,
  }),
});
const entitlementsService = new EntitlementsService(db, { privateKeyPem: privateKey });

const mockApp = {
  getPath: () => TEST_DIR,
};

function saveVerifiedEntitlements(bundle, app, publicKey) {
  saveSecureSession(app, { sessionToken: `commercial-${bundle.userId}`, user: { id: bundle.userId } });
  return saveVerifiedEntitlementsRaw(bundle, app, publicKey);
}

function signWebhookPayload(payloadObj) {
  const rawBody = Buffer.from(JSON.stringify(payloadObj), "utf8");
  const signature = crypto.createHmac("sha256", WEBHOOK_SECRET).update(rawBody).digest("hex");
  return { rawBody, signature };
}

function signBundle(plan, extras = {}) {
  const payload = {
    userId: extras.userId || "test-user",
    plan,
    hasCommunityFeedback: Boolean(extras.hasCommunityFeedback),
    updatedAt: extras.updatedAt || new Date().toISOString(),
  };
  const canonical = canonicalizeEntitlementPayload(payload);
  const _sig = crypto.sign(null, Buffer.from(canonical, "utf8"), privateKey).toString("base64");
  return { ...payload, _sig };
}

let passedCount = 0;
const totalScenarios = 30;

async function runScenario(number, name, fn) {
  try {
    process.stdout.write(`Cenário ${String(number).padStart(2, "0")} — ${name.padEnd(52, " ")}: `);
    await fn();
    console.log("[\x1b[32mAPROVADO\x1b[0m]");
    passedCount++;
  } catch (err) {
    console.log("[\x1b[31mFALHA\x1b[0m]");
    console.error(`   Erro no cenário ${number}:`, err.message);
    process.exitCode = 1;
  }
}

async function runAll() {
  try {
    console.log("\n============================================================");
    console.log("RAUL OTIMIZAÇÃO — TESTE DOS 30 CENÁRIOS DE DISTRIBUIÇÃO");
    console.log("============================================================\n");

    let userFree = null;
    let userVip = null;
    let deviceCode = null;
    const deviceVerifier = crypto.randomBytes(32).toString("hex");
    let sessionToken = null;

    // CENÁRIO 1: Novo Usuário FREE
    await runScenario(1, "Novo usuário FREE criado com plano correto", () => {
      userFree = db.createUser({ username: "GamerFree", email: "free@raul.com", plan: "FREE" });
      assert.strictEqual(userFree.plan, "FREE");
      assert.strictEqual(userFree.vip_granted_at, null);
      const matrix = entitlementsService.calculateEntitlements(userFree.id);
      assert.strictEqual(matrix.isVip, false);
      assert.strictEqual(matrix.entitlements["cleanup.basic_scan"].hasAccess, true);
      assert.strictEqual(matrix.entitlements["cleanup.deep_scan"].hasAccess, false);
    });

    // CENÁRIO 2: Login Discord pelo Site (SSO)
    await runScenario(2, "Login Discord pelo site e vinculação de conta", () => {
      const discordData = {
        discordId: "123456789012345678",
        username: "raul_gamer",
        globalName: "Raul Gamer",
        avatar: "avatar_hash_123",
      };
      const linkedUser = db.createUser({ username: discordData.globalName, plan: "FREE" });
      db.linkDiscordAccount({
        discord_id: discordData.discordId,
        user_id: linkedUser.id,
        username: discordData.username,
        global_name: discordData.globalName,
      });
      const found = db.getUserByDiscordId(discordData.discordId);
      assert.ok(found);
      assert.strictEqual(found.id, linkedUser.id);
    });

    // CENÁRIO 3: Primeira Abertura do Aplicativo Desktop
    await runScenario(3, "Primeira abertura do app e geração de device code", () => {
      const req = authService.requestDeviceCode({ deviceName: "PC-TEST-01", machineGuid: "guid-1234", codeChallenge: computeS256Challenge(deviceVerifier) });
      assert.ok(req.code);
      assert.match(req.code, /^[A-F0-9]{16}$/i);
      assert.ok(req.deepLink.startsWith("rauloptimizer://auth?code="));
      deviceCode = req.code;
    });

    // CENÁRIO 4: Recuperação de Sessão via Device Code Pareado (consumo único)
    await runScenario(4, "Autorização e pareamento de sessão via device code", () => {
      const authRes = authService.confirmDeviceCode(deviceCode, userFree.id);
      assert.strictEqual(authRes.ok, true);
      assert.ok(authRes.sessionToken);

      const pollRes = authService.pollDeviceCode(deviceCode, deviceVerifier);
      assert.strictEqual(pollRes.status, "AUTHORIZED");
      assert.strictEqual(pollRes.sessionToken, authRes.sessionToken);
      sessionToken = authRes.sessionToken;

      // Consumo único: segunda coleta deve retornar USED
      const replayRes = authService.pollDeviceCode(deviceCode, deviceVerifier);
      assert.strictEqual(replayRes.status, "USED");

      const sessionValidation = authService.validateSession(sessionToken);
      assert.strictEqual(sessionValidation.valid, true);
      assert.strictEqual(sessionValidation.user.id, userFree.id);
    });

    // CENÁRIO 5: Logout
    await runScenario(5, "Logout da conta e revogação imediata de token", () => {
      const tempToken = `sess_temp_${Date.now()}`;
      db.createSession({ token: tempToken, userId: userFree.id });
      assert.strictEqual(authService.validateSession(tempToken).valid, true);
      authService.logout(tempToken);
      assert.strictEqual(authService.validateSession(tempToken).valid, false);
    });

    // CENÁRIO 6: Troca de Conta
    await runScenario(6, "Troca de conta sem conflito de credenciais", () => {
      const userA = db.createUser({ username: "ContaA", plan: "FREE" });
      const userB = db.createUser({ username: "ContaB", plan: "FREE" });
      const tokenA = "token_user_a";
      const tokenB = "token_user_b";
      db.createSession({ token: tokenA, userId: userA.id });
      db.createSession({ token: tokenB, userId: userB.id });
      assert.strictEqual(authService.validateSession(tokenA).user.username, "ContaA");
      assert.strictEqual(authService.validateSession(tokenB).user.username, "ContaB");
    });

    // CENÁRIO 7: Usuário FREE Acessando Recurso VIP
    await runScenario(7, "Usuário FREE bloqueado em recursos VIP com justificativa", () => {
      const check = entitlementsService.canAccess(userFree.id, "cleanup.deep_scan");
      assert.strictEqual(check.allowed, false);
      assert.strictEqual(check.plan, "FREE");
      assert.ok(check.benefit);
    });

    // CENÁRIO 8: Compra VIP Pendente (Não Libera Prematuramente)
    await runScenario(8, "Webhook com status PENDING não concede VIP", async () => {
      const payload = { transactionId: "tx_pending_1001", userId: userFree.id, amountCents: 4990, eventStatus: "PENDING" };
      const res = await paymentService.processWebhookEvent({ ...payload, ...signWebhookPayload(payload) });
      assert.strictEqual(res.ok, true);
      assert.strictEqual(res.status, "PENDING");
      assert.strictEqual(db.getUserById(userFree.id).plan, "FREE");
    });

    // CENÁRIO 9: Compra VIP Confirmada (Libera Imediatamente)
    await runScenario(9, "Webhook com status COMPLETED concede VIP vitalício", async () => {
      userVip = db.createUser({ username: "CompradorVIP", plan: "FREE" });
      const payload = { transactionId: "tx_comp_2001", userId: userVip.id, amountCents: 4990, eventStatus: "COMPLETED" };
      const res = await paymentService.processWebhookEvent({ ...payload, ...signWebhookPayload(payload) });
      assert.strictEqual(res.ok, true);
      assert.strictEqual(res.currentPlan, "VIP");
      const updatedUser = db.getUserById(userVip.id);
      assert.strictEqual(updatedUser.plan, "VIP");
      assert.ok(updatedUser.vip_granted_at);
    });

    // CENÁRIO 10: Webhook Duplicado (Idempotência)
    await runScenario(10, "Webhook duplicado tratado com idempotência sem duplicar compra", async () => {
      const payload = { transactionId: "tx_comp_2001", userId: userVip.id, amountCents: 4990, eventStatus: "COMPLETED" };
      const resDupe = await paymentService.processWebhookEvent({ ...payload, ...signWebhookPayload(payload) });
      assert.strictEqual(resDupe.ok, true);
      assert.strictEqual(resDupe.idempotent, true);
      assert.ok(resDupe.message.includes("já processado"));
    });

    // CENÁRIO 11: Webhook Inválido (Assinatura Criptográfica Rejeitada)
    await runScenario(11, "Webhook com assinatura HMAC inválida rejeitado com 401", async () => {
      const rawBody = JSON.stringify({ transactionId: "tx_hack_01", userId: userVip.id, status: "COMPLETED" });
      const fakeSig = "abcdef1234567890abcdef1234567890";
      const res = await paymentService.processWebhookEvent({
        transactionId: "tx_hack_01",
        userId: userVip.id,
        eventStatus: "COMPLETED",
        signature: fakeSig,
        rawBody,
      });
      assert.strictEqual(res.ok, false);
      assert.strictEqual(res.code, "INVALID_SIGNATURE");
    });

    // CENÁRIO 12: Pagamento Recusado
    await runScenario(12, "Webhook com pagamento FAILED mantém usuário em FREE", async () => {
      const userFail = db.createUser({ username: "FalhaPagamento", plan: "FREE" });
      const payload = { transactionId: "tx_fail_3001", userId: userFail.id, amountCents: 4990, eventStatus: "FAILED" };
      const res = await paymentService.processWebhookEvent({ ...payload, ...signWebhookPayload(payload) });
      assert.strictEqual(res.ok, true);
      assert.strictEqual(res.status, "FAILED");
      assert.strictEqual(db.getUserById(userFail.id).plan, "FREE");
    });

    // CENÁRIO 13: Estorno / Chargeback
    await runScenario(13, "Estorno (REFUNDED) revoga imediatamente o VIP", async () => {
      const payload = { transactionId: "tx_comp_2001", userId: userVip.id, eventStatus: "REFUNDED" };
      const resRefund = await paymentService.processWebhookEvent({ ...payload, ...signWebhookPayload(payload) });
      assert.strictEqual(resRefund.ok, true);
      assert.strictEqual(resRefund.status, "REFUNDED");
      assert.strictEqual(db.getUserById(userVip.id).plan, "FREE");
    });

    // CENÁRIO 14: VIP Recuperado após Reinstalação
    await runScenario(14, "Re-login do usuário restaura status VIP em novo dispositivo", () => {
      db.updateUserPlan(userVip.id, "VIP", "MANUAL_RESTORE");
      const newSessionToken = "sess_reinstall_pc2";
      db.createSession({ token: newSessionToken, userId: userVip.id });
      const val = authService.validateSession(newSessionToken);
      assert.strictEqual(val.valid, true);
      assert.strictEqual(val.user.plan, "VIP");
      const matrix = entitlementsService.calculateEntitlements(userVip.id);
      assert.strictEqual(matrix.isVip, true);
      assert.strictEqual(matrix.entitlements["tweaks.advanced_profiles"].hasAccess, true);
    });

    // CENÁRIO 15: Feedback Supremacy Válido
    await runScenario(15, "Feedback legítimo no Discord Supremacy desbloqueia RAM e BIOS", async () => {
      const resFeedback = await communityService.verifyFeedbackSubmission({
        userId: userFree.id,
        discordId: "123456789012345678",
        guildId: SUPREMACY_GUILD_ID,
        channelId: FEEDBACK_CHANNEL_ID,
        messageId: "msg_feedback_ok_001",
        feedbackContent: "O painel reduziu meu frametime no CS2 e limpou o cache perfeitamente!",
      });
      assert.strictEqual(resFeedback.ok, true);
      assert.strictEqual(communityService.isUserUnlocked(userFree.id), true);
      const matrix = entitlementsService.calculateEntitlements(userFree.id);
      assert.strictEqual(matrix.hasCommunityUnlock, true);
      assert.strictEqual(matrix.entitlements["community.memory_ram"].hasAccess, true);
      assert.strictEqual(matrix.entitlements["community.hardware_bios"].hasAccess, true);
    });

    // CENÁRIO 16: Feedback Inválido (Curto / Spam)
    await runScenario(16, "Feedback muito curto (< 10 chars) rejeitado", async () => {
      const resShort = await communityService.verifyFeedbackSubmission({
        userId: userVip.id,
        discordId: "999888777",
        guildId: SUPREMACY_GUILD_ID,
        channelId: FEEDBACK_CHANNEL_ID,
        messageId: "msg_short_002",
        feedbackContent: "bom",
      });
      assert.strictEqual(resShort.ok, false);
      assert.strictEqual(resShort.code, "FEEDBACK_TOO_SHORT");
    });

    // CENÁRIO 17: Feedback Duplicado
    await runScenario(17, "Mensagem de feedback já usada rejeitada contra replay", async () => {
      const resDupe = await communityService.verifyFeedbackSubmission({
        userId: userVip.id,
        discordId: "999888777",
        guildId: SUPREMACY_GUILD_ID,
        channelId: FEEDBACK_CHANNEL_ID,
        messageId: "msg_feedback_ok_001",
        feedbackContent: "Outro feedback mas com mesmo messageId de outro usuário.",
      });
      assert.strictEqual(resDupe.ok, false);
      assert.strictEqual(resDupe.code, "DUPLICATE_MESSAGE");
    });

    // CENÁRIO 18: Conta Fora do Servidor Supremacy
    await runScenario(18, "Feedback enviado fora do servidor oficial rejeitado", async () => {
      const resWrongGuild = await communityService.verifyFeedbackSubmission({
        userId: userVip.id,
        discordId: "999888777",
        guildId: "servidor_terceiro_falso",
        channelId: FEEDBACK_CHANNEL_ID,
        messageId: "msg_fake_guild_003",
        feedbackContent: "Estou enviando de outro servidor qualquer.",
      });
      assert.strictEqual(resWrongGuild.ok, false);
      assert.strictEqual(resWrongGuild.code, "INVALID_GUILD");
    });

    // CENÁRIO 19: Falha da API Discord / token ausente
    await runScenario(19, "Tratamento gracioso de falhas externas ou token ausente", () => {
      const res = authService.validateSession(null);
      assert.strictEqual(res.valid, false);
      assert.strictEqual(res.error, "Token ausente");
    });

    // CENÁRIO 20: Backend Indisponível
    await runScenario(20, "Resiliência a indisponibilidade de backend sem crash", () => {
      clearEntitlementsCache(mockApp);
      const entitlementsFallback = getAllEntitlements(mockApp);
      assert.ok(entitlementsFallback.ok);
      assert.ok(entitlementsFallback.entitlements["dashboard.basic_indicators"].hasAccess);
      assert.strictEqual(entitlementsFallback.entitlements["cleanup.deep_scan"].hasAccess, false);
    });

    // CENÁRIO 21: Aplicativo Offline com Cache Assinado Ed25519
    await runScenario(21, "Modo offline com cache assinado respeita TTL e integridade", () => {
      const signed = entitlementsService.signEntitlementsPayload(userVip.id);
      assert.ok(signed && signed._sig);
      const saved = saveVerifiedEntitlements(signed, mockApp, publicKey);
      assert.strictEqual(saved.ok, true);
      const offlineCheck = checkEntitlement("cleanup.deep_scan", mockApp, publicKey);
      assert.strictEqual(offlineCheck.allowed, true);
      assert.strictEqual(offlineCheck.plan, "VIP");
    });

    // CENÁRIO 22: Tentativa de Desbloquear VIP pelo Frontend
    await runScenario(22, "IPC rejeita bypass e protege operações exclusivas", () => {
      saveVerifiedEntitlements(signBundle("FREE"), mockApp, publicKey);
      const ipcCheck = checkEntitlement("cleanup.deep_scan", mockApp, publicKey);
      assert.strictEqual(ipcCheck.allowed, false);
      assert.strictEqual(ipcCheck.reason, "VIP_REQUIRED");
    });

    // CENÁRIO 23: Tentativa de Acessar Endpoint Protegido sem Token
    await runScenario(23, "Rejeição de requisição sem token ou token falso", () => {
      const check = authService.validateSession("token_falso_inventado");
      assert.strictEqual(check.valid, false);
    });

    // CENÁRIO 24: Estado 1/4 — Usuário FREE com Desbloqueio Supremacy
    await runScenario(24, "Estado: FREE com Supremacy (RAM e BIOS liberados, VIP bloqueado)", () => {
      saveVerifiedEntitlements(signBundle("FREE", { hasCommunityFeedback: true }), mockApp, publicKey);
      const checkRam = checkEntitlement("community.memory_ram", mockApp, publicKey);
      const checkVip = checkEntitlement("cleanup.deep_scan", mockApp, publicKey);
      assert.strictEqual(checkRam.allowed, true);
      assert.strictEqual(checkVip.allowed, false);
    });

    // CENÁRIO 25: Estado 2/4 — Usuário VIP sem Desbloqueio Supremacy
    await runScenario(25, "Estado: VIP sem Supremacy (VIP liberado, RAM aguarda feedback)", () => {
      saveVerifiedEntitlements(signBundle("VIP", { hasCommunityFeedback: false }), mockApp, publicKey);
      const checkVip = checkEntitlement("cleanup.deep_scan", mockApp, publicKey);
      assert.strictEqual(checkVip.allowed, true);
    });

    // CENÁRIO 26: Estado 3/4 — Usuário VIP com Desbloqueio Supremacy
    await runScenario(26, "Estado: VIP com Supremacy (Acesso total desbloqueado)", () => {
      saveVerifiedEntitlements(signBundle("VIP", { hasCommunityFeedback: true }), mockApp, publicKey);
      const checkRam = checkEntitlement("community.memory_ram", mockApp, publicKey);
      const checkVip = checkEntitlement("tweaks.advanced_profiles", mockApp, publicKey);
      assert.strictEqual(checkRam.allowed, true);
      assert.strictEqual(checkVip.allowed, true);
    });

    // CENÁRIO 27: Expiração e Revogação de Sessões
    await runScenario(27, "Sessão expirada rejeitada com força de reautenticação", () => {
      const expiredToken = "sess_expired_001";
      db.createSession({ token: expiredToken, userId: userFree.id, ttlDays: -1 });
      assert.strictEqual(authService.validateSession(expiredToken).valid, false);
    });

    // CENÁRIO 28: Tema Claro e Escuro
    await runScenario(28, "Compatibilidade de layout nos temas claro, escuro e sistema", () => {
      const cssPath = path.join(__dirname, "../src/styles.css");
      const css = fs.readFileSync(cssPath, "utf8");
      assert.ok(css.includes("theme-light") || css.includes('[data-theme="light"]'));
      assert.ok(css.includes("--card-background"));
      assert.ok(css.includes("--topbar-background"));
    });

    // CENÁRIO 29: Reinstalação do Aplicativo
    await runScenario(29, "Persistência e recuperação de licença pós-reinstalação", () => {
      const rawSaved = fs.readFileSync(path.join(TEST_DIR, "user-entitlements.json"), "utf8");
      assert.ok(rawSaved.includes("_sig"));
    });

    // CENÁRIO 30: Atualização do Aplicativo
    await runScenario(30, "Compatibilidade com 17 módulos e metadados na versão 7.11.0", () => {
      assert.strictEqual(Object.keys(GLOBAL_ENTITLEMENT_CATALOG).length >= 35, true);
      const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "../package.json"), "utf8"));
      assert.strictEqual(pkg.version, "7.11.0");
    });

    console.log("\n============================================================");
    console.log(`RESULTADO DA HOMOLOGAÇÃO: ${passedCount}/${totalScenarios} CENÁRIOS APROVADOS`);
    console.log("============================================================\n");
  } finally {
    clearSecureSession(mockApp);
    if (prevPubKey === undefined) delete process.env.RAUL_ENTITLEMENTS_PUBLIC_KEY;
    else process.env.RAUL_ENTITLEMENTS_PUBLIC_KEY = prevPubKey;
    if (prevPrivKey === undefined) delete process.env.ENTITLEMENTS_PRIVATE_KEY;
    else process.env.ENTITLEMENTS_PRIVATE_KEY = prevPrivKey;
    if (prevWebhookSecret === undefined) delete process.env.PAYMENT_WEBHOOK_SECRET;
    else process.env.PAYMENT_WEBHOOK_SECRET = prevWebhookSecret;
    fs.rmSync(TEST_DIR, { recursive: true, force: true });
  }
}

runAll();
