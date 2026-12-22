// ============================================================
// RAUL OTIMIZAÇÃO — DATABASE DRIVER & CAMADA DE PERSISTÊNCIA
// backend/src/db/database.js
//
// Melhorias de segurança e confiabilidade:
// - Tabelas protegidas contra prototype pollution (Object.create(null) + safeKey)
// - Tokens de sessão armazenados exclusivamente como hash SHA-256
// - Device codes com 8 bytes de entropia e uso único após coleta
// - Escrita atômica segura com limpeza de temporários órfãos
// - Cap de 5000 entradas em audit_logs
// ============================================================

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const MAX_AUDIT_LOGS = 5000;
const MAX_DEVICE_AUTHORIZATIONS = 1000;

function isSafeKey(key) {
  return typeof key === "string" && key.length > 0 && !FORBIDDEN_KEYS.has(key);
}

function toSafeTable(obj) {
  const table = Object.create(null);
  if (obj && typeof obj === "object" && !Array.isArray(obj)) {
    for (const [k, v] of Object.entries(obj)) {
      if (isSafeKey(k)) {
        table[k] = v;
      }
    }
  }
  return table;
}

function hashSessionToken(token) {
  return crypto.createHash("sha256").update(String(token || ""), "utf8").digest("hex");
}

function sleepSync(ms) {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch (_) {
    const end = Date.now() + ms;
    while (Date.now() < end) {}
  }
}

class Database {
  constructor(dbPath) {
    this.dbPath = dbPath || process.env.DATABASE_PATH || path.join(__dirname, "../../data/database.json");
    this._pendingDeviceTokens = new Map();
    this.data = {
      users: Object.create(null),
      discord_accounts: Object.create(null),
      device_authorizations: Object.create(null),
      user_sessions: Object.create(null),
      purchases: Object.create(null),
      supremacy_feedbacks: Object.create(null),
      user_entitlements: Object.create(null),
      game_profiles: Object.create(null),
      audit_logs: [],
    };
    this.init();
  }

  pruneExpiredDeviceAuthorizations(now = Date.now()) {
    let changed = false;
    for (const [code, record] of Object.entries(this.data.device_authorizations)) {
      const expiresMs = record?.expires_at ? new Date(record.expires_at).getTime() : NaN;
      if (!record || !Number.isFinite(expiresMs) || expiresMs < now) {
        delete this.data.device_authorizations[code];
        if (this._pendingDeviceTokens) this._pendingDeviceTokens.delete(code);
        changed = true;
      }
    }

    return changed;
  }

  pruneExpiredRecords() {
    const now = Date.now();
    let changed = this.pruneExpiredDeviceAuthorizations(now);
    for (const [tokenKey, session] of Object.entries(this.data.user_sessions)) {
      const expiresMs = session?.expires_at ? new Date(session.expires_at).getTime() : NaN;
      if (!session || !Number.isFinite(expiresMs) || expiresMs < now) {
        delete this.data.user_sessions[tokenKey];
        changed = true;
      }
    }

    return changed;
  }

  init() {
    const dir = path.dirname(this.dbPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

    if (!fs.existsSync(this.dbPath)) {
      this.save();
      return;
    }

    let raw;
    try {
      raw = fs.readFileSync(this.dbPath, "utf8");
    } catch (err) {
      if (err && (err.code === "EBUSY" || err.code === "EPERM")) {
        throw err;
      }
      throw err;
    }

    if (!raw.trim()) {
      this.pruneExpiredRecords();
      this.save();
      return;
    }

    try {
      const parsed = JSON.parse(raw);
      this.data = {
        users: toSafeTable(parsed.users),
        discord_accounts: toSafeTable(parsed.discord_accounts),
        // Pending pairing and its one-time token belong to the same server process.
        // Old persisted pairing records are deliberately not restored after a restart.
        device_authorizations: Object.create(null),
        user_sessions: toSafeTable(parsed.user_sessions),
        purchases: toSafeTable(parsed.purchases),
        supremacy_feedbacks: toSafeTable(parsed.supremacy_feedbacks),
        user_entitlements: toSafeTable(parsed.user_entitlements),
        game_profiles: toSafeTable(parsed.game_profiles),
        audit_logs: Array.isArray(parsed.audit_logs) ? parsed.audit_logs.slice(-MAX_AUDIT_LOGS) : [],
      };
      if (this.pruneExpiredRecords()) {
        this.save();
      }
    } catch (err) {
      if (err instanceof SyntaxError) {
        const corruptPath = `${this.dbPath}.corrupt.${Date.now()}`;
        try {
          fs.renameSync(this.dbPath, corruptPath);
        } catch (renameErr) {
          if (renameErr && (renameErr.code === "EBUSY" || renameErr.code === "EPERM")) {
            throw renameErr;
          }
          try {
            fs.copyFileSync(this.dbPath, corruptPath);
          } catch (_) {}
        }
        console.warn("[Database] Arquivo corrompido movido para backup. Inicializando banco vazio:", err?.message);
        this.save();
        return;
      }
      if (err && (err.code === "EBUSY" || err.code === "EPERM")) {
        throw err;
      }
      console.warn("[Database] Inicializando banco vazio devido a:", err?.message);
      this.save();
    }
  }

  save(strict = false) {
    this.pruneExpiredRecords();
    const tempPath = `${this.dbPath}.tmp.${process.pid}.${crypto.randomBytes(4).toString("hex")}`;
    try {
      const dir = path.dirname(this.dbPath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const serializable = {
        users: { ...this.data.users },
        discord_accounts: { ...this.data.discord_accounts },
        device_authorizations: {},
        user_sessions: { ...this.data.user_sessions },
        purchases: { ...this.data.purchases },
        supremacy_feedbacks: { ...this.data.supremacy_feedbacks },
        user_entitlements: { ...this.data.user_entitlements },
        game_profiles: { ...this.data.game_profiles },
        audit_logs: this.data.audit_logs,
      };
      const content = JSON.stringify(serializable, null, 2);
      fs.writeFileSync(tempPath, content, "utf8");

      const maxAttempts = 4;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          fs.renameSync(tempPath, this.dbPath);
          break;
        } catch (err) {
          const isTransient = err && (err.code === "EPERM" || err.code === "EBUSY");
          if (!isTransient || attempt === maxAttempts) {
            throw err;
          }
          sleepSync(25 * attempt);
        }
      }
    } catch (err) {
      if (strict === true) throw err;
      console.error("[Database] Erro ao persistir dados:", err?.message || err);
    } finally {
      try {
        if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
      } catch (_) {}
    }
  }

  // --- LOG DE AUDITORIA ---
  logAudit(eventType, userId, details, ipAddress = "127.0.0.1", persist = true) {
    const lastId = this.data.audit_logs.length > 0 ? Number(this.data.audit_logs[this.data.audit_logs.length - 1].id || 0) : 0;
    const entry = {
      id: lastId + 1,
      event_type: eventType,
      user_id: userId,
      ip_address: ipAddress,
      details: typeof details === "object" ? JSON.stringify(details) : String(details),
      created_at: new Date().toISOString(),
    };
    this.data.audit_logs.push(entry);
    if (this.data.audit_logs.length > MAX_AUDIT_LOGS) {
      this.data.audit_logs = this.data.audit_logs.slice(-MAX_AUDIT_LOGS);
    }
    if (persist) this.save();
    return entry;
  }

  // --- USUÁRIOS ---
  createUser({ id, username, email = null, avatar_url = null, plan = "FREE" }) {
    const userId = id && isSafeKey(id) ? id : `usr_${crypto.randomBytes(8).toString("hex")}`;
    const now = new Date().toISOString();
    const user = {
      id: userId,
      username,
      email,
      avatar_url,
      plan: String(plan).toUpperCase() === "VIP" ? "VIP" : "FREE",
      vip_granted_at: String(plan).toUpperCase() === "VIP" ? now : null,
      created_at: now,
      updated_at: now,
    };
    this.data.users[userId] = user;
    this.save();
    return user;
  }

  getUserById(id) {
    if (!isSafeKey(id) || !Object.hasOwn(this.data.users, id)) return null;
    return this.data.users[id];
  }

  getUserByDiscordId(discordId) {
    if (!isSafeKey(discordId) || !Object.hasOwn(this.data.discord_accounts, discordId)) return null;
    const discordAccount = this.data.discord_accounts[discordId];
    return this.getUserById(discordAccount.user_id);
  }

  getDiscordAccountByUserId(userId) {
    if (!isSafeKey(userId)) return null;
    for (const acc of Object.values(this.data.discord_accounts)) {
      if (acc && acc.user_id === userId) return acc;
    }
    return null;
  }

  listUsers() {
    const result = [];
    for (const user of Object.values(this.data.users)) {
      if (!user || !user.id) continue;
      const discord = this.getDiscordAccountByUserId(user.id);
      const hasCommunityUnlock = Boolean(this.getFeedbackByUserId(user.id));
      result.push({
        id: user.id,
        username: user.username || "Usuário Raul",
        email: user.email || null,
        avatar_url: user.avatar_url || null,
        plan: user.plan === "VIP" ? "VIP" : "FREE",
        isVip: user.plan === "VIP",
        vip_granted_at: user.vip_granted_at || null,
        hasCommunityUnlock,
        discordId: discord?.discord_id || null,
        discordUsername: discord?.username || null,
        created_at: user.created_at || null,
        updated_at: user.updated_at || null,
      });
    }
    return result.sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
  }

  setCommunityUnlock(userId, unlocked, reason = "ADMIN_PANEL") {
    const user = this.getUserById(userId);
    if (!user) return null;

    const now = new Date().toISOString();
    if (unlocked) {
      if (!this.getFeedbackByUserId(userId)) {
        const discord = this.getDiscordAccountByUserId(userId);
        const id = `fb_admin_${crypto.randomBytes(6).toString("hex")}`;
        this.data.supremacy_feedbacks[id] = {
          id,
          user_id: userId,
          discord_id: discord?.discord_id || null,
          guild_id: "ADMIN",
          channel_id: "ADMIN",
          message_id: `site_unlock_${userId}_${Date.now()}`,
          feedback_text: String(reason || "ADMIN_PANEL"),
          status: "APPROVED",
          verified_at: now,
        };
      }
      this.grantEntitlement(userId, "community.memory_ram", "COMMUNITY_SUPREMACY", false);
      this.grantEntitlement(userId, "community.hardware_bios", "COMMUNITY_SUPREMACY", false);
      user.updated_at = now;
      this.logAudit("COMMUNITY_UNLOCK_GRANTED", userId, { reason }, "127.0.0.1", false);
    } else {
      for (const fb of Object.values(this.data.supremacy_feedbacks)) {
        if (fb && fb.user_id === userId && fb.status === "APPROVED") {
          fb.status = "REVOKED";
          fb.revoked_at = now;
        }
      }
      for (const ent of Object.values(this.data.user_entitlements)) {
        if (
          ent &&
          ent.user_id === userId &&
          (ent.entitlement_key === "community.memory_ram" || ent.entitlement_key === "community.hardware_bios")
        ) {
          ent.is_active = false;
        }
      }
      user.updated_at = now;
      this.logAudit("COMMUNITY_UNLOCK_REVOKED", userId, { reason }, "127.0.0.1", false);
    }

    this.save();
    return {
      user,
      hasCommunityUnlock: Boolean(this.getFeedbackByUserId(userId)),
    };
  }

  updateUserPlan(userId, newPlan, reason = "PURCHASE", persist = true) {
    const user = this.getUserById(userId);
    if (!user) return null;

    const cleanPlan = String(newPlan).toUpperCase() === "VIP" ? "VIP" : "FREE";
    const now = new Date().toISOString();
    user.plan = cleanPlan;
    user.updated_at = now;
    if (cleanPlan === "VIP") {
      user.vip_granted_at = user.vip_granted_at || now;
    } else {
      user.vip_granted_at = null;
    }

    this.logAudit(
      cleanPlan === "VIP" ? "VIP_GRANTED" : "VIP_REVOKED",
      userId,
      { reason, plan: cleanPlan },
      "127.0.0.1",
      false
    );

    if (persist) this.save();
    return user;
  }

  // --- CONTAS DISCORD ---
  linkDiscordAccount({
    discord_id,
    user_id,
    username,
    discriminator = "0",
    global_name = null,
    avatar = null,
  }) {
    if (!isSafeKey(discord_id)) throw new Error("discord_id inválido.");
    const record = {
      discord_id,
      user_id,
      username,
      discriminator,
      global_name: global_name || username,
      avatar,
      linked_at: new Date().toISOString(),
    };
    this.data.discord_accounts[discord_id] = record;
    this.logAudit("DISCORD_LINKED", user_id, { discord_id, username });
    this.save();
    return record;
  }

  getDiscordAccount(discordId) {
    if (!isSafeKey(discordId) || !Object.hasOwn(this.data.discord_accounts, discordId)) return null;
    return this.data.discord_accounts[discordId];
  }

  // --- DEVICE AUTHORIZATION (SSO & PAREAMENTO) ---
  createDeviceAuthorization({
    clientIp,
    device_name = "Desktop-PC",
    machine_guid = null,
    codeChallenge = null,
    state = null,
    redirectPort = null,
    ttlSeconds = 600,
  }) {
    this.pruneExpiredDeviceAuthorizations();
    if (clientIp && Object.values(this.data.device_authorizations)
      .filter(item => item.clientIp === clientIp && item.status === "PENDING").length >= 10) {
      throw Object.assign(new Error("Muitos logins pendentes. Aguarde antes de tentar novamente."), { code: "PAIRING_LIMIT" });
    }
    if (Object.keys(this.data.device_authorizations).length >= MAX_DEVICE_AUTHORIZATIONS) {
      // Recicle o pedido anônimo mais antigo sem interromper sessões já autorizadas.
      const entries = Object.values(this.data.device_authorizations);
      const discard = entries.find(item => item.status === "USED") ||
        entries.filter(item => item.status === "PENDING")
          .reduce((oldest, item) => !oldest || item.created_at < oldest.created_at ? item : oldest, null);
      if (!discard) {
        throw Object.assign(new Error("Muitos pareamentos em andamento. Tente novamente em instantes."), { code: "DEVICE_CAPACITY" });
      }
      delete this.data.device_authorizations[discard.code];
    }
    // Código de 16 caracteres hex (8 bytes = 64 bits de entropia)
    const code = crypto.randomBytes(8).toString("hex").toUpperCase();
    const now = Date.now();
    const parsedPort = Number(redirectPort);
    const record = {
      code,
      user_id: null,
      clientIp,
      device_name,
      machine_guid,
      code_challenge: codeChallenge || null,
      state: state || null,
      redirect_port: Number.isInteger(parsedPort) && parsedPort >= 1024 && parsedPort <= 65535 ? parsedPort : null,
      status: "PENDING",
      session_token: null,
      created_at: new Date(now).toISOString(),
      expires_at: new Date(now + ttlSeconds * 1000).toISOString(),
    };
    this.data.device_authorizations[code] = record;
    // No anonymous pairing request may rewrite the persistent database.
    return record;
  }

  getDeviceAuthorization(code) {
    if (!isSafeKey(code) || !Object.hasOwn(this.data.device_authorizations, code)) return null;
    const record = this.data.device_authorizations[code];
    if (record.status !== "USED" && new Date(record.expires_at).getTime() < Date.now()) {
      record.status = "EXPIRED";
      record.session_token = null;
      this._pendingDeviceTokens.delete(code);
    }
    return record;
  }

  getDeviceAuthorizationByState(state) {
    if (!state || typeof state !== "string") return null;
    for (const record of Object.values(this.data.device_authorizations)) {
      if (record && record.state === state) {
        return this.getDeviceAuthorization(record.code);
      }
    }
    return null;
  }

  authorizeDevice(code, userId, { rotateCode = false } = {}) {
    const user = this.getUserById(userId);
    if (!user) {
      return { ok: false, error: "Usuário não encontrado." };
    }
    const auth = this.getDeviceAuthorization(code);
    if (!auth || auth.status !== "PENDING") {
      return { ok: false, error: "Código inválido, expirado ou já utilizado." };
    }

    // O código público que iniciou o OAuth nunca pode resgatar a sessão.
    // Apenas o retorno local do navegador recebe o novo código, ainda sujeito ao PKCE.
    if (rotateCode) {
      delete this.data.device_authorizations[code];
      code = crypto.randomBytes(32).toString("hex");
      auth.code = code;
      this.data.device_authorizations[code] = auth;
    }

    const sessionToken = `sess_${crypto.randomBytes(32).toString("hex")}`;
    auth.user_id = userId;
    auth.status = "AUTHORIZED";
    auth.session_token = null;
    this._pendingDeviceTokens.set(code, sessionToken);

    this.createSession({
      token: sessionToken,
      userId,
      deviceId: auth.machine_guid || "desktop-device",
      persist: false,
    });

    this.logAudit("DEVICE_AUTHORIZED", userId, { codePrefix: code.slice(0, 4), device: auth.device_name }, "127.0.0.1", false);
    this.save();
    return { ok: true, sessionToken, code };
  }

  consumeAuthorizedDeviceCode(code) {
    const auth = this.getDeviceAuthorization(code);
    if (!auth) return null;
    const sessionToken = this._pendingDeviceTokens.get(code) || null;
    if (auth.status !== "AUTHORIZED" || !sessionToken) {
      return { status: auth.status, consumed: false };
    }
    this._pendingDeviceTokens.delete(code);
    const userId = auth.user_id;
    // Uso único: token nunca é persistido em texto claro no disco
    auth.status = "USED";
    auth.session_token = null;
    auth.consumed_at = new Date().toISOString();
    this.save();
    return { status: "AUTHORIZED", consumed: true, sessionToken, userId };
  }

  // --- SESSÕES DE USUÁRIO (armazenadas por hash SHA-256) ---
  createSession({ token, userId, deviceId = "unknown", ttlDays = 30, persist = true }) {
    if (!token || typeof token !== "string") throw new Error("Token inválido.");
    const tokenHash = hashSessionToken(token);
    const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000).toISOString();
    const session = {
      token_hash: tokenHash,
      user_id: userId,
      device_id: deviceId,
      is_revoked: false,
      expires_at: expiresAt,
      created_at: new Date().toISOString(),
    };
    // Limite por conta. Preserve as sessões recentes ao substituir as mais antigas.
    const owned = Object.entries(this.data.user_sessions).filter(([, item]) => item.user_id === userId);
    if (owned.length >= 32) {
      owned.sort((a, b) => Date.parse(a[1].created_at) - Date.parse(b[1].created_at));
      for (const [key] of owned.slice(0, owned.length - 31)) delete this.data.user_sessions[key];
    }
    this.data.user_sessions[tokenHash] = session;
    if (persist) this.save();
    return session;
  }

  getSession(token) {
    if (!token || typeof token !== "string") return null;
    const tokenHash = hashSessionToken(token);
    const session = Object.hasOwn(this.data.user_sessions, tokenHash)
      ? this.data.user_sessions[tokenHash]
      : null;
    if (!session || session.is_revoked) return null;
    if (new Date(session.expires_at).getTime() < Date.now()) return null;
    return session;
  }

  revokeSession(token) {
    if (!token || typeof token !== "string") return false;
    const tokenHash = hashSessionToken(token);
    if (!Object.hasOwn(this.data.user_sessions, tokenHash)) return false;

    const session = this.data.user_sessions[tokenHash];
    session.is_revoked = true;
    this.save();
    this.logAudit("SESSION_REVOKED", session.user_id, { tokenHashPrefix: tokenHash.slice(0, 8) });
    return true;
  }

  // --- TRANSAÇÕES DE PAGAMENTO (IDEMPOTÊNCIA) ---
  getPurchaseById(id) {
    if (!isSafeKey(id) || !Object.hasOwn(this.data.purchases, id)) return null;
    return this.data.purchases[id];
  }

  recordPurchase({
    id,
    user_id,
    gateway_name,
    amount_cents,
    currency = "BRL",
    status,
    payment_method = "pix",
    raw_payload = null,
  }) {
    if (!isSafeKey(id)) throw new Error("ID de compra inválido.");
    const existing = this.getPurchaseById(id);
    const now = new Date().toISOString();

    if (existing) {
      const oldStatus = existing.status;
      if ((oldStatus === "REFUNDED" || oldStatus === "CHARGEBACK") && status !== oldStatus) {
        this.logAudit("PURCHASE_TERMINAL_TRANSITION_BLOCKED", user_id, { id, from: oldStatus, to: status, gateway: gateway_name });
        return { isNew: false, blocked: true, purchase: existing };
      }

      existing.status = status;
      existing.updated_at = now;
      if (raw_payload) existing.raw_payload = raw_payload;

      this.logAudit("PURCHASE_STATUS_UPDATED", user_id, {
        id,
        from: oldStatus,
        to: status,
        gateway: gateway_name,
      }, "127.0.0.1", false);

      if (status === "REFUNDED" || status === "CHARGEBACK") {
        this.updateUserPlan(user_id, "FREE", `PAYMENT_${status}`, false);
      } else if (status === "COMPLETED" && oldStatus !== "COMPLETED") {
        this.updateUserPlan(user_id, "VIP", "PAYMENT_CONFIRMED", false);
      }

      this.save();
      return { isNew: false, purchase: existing };
    }

    const purchase = {
      id,
      user_id,
      gateway_name,
      amount_cents,
      currency,
      status,
      payment_method,
      raw_payload: typeof raw_payload === "object" ? JSON.stringify(raw_payload) : raw_payload,
      created_at: now,
      updated_at: now,
    };
    this.data.purchases[id] = purchase;

    this.logAudit("PURCHASE_CREATED", user_id, {
      id,
      status,
      amount_cents,
      gateway: gateway_name,
    }, "127.0.0.1", false);

    if (status === "COMPLETED") {
      this.updateUserPlan(user_id, "VIP", "PAYMENT_CONFIRMED", false);
    }

    this.save();
    return { isNew: true, purchase };
  }

  // --- DESBLOQUEIOS SUPREMACY ---
  getFeedbackByMessageId(messageId) {
    for (const fb of Object.values(this.data.supremacy_feedbacks)) {
      if (fb.message_id === messageId) return fb;
    }
    return null;
  }

  getFeedbackByUserId(userId) {
    for (const fb of Object.values(this.data.supremacy_feedbacks)) {
      if (fb.user_id === userId && fb.status === "APPROVED") return fb;
    }
    return null;
  }

  recordSupremacyFeedback({
    user_id,
    discord_id,
    guild_id,
    channel_id,
    message_id,
    feedback_text,
    status = "APPROVED",
  }) {
    const existing = this.getFeedbackByMessageId(message_id);
    if (existing) {
      return { ok: false, error: "FEEDBACK_ALREADY_USED", existing };
    }

    const id = `fb_${crypto.randomBytes(8).toString("hex")}`;
    const fb = {
      id,
      user_id,
      discord_id,
      guild_id,
      channel_id,
      message_id,
      feedback_text,
      status,
      verified_at: new Date().toISOString(),
    };
    this.data.supremacy_feedbacks[id] = fb;

    if (status === "APPROVED") {
      this.grantEntitlement(user_id, "community.memory_ram", "COMMUNITY_SUPREMACY", false);
      this.grantEntitlement(user_id, "community.hardware_bios", "COMMUNITY_SUPREMACY", false);
      this.logAudit("SUPREMACY_FEEDBACK_APPROVED", user_id, { message_id, discord_id }, "127.0.0.1", false);
    } else {
      this.logAudit("SUPREMACY_FEEDBACK_PENDING", user_id, { message_id, discord_id }, "127.0.0.1", false);
    }

    this.save();
    return { ok: true, feedback: fb };
  }

  // --- ENTITLEMENTS ---
  grantEntitlement(userId, key, source = "PLAN_VIP", persist = true) {
    const id = `ent_${crypto.createHash("sha256").update(`${userId}:${key}`).digest("hex").slice(0, 24)}`;
    const entry = {
      id,
      user_id: userId,
      entitlement_key: key,
      source,
      is_active: true,
      granted_at: new Date().toISOString(),
    };
    this.data.user_entitlements[id] = entry;
    if (persist) this.save();
    return entry;
  }

  getUserEntitlements(userId) {
    const list = [];
    for (const ent of Object.values(this.data.user_entitlements)) {
      if (ent.user_id === userId && ent.is_active) {
        list.push(ent);
      }
    }
    return list;
  }
}

let instance = null;
function getDatabase(customPath) {
  if (!instance || (customPath && instance.dbPath !== customPath)) {
    instance = new Database(customPath);
  }
  return instance;
}

module.exports = {
  Database,
  getDatabase,
  hashSessionToken,
};
