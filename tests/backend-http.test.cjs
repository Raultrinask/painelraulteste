const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");

const { Database } = require("../backend/src/db/database.js");
const { startServer } = require("../backend/src/server.js");
const { CommunityService, SUPREMACY_GUILD_ID, FEEDBACK_CHANNEL_ID } = require("../backend/src/services/communityService.js");
const {
  verifyPayloadSignature,
  saveVerifiedEntitlements,
  checkEntitlement,
} = require("../src/electron/handlers/entitlements.cjs");
const { saveSecureSession, clearSecureSession } = require("../src/electron/handlers/authDesktop.cjs");
const { isCommunityUnlocked } = require("../src/electron/handlers/communityUnlock.cjs");

const WEBHOOK_SECRET = "http-test-webhook-secret-2026";

function signHmac(rawString) {
  return crypto.createHmac("sha256", WEBHOOK_SECRET).update(Buffer.from(rawString, "utf8")).digest("hex");
}

function sha256Base64Url(input) {
  return crypto
    .createHash("sha256")
    .update(input, "utf8")
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=/g, "");
}

test("Backend HTTP hardened: HMAC rawBody, auth obrigatória, PKCE S256, 413 e headers", async (t) => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "raul-backend-http-"));
  const db = new Database(path.join(tmpDir, "db.json"));

  const server = await startServer(0, db, {
    host: "127.0.0.1",
    disableRateLimit: true,
    privateKeyPem: privateKey,
    webhookSecret: WEBHOOK_SECRET,
    discordVerifier: async ({ feedbackContent }) => ({
      checked: true,
      valid: true,
      content: feedbackContent,
    }),
  });

  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // 1. /health + security headers
  const healthRes = await fetch(`${baseUrl}/health`);
  assert.equal(healthRes.status, 200);
  assert.equal(healthRes.headers.get("x-content-type-options"), "nosniff");
  assert.equal(healthRes.headers.get("x-frame-options"), "DENY");
  assert.equal(healthRes.headers.get("cache-control"), "no-store");

  // Cria usuário e sessão para testes autenticados
  const user = db.createUser({ username: "HttpUser", email: "http@raul.com", plan: "FREE" });
  const sessionToken = "sess_http_test_token_12345";
  db.createSession({ token: sessionToken, userId: user.id });

  // 2. Endpoints autenticados rejeitam requisições sem Bearer válido
  const unauthConfirm = await fetch(`${baseUrl}/api/auth/device-confirm`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: "ABC" }),
  });
  assert.equal(unauthConfirm.status, 401);

  const unauthFeedback = await fetch(`${baseUrl}/api/community/verify-feedback`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messageId: "m1" }),
  });
  assert.equal(unauthFeedback.status, 401);

  // 3. Webhooks rejeitam HMAC ausente ou inválido e aceitam HMAC válido sobre bytes exatos
  const hookBodyStr = JSON.stringify({
    transactionId: "tx_http_001",
    userId: user.id,
    eventStatus: "COMPLETED",
    amountCents: 4990,
  });

  const beforeRejectedWebhook = fs.readFileSync(db.dbPath);
  const beforeAuditCount = db.data.audit_logs.length;
  let rejectedWrites = 0;
  const originalSave = db.save;
  db.save = function (...args) { rejectedWrites++; return originalSave.apply(this, args); };

  const missingSig = await fetch(`${baseUrl}/api/webhooks/payment`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: hookBodyStr,
  });
  assert.equal(missingSig.status, 401);

  const badSig = await fetch(`${baseUrl}/api/webhooks/payment`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Signature": "deadbeef" },
    body: hookBodyStr,
  });
  assert.equal(badSig.status, 401);
  assert.equal(rejectedWrites, 0, "rejected requests must not persist");
  assert.equal(db.data.audit_logs.length, beforeAuditCount);
  assert.deepEqual(fs.readFileSync(db.dbPath), beforeRejectedWebhook);
  assert.equal(db.getUserById(user.id).plan, "FREE");
  db.save = originalSave;

  const okHook = await fetch(`${baseUrl}/api/webhooks/payment`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Signature": signHmac(hookBodyStr) },
    body: hookBodyStr,
  });
  assert.equal(okHook.status, 200);
  assert.equal(db.getUserById(user.id).plan, "VIP");

  // 4. Device code + PKCE S256 + single-use + assinatura Ed25519 verificável
  const verifier = "pkce_verifier_secret_string_for_test_only_0123456789";
  const challenge = sha256Base64Url(verifier);
  const dcRes = await fetch(`${baseUrl}/api/auth/device-code`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ deviceName: "TestPC", codeChallenge: challenge }),
  }).then((r) => r.json());
  assert.equal(dcRes.ok, true);
  assert.ok(dcRes.deepLink.startsWith("rauloptimizer://auth?code="));

  const confirmRes = await fetch(`${baseUrl}/api/auth/device-confirm`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionToken}` },
    body: JSON.stringify({ code: dcRes.code }),
  });
  assert.equal(confirmRes.status, 200);

  const badPkce = await fetch(`${baseUrl}/api/auth/device-poll`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: dcRes.code, code_verifier: "wrong_verifier" }),
  });
  assert.equal(badPkce.status, 403);

  const goodPoll = await fetch(`${baseUrl}/api/auth/device-poll`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: dcRes.code, code_verifier: verifier }),
  }).then((r) => r.json());
  assert.equal(goodPoll.status, "AUTHORIZED");
  assert.ok(goodPoll.signedEntitlements);
  assert.equal(verifyPayloadSignature(goodPoll.signedEntitlements, publicKey), true);

  // Replay do device code após coleta deve retornar USED
  const replayPoll = await fetch(`${baseUrl}/api/auth/device-poll`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: dcRes.code, code_verifier: verifier }),
  }).then((r) => r.json());
  assert.equal(replayPoll.status, "USED");

  // 5. Rejeição HTTP 413 explícita; não capturar e ignorar falhas da asserção.
  const bigRes = await fetch(`${baseUrl}/api/auth/device-code`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pad: "x".repeat(17 * 1024) }),
  });
  assert.equal(bigRes.status, 413);

  // 6. CommunityService sem DISCORD_BOT_TOKEN grava PENDING sem autoaprovar
  const prevBot = process.env.DISCORD_BOT_TOKEN;
  delete process.env.DISCORD_BOT_TOKEN;
  try {
    const prodCommunity = new CommunityService(db);
    const pendingUser = db.createUser({ username: "PendingUser", plan: "FREE" });
    const pendingRes = await prodCommunity.verifyFeedbackSubmission({
      userId: pendingUser.id,
      discordId: "555111222333",
      guildId: SUPREMACY_GUILD_ID,
      channelId: FEEDBACK_CHANNEL_ID,
      messageId: "msg_pending_999",
      feedbackContent: "Feedback legítimo aguardando revisão sem bot token configurado.",
    });
    assert.equal(pendingRes.pending, true);
    assert.equal(prodCommunity.isUserUnlocked(pendingUser.id), false);
  } finally {
    if (prevBot !== undefined) process.env.DISCORD_BOT_TOKEN = prevBot;
  }
});

test("Fluxo navegador Discord OAuth2: guia sem credenciais, start, callback e PKCE device-poll", async (t) => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "raul-oauth-http-"));
  const db = new Database(path.join(tmpDir, "db.json"));

  // 1. Sem credenciais Discord: /auth/desktop-authorize exibe guia PT-BR
  const serverUnconfigured = await startServer(0, db, {
    host: "127.0.0.1",
    loadEnv: false,
    disableRateLimit: true,
    privateKeyPem: privateKey,
    webhookSecret: WEBHOOK_SECRET,
    discordClientId: "",
    discordClientSecret: "",
  });

  // 2. Com credenciais Discord e verifier injetado: fluxo completo até device-poll
  const serverConfigured = await startServer(0, db, {
    host: "127.0.0.1",
    loadEnv: false,
    disableRateLimit: true,
    privateKeyPem: privateKey,
    webhookSecret: WEBHOOK_SECRET,
    discordClientId: "123456789012345678",
    discordClientSecret: "secret_test_discord_oauth",
    discordOAuthVerifier: async ({ code }) => {
      assert.equal(code, "fake_discord_code");
      return {
        discordId: "998877665544332211",
        username: "raul_discord",
        discriminator: "0",
        globalName: "Raul Discord",
        avatar: "abc123avatar",
        email: "raul@discord.test",
      };
    },
  });

  t.after(async () => {
    await new Promise((resolve) => serverUnconfigured.close(resolve));
    await new Promise((resolve) => serverConfigured.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const unconfUrl = `http://127.0.0.1:${serverUnconfigured.address().port}`;
  const verifier = "pkce_oauth_flow_verifier_123456_0123456789abcdef";
  const challenge = sha256Base64Url(verifier);

  const guideRes = await fetch(
    `${unconfUrl}/auth/desktop-authorize?state=st123&code_challenge=${encodeURIComponent(challenge)}&code_challenge_method=S256&port=54321&machine_name=PC-TEST`
  );
  assert.equal(guideRes.status, 200);
  const guideHtml = await guideRes.text();
  assert.ok(guideHtml.includes("backend/.env"));
  assert.ok(guideHtml.includes("/auth/discord/callback"));

  const confUrl = `http://127.0.0.1:${serverConfigured.address().port}`;
  const dcRes = await fetch(`${confUrl}/api/auth/device-code`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      deviceName: "PC-TEST",
      machineGuid: "hwid-123",
      codeChallenge: challenge,
      state: "desktop_state_abc",
      redirectPort: 54321,
    }),
  }).then((r) => r.json());
  assert.equal(dcRes.ok, true);

  const authPage = await fetch(`${confUrl}/auth/desktop-authorize?code=${encodeURIComponent(dcRes.code)}`);
  assert.equal(authPage.status, 200);
  const authHtml = await authPage.text();
  assert.ok(authHtml.includes(`/auth/discord/start?code=${encodeURIComponent(dcRes.code)}`));

  const startRes = await fetch(`${confUrl}/auth/discord/start?code=${encodeURIComponent(dcRes.code)}`, {
    redirect: "manual",
  });
  assert.equal(startRes.status, 302);
  const location = startRes.headers.get("location");
  assert.ok(location && location.startsWith("https://discord.com/api/oauth2/authorize?"));
  const discordAuthUrl = new URL(location);
  const oauthState = discordAuthUrl.searchParams.get("state");
  assert.equal(discordAuthUrl.searchParams.get("client_id"), "123456789012345678");
  assert.ok(oauthState);

  const callbackRes = await fetch(
    `${confUrl}/auth/discord/callback?code=fake_discord_code&state=${encodeURIComponent(oauthState)}`,
    { redirect: "manual" }
  );
  assert.equal(callbackRes.status, 302);
  const loopbackLoc = callbackRes.headers.get("location");
  assert.ok(loopbackLoc);
  const loopbackUrl = new URL(loopbackLoc);
  assert.equal(loopbackUrl.origin, "http://127.0.0.1:54321");
  assert.equal(loopbackUrl.pathname, "/callback");
  const callbackCode = loopbackUrl.searchParams.get("code");
  assert.match(callbackCode, /^[a-f0-9]{64}$/);
  assert.notEqual(callbackCode, dcRes.code);
  for (const route of ["device-poll", "pull-latest"]) {
    const stale = await fetch(confUrl + "/api/auth/" + route, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: dcRes.code, code_verifier: verifier }),
    }).then((r) => r.json());
    assert.equal(stale.sessionToken, undefined);
    assert.notEqual(stale.status, "AUTHORIZED");
  }
  assert.equal(loopbackUrl.searchParams.get("state"), "desktop_state_abc");

  // Replay do mesmo OAuth state deve ser rejeitado com 400
  const replayCallback = await fetch(
    `${confUrl}/auth/discord/callback?code=fake_discord_code&state=${encodeURIComponent(oauthState)}`,
    { redirect: "manual" }
  );
  assert.equal(replayCallback.status, 400);

  // Device poll troca pelo token final e entitlements Ed25519
  const pollRes = await fetch(`${confUrl}/api/auth/device-poll`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: callbackCode, code_verifier: verifier }),
  }).then((r) => r.json());
  assert.equal(pollRes.status, "AUTHORIZED");
  assert.ok(pollRes.sessionToken);
  assert.equal(pollRes.user.username, "Raul Discord");
  assert.ok(pollRes.user.avatarUrl && pollRes.user.avatarUrl.includes("cdn.discordapp.com/avatars/998877665544332211/"));
  assert.equal(verifyPayloadSignature(pollRes.signedEntitlements, publicKey), true);
});

test("Site Admin <-> Painel: conceder/revogar VIP e destravar/bloquear BIOS & RAM com Ed25519", async (t) => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });

  const ADMIN_KEY = "test_admin_key_super_secret_123456";
  const prevPubKey = process.env.RAUL_ENTITLEMENTS_PUBLIC_KEY;
  process.env.RAUL_ENTITLEMENTS_PUBLIC_KEY = publicKey;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "raul-admin-sync-"));
  const mockApp = { getPath: () => tmpDir };
  const db = new Database(path.join(tmpDir, "db.json"));

  const serverNoAdminKey = await startServer(0, db, {
    host: "127.0.0.1",
    loadEnv: false,
    disableRateLimit: true,
    privateKeyPem: privateKey,
    webhookSecret: WEBHOOK_SECRET,
    adminApiKey: "",
  });

  const server = await startServer(0, db, {
    host: "127.0.0.1",
    loadEnv: false,
    disableRateLimit: true,
    privateKeyPem: privateKey,
    webhookSecret: WEBHOOK_SECRET,
    adminApiKey: ADMIN_KEY,
  });

  t.after(async () => {
    clearSecureSession(mockApp);
    if (prevPubKey === undefined) delete process.env.RAUL_ENTITLEMENTS_PUBLIC_KEY;
    else process.env.RAUL_ENTITLEMENTS_PUBLIC_KEY = prevPubKey;
    await new Promise((resolve) => serverNoAdminKey.close(resolve));
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const noAdminUrl = `http://127.0.0.1:${serverNoAdminKey.address().port}`;
  const unconfAdmin = await fetch(`${noAdminUrl}/api/admin/users`);
  assert.equal(unconfAdmin.status, 503);

  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  // 1. GET / e GET /admin retornam HTML válido
  const homeHtmlRes = await fetch(`${baseUrl}/`);
  assert.equal(homeHtmlRes.status, 200);
  assert.ok((homeHtmlRes.headers.get("content-type") || "").includes("text/html"));

  const adminHtmlRes = await fetch(`${baseUrl}/admin`);
  assert.equal(adminHtmlRes.status, 200);
  assert.ok((await adminHtmlRes.text()).includes("Administração — Raul Otimização"));

  // 2. Rotas administrativas bloqueiam chave ausente ou inválida (401)
  assert.equal((await fetch(`${baseUrl}/api/admin/users`)).status, 401);
  assert.equal(
    (await fetch(`${baseUrl}/api/admin/users`, { headers: { "X-Admin-Key": "wrong_key" } })).status,
    401
  );

  // 3. Cria usuário e sessão desktop
  const createRes = await fetch(`${baseUrl}/api/admin/users/create`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Admin-Key": ADMIN_KEY },
    body: JSON.stringify({ username: "RaulSyncUser", email: "sync@raul.test", plan: "FREE" }),
  });
  assert.equal(createRes.status, 201);
  const created = (await createRes.json()).user;
  const sessionToken = "sess_sync_user_token_999";
  db.createSession({ token: sessionToken, userId: created.id });

  // 4. Admin concede VIP -> Painel sincroniza verify-session e libera VIP
  const vipGrant = await fetch(`${baseUrl}/api/admin/users/plan`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Admin-Key": ADMIN_KEY },
    body: JSON.stringify({ userId: created.id, plan: "VIP" }),
  }).then((r) => r.json());
  assert.equal(vipGrant.ok, true);
  assert.equal(vipGrant.user.plan, "VIP");

  const syncVip = await fetch(`${baseUrl}/api/auth/verify-session`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionToken}` },
    body: JSON.stringify({}),
  }).then((r) => r.json());
  assert.equal(syncVip.ok, true);
  assert.equal(syncVip.user.plan, "VIP");
  saveSecureSession(mockApp, { sessionToken, user: { id: syncVip.signedEntitlements.userId } });
  assert.equal(saveVerifiedEntitlements(syncVip.signedEntitlements, mockApp, publicKey).ok, true);
  assert.equal(checkEntitlement("cleanup.deep_scan", mockApp, publicKey).allowed, true);
  assert.equal(isCommunityUnlocked(mockApp), false);

  // 5. Admin destrava BIOS & RAM -> Painel sincroniza verify-session e destrava BIOS imediatamente
  const unlockRes = await fetch(`${baseUrl}/api/admin/users/community-unlock`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Admin-Key": ADMIN_KEY },
    body: JSON.stringify({ userId: created.id, unlocked: true }),
  }).then((r) => r.json());
  assert.equal(unlockRes.ok, true);
  assert.equal(unlockRes.hasCommunityUnlock, true);

  const syncBios = await fetch(`${baseUrl}/api/auth/verify-session`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionToken}` },
    body: JSON.stringify({}),
  }).then((r) => r.json());
  assert.equal(saveVerifiedEntitlements(syncBios.signedEntitlements, mockApp, publicKey).ok, true);
  assert.equal(checkEntitlement("community.hardware_bios", mockApp, publicKey).allowed, true);
  assert.equal(checkEntitlement("community.memory_ram", mockApp, publicKey).allowed, true);
  assert.equal(isCommunityUnlocked(mockApp), true);

  // 6. Admin remove VIP e bloqueia BIOS & RAM -> Painel revoga imediatamente
  await fetch(`${baseUrl}/api/admin/users/plan`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Admin-Key": ADMIN_KEY },
    body: JSON.stringify({ userId: created.id, plan: "FREE" }),
  });
  await fetch(`${baseUrl}/api/admin/users/community-unlock`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Admin-Key": ADMIN_KEY },
    body: JSON.stringify({ userId: created.id, unlocked: false }),
  });

  const syncRevoked = await fetch(`${baseUrl}/api/auth/verify-session`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionToken}` },
    body: JSON.stringify({}),
  }).then((r) => r.json());
  assert.equal(syncRevoked.user.plan, "FREE");
  assert.equal(saveVerifiedEntitlements(syncRevoked.signedEntitlements, mockApp, publicKey).ok, true);
  assert.equal(checkEntitlement("cleanup.deep_scan", mockApp, publicKey).allowed, false);
  assert.equal(checkEntitlement("community.hardware_bios", mockApp, publicKey).allowed, false);
  assert.equal(isCommunityUnlocked(mockApp), false);
});

test("Hardening backend: guest matrix sem assinatura, sessão sem fallback de hash, IDOR Discord e webhook state-machine", async (t) => {
  const { privateKey } = crypto.generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "raul-hardening-http-"));
  const dbPath = path.join(tmpDir, "db.json");
  const db = new Database(dbPath);
  const server = await startServer(0, db, {
    host: "127.0.0.1",
    loadEnv: false,
    disableRateLimit: true,
    privateKeyPem: privateKey,
    webhookSecret: WEBHOOK_SECRET,
    discordVerifier: async ({ feedbackContent }) => ({
      checked: true,
      valid: true,
      content: feedbackContent,
    }),
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // 1. GET /api/entitlements/matrix sem Bearer retorna signedEntitlements: null
  const guestMatrix = await fetch(`${baseUrl}/api/entitlements/matrix`).then((r) => r.json());
  assert.equal(guestMatrix.ok, true);
  assert.equal(guestMatrix.signedEntitlements, null);

  // 2. database.json nunca grava session_token em texto claro e getSession(tokenHash) retorna null
  const userA = db.createUser({ username: "UserA", plan: "FREE" });
  const dc = db.createDeviceAuthorization({ device_name: "PC-A" });
  const authRes = db.authorizeDevice(dc.code, userA.id);
  assert.equal(authRes.ok, true);
  const diskRaw = fs.readFileSync(dbPath, "utf8");
  assert.equal(diskRaw.includes(authRes.sessionToken), false);
  const tokenHash = crypto.createHash("sha256").update(authRes.sessionToken, "utf8").digest("hex");
  assert.equal(db.getSession(tokenHash), null);
  assert.ok(db.getSession(authRes.sessionToken));

  // 3. /api/community/verify-feedback exige Discord vinculado e bloqueia spoofing de outro discordId (IDOR)
  const noDiscordRes = await fetch(`${baseUrl}/api/community/verify-feedback`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${authRes.sessionToken}` },
    body: JSON.stringify({
      discordId: "999000111222",
      guildId: SUPREMACY_GUILD_ID,
      channelId: FEEDBACK_CHANNEL_ID,
      messageId: "msg_idor_1",
      feedbackContent: "Tentando usar discordId sem vínculo na conta.",
    }),
  });
  assert.equal(noDiscordRes.status, 400);

  db.linkDiscordAccount({ discord_id: "111222333444", user_id: userA.id, username: "usera_disc" });
  const spoofRes = await fetch(`${baseUrl}/api/community/verify-feedback`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${authRes.sessionToken}` },
    body: JSON.stringify({
      discordId: "999000111222",
      guildId: SUPREMACY_GUILD_ID,
      channelId: FEEDBACK_CHANNEL_ID,
      messageId: "msg_idor_2",
      feedbackContent: "Tentando forjar outro discordId autenticado.",
    }),
  });
  assert.equal(spoofRes.status, 403);

  const okFbRes = await fetch(`${baseUrl}/api/community/verify-feedback`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${authRes.sessionToken}` },
    body: JSON.stringify({
      guildId: SUPREMACY_GUILD_ID,
      channelId: FEEDBACK_CHANNEL_ID,
      messageId: "msg_valid_3",
      feedbackContent: "Feedback legítimo derivado do Discord vinculado na sessão.",
    }),
  });
  assert.equal(okFbRes.status, 200);

  // 4. Hardening de webhook: status inválido (400), usuário inexistente (404), regressão de REFUNDED (409), replay expirado (400)
  const postHook = (payload, extraHeaders = {}) => {
    const raw = JSON.stringify(payload);
    return fetch(`${baseUrl}/api/webhooks/payment`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Signature": signHmac(raw),
        ...extraHeaders,
      },
      body: raw,
    });
  };

  assert.equal(
    (await postHook({ transactionId: "tx_bad_st", userId: userA.id, eventStatus: "BOGUS" })).status,
    400
  );
  assert.equal(
    (await postHook({ transactionId: "tx_no_usr", userId: "usr_inexistente", eventStatus: "COMPLETED" })).status,
    404
  );
  assert.equal(
    (await postHook({ transactionId: "tx_old_ts", userId: userA.id, eventStatus: "COMPLETED" }, { "X-Webhook-Timestamp": String(Math.floor(Date.now() / 1000) - 600) })).status,
    400
  );

  assert.equal(
    (await postHook({ transactionId: "tx_state_1", userId: userA.id, eventStatus: "COMPLETED" })).status,
    200
  );
  db.updateUserPlan(userA.id, "FREE", "ADMIN_REVOKED");
  for (const eventStatus of ["PENDING", "FAILED"]) {
    assert.equal((await postHook({ transactionId: "tx_state_1", userId: userA.id, eventStatus })).status, 409);
  }
  assert.equal((await postHook({ transactionId: "tx_state_1", userId: userA.id, eventStatus: "COMPLETED" })).status, 200);
  assert.equal(db.getUserById(userA.id).plan, "FREE");
  assert.equal((await postHook({ transactionId: "tx_stale", userId: userA.id, eventStatus: "COMPLETED",
    timestamp: Date.now() - 600000 }, { "X-Webhook-Timestamp": String(Date.now()) })).status, 400);
  assert.equal(
    (await postHook({ transactionId: "tx_state_1", userId: userA.id, eventStatus: "REFUNDED" })).status,
    200
  );
  assert.equal(
    (await postHook({ transactionId: "tx_state_1", userId: userA.id, eventStatus: "COMPLETED" })).status,
    409
  );
  assert.equal(db.getUserById(userA.id).plan, "FREE");
});

test("Webhook sem configuração ou assinatura válida não altera o banco", async (t) => {
  const { PaymentService } = require("../backend/src/services/paymentService.js");
  const previousSecret = process.env.PAYMENT_WEBHOOK_SECRET;
  delete process.env.PAYMENT_WEBHOOK_SECRET;
  t.after(() => {
    if (previousSecret === undefined) delete process.env.PAYMENT_WEBHOOK_SECRET;
    else process.env.PAYMENT_WEBHOOK_SECRET = previousSecret;
  });
  // Qualquer acesso ao banco é uma falha neste caminho.
  const db = new Proxy({}, {
    get(_target, key) { assert.fail("unexpected database access: " + String(key)); },
  });
  const body = Buffer.from(JSON.stringify({ transactionId: "tx_test", userId: "test_user" }));
  const common = { transactionId: "tx_test", userId: "test_user", rawBody: body };
  const unconfigured = new PaymentService(db);
  assert.equal((await unconfigured.processWebhookEvent(common)).code, "WEBHOOK_SECRET_NOT_CONFIGURED");
  const service = new PaymentService(db, { webhookSecret: WEBHOOK_SECRET });
  for (const signature of [null, "invalid", "0".repeat(64), ["0".repeat(64)]]) {
    const result = await service.processWebhookEvent({ ...common, signature });
    assert.equal(result.ok, false);
    assert.equal(result.code, "INVALID_SIGNATURE");
  }
  const valid = crypto.createHmac("sha256", WEBHOOK_SECRET).update(body).digest("hex");
  assert.equal(service.verifySignature(body, valid), true);
  assert.equal(service.verifySignature(body, "sha256=" + valid), true);
  assert.equal(service.verifySignature(Buffer.concat([body, Buffer.from(" ")]), valid), false);
});

test("PKCE S256 obrigatório: valida entradas antes de criar pareamento e rejeita registros antigos sem desafio", async (t) => {
  const { AuthService, computeS256Challenge } = require("../backend/src/services/authService.js");
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "raul-pkce-"));
  const db = new Database(path.join(tmpDir, "db.json"));
  const auth = new AuthService(db);
  const server = await startServer(0, db, { host: "127.0.0.1", loadEnv: false, disableRateLimit: true });
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
  const verifier = "test_verifier_" + "a".repeat(50);
  const challenge = computeS256Challenge(verifier);
  const url = "http://127.0.0.1:" + server.address().port + "/api/auth/device-code";
  const post = body => fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const before = Object.keys(db.data.device_authorizations).length;
  for (const body of [
    {}, { codeChallenge: "invalid" }, { codeChallenge: 123 },
    { codeChallenge: challenge + "=" }, { codeChallenge: challenge, deviceName: "x".repeat(129) },
    { codeChallenge: challenge, machineGuid: {} }, { codeChallenge: challenge, state: "x".repeat(129) },
    { codeChallenge: challenge, redirectPort: 80 },
  ]) {
    const response = await post(body);
    assert.equal(response.status, 400, JSON.stringify(body));
  }
  assert.equal(Object.keys(db.data.device_authorizations).length, before);
  const user = db.createUser({ username: "pkce-test" });
  const legacy = db.createDeviceAuthorization({ device_name: "Legacy" });
  assert.equal(auth.confirmDeviceCode(legacy.code, user.id).ok, false);
  // Mesmo que um registro antigo já esteja autorizado, jamais emitir seu token.
  assert.equal(db.authorizeDevice(legacy.code, user.id).ok, true);
  const denied = auth.pollDeviceCode(legacy.code, verifier);
  assert.equal(denied.status, "INVALID_PKCE");
  assert.equal(denied.sessionToken, undefined);
  const response = await post({ deviceName: "Test-PC", machineGuid: "test-machine", state: "test_state", redirectPort: 54321, codeChallenge: challenge });
  assert.equal(response.status, 200);
  const { code } = await response.json();
  assert.equal(auth.confirmDeviceCode(code, user.id).ok, true);
  for (const invalid of [undefined, "short", "b".repeat(64), {}, "a".repeat(129)]) {
    const rejected = auth.pollDeviceCode(code, invalid);
    assert.equal(rejected.status, "INVALID_PKCE");
    assert.equal(rejected.sessionToken, undefined);
  }
  const authorized = auth.pollDeviceCode(code, verifier);
  assert.equal(authorized.status, "AUTHORIZED");
  assert.ok(authorized.sessionToken);
  assert.equal(authorized.user.id, user.id);
  assert.equal(auth.pollDeviceCode(code, verifier).status, "USED");
});

test("Pareamento anônimo não grava banco, tem capacidade limitada e expira", async (t) => {
  const { AuthService, computeS256Challenge } = require("../backend/src/services/authService.js");
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "raul-device-cap-"));
  const db = new Database(path.join(tmpDir, "db.json"));
  const auth = new AuthService(db);
  const server = await startServer(0, db, { host: "127.0.0.1", loadEnv: false, disableRateLimit: true });
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
  const before = fs.readFileSync(db.dbPath);
  let writes = 0;
  const save = db.save.bind(db);
  db.save = (...args) => { writes++; return save(...args); };
  const verifier = "a".repeat(64);
  const codeChallenge = computeS256Challenge(verifier);
  const first = auth.requestDeviceCode({ deviceName: "test", codeChallenge });
  assert.equal(db.getDeviceAuthorization(first.code).status, "PENDING");
  assert.equal(new Database(db.dbPath).getDeviceAuthorization(first.code), null);
  for (let i = 0; i < 999; i++) {
    const code = "fixture_" + i;
    db.data.device_authorizations[code] = { code, status: i ? "PENDING" : "AUTHORIZED",
      created_at: new Date(Date.now() + i + 1).toISOString(), expires_at: new Date(Date.now() + 60000).toISOString() };
  }
  const url = "http://127.0.0.1:" + server.address().port + "/api/auth/device-code";
  const full = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ codeChallenge }) });
  assert.equal(full.status, 200);
  const next = await full.json();
  assert.equal(db.getDeviceAuthorization(next.code).status, "PENDING");
  assert.equal(db.getDeviceAuthorization(first.code), null);
  assert.equal(db.getDeviceAuthorization("fixture_0").status, "AUTHORIZED");
  assert.equal(Object.keys(db.data.device_authorizations).length, 1000);
  db.data.device_authorizations[next.code].expires_at = new Date(0).toISOString();
  assert.equal(db.getDeviceAuthorization(next.code).status, "EXPIRED");
  assert.equal(writes, 0);
  assert.deepEqual(fs.readFileSync(db.dbPath), before);
});

test("Limite de corpo de autenticação rejeita HTTP com e sem Content-Length", async (t) => {
  const http = require("node:http");
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "raul-body-cap-"));
  const db = new Database(path.join(tmpDir, "db.json"));
  const server = await startServer(0, db, { host: "127.0.0.1", loadEnv: false, disableRateLimit: true });
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
  const request = (chunked, endpoint, bytes) => new Promise((resolve, reject) => {
    const body = JSON.stringify({ pad: "x".repeat(bytes) });
    const headers = { "Content-Type": "application/json" };
    if (chunked) headers["Transfer-Encoding"] = "chunked";
    else headers["Content-Length"] = Buffer.byteLength(body);
    const req = http.request({ hostname: "127.0.0.1", port: server.address().port, path: endpoint, method: "POST", headers }, res => {
      res.resume();
      res.on("end", () => resolve(res.statusCode));
    });
    req.on("error", reject);
    req.setTimeout(5000, () => req.destroy(new Error("timeout")));
    // For an oversized declared Content-Length, require rejection before uploading
    // any body. This avoids a TCP reset racing the response on Windows.
    // Chunked requests still send actual bytes and exercise the streaming limit.
    if (chunked) req.end(body);
    else req.end();
  });
  for (const chunked of [false, true]) {
    assert.equal(await request(chunked, "/api/auth/device-code", 17 * 1024), 413);
  }
  assert.equal(await request(false, "/api/webhooks/payment", 2 * 1024 * 1024 + 100), 413);
  assert.equal(Object.keys(db.data.device_authorizations).length, 0);
});

test("segredo de exemplo nunca habilita webhooks de pagamento", () => {
  const { PaymentService, getWebhookSecret } = require("../backend/src/services/paymentService.js");
  const example = "substitua_pelo_segredo_hmac_do_gateway";
  assert.equal(getWebhookSecret(" " + example + " "), null);
  assert.equal(new PaymentService({}, { webhookSecret: example }).webhookSecret, null);
  assert.equal(getWebhookSecret(WEBHOOK_SECRET), WEBHOOK_SECRET);
});

test("limites isolam pareamentos por origem e sessões por conta", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "raul-quota-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const db = new Database(path.join(dir, "db.json"));
  for (let i = 0; i < 10; i++) db.createDeviceAuthorization({ clientIp: "192.0.2.1" });
  assert.throws(() => db.createDeviceAuthorization({ clientIp: "192.0.2.1" }), { code: "PAIRING_LIMIT" });
  assert.ok(db.createDeviceAuthorization({ clientIp: "192.0.2.2" }).code);
  db.createSession({ token: "other", userId: "b", persist: false });
  for (let i = 0; i < 34; i++) db.createSession({ token: "test-" + i, userId: "a", persist: false });
  assert.equal(Object.keys(db.data.user_sessions).length, 33);
  assert.ok(db.getSession("other"));
  assert.ok(db.getSession("test-33"));
  assert.equal(db.getSession("test-0"), null);
});
