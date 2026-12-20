// ============================================================
// RAUL OTIMIZAÇÃO — AUTH SERVICE & DISCORD OAUTH2 SSO
// backend/src/services/authService.js
//
// - Device codes de 8 bytes com consumo único (status USED após coleta)
// - Validação PKCE opcional quando code_challenge é registrado
// - Suporte a troca oficial de authorization code OAuth2 do Discord
// - Deep link unificado: rauloptimizer://auth?code=...
// ============================================================

const crypto = require("crypto");
const { getDatabase } = require("../db/database.js");

let fallbackDevJwtSecret = null;

function getJwtSecret() {
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length >= 16) {
    return process.env.JWT_SECRET.trim();
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("JWT_SECRET obrigatório em ambiente de produção.");
  }
  if (!fallbackDevJwtSecret) {
    fallbackDevJwtSecret = crypto.randomBytes(32).toString("hex");
  }
  return fallbackDevJwtSecret;
}

function computeS256Challenge(verifier) {
  return crypto
    .createHash("sha256")
    .update(String(verifier || ""), "utf8")
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=/g, "");
}

function getDiscordOAuthConfig(options = {}) {
  const clientId = String(options.discordClientId ?? process.env.DISCORD_CLIENT_ID ?? "").trim();
  const clientSecret = String(options.discordClientSecret ?? process.env.DISCORD_CLIENT_SECRET ?? "").trim();
  const base = (process.env.API_PUBLIC_URL || process.env.FRONTEND_URL || "http://127.0.0.1:3001").replace(/\/+$/, "");
  const redirectUri = `${base}/auth/discord/callback`;
  const configured =
    clientId.length > 0 &&
    clientSecret.length > 0 &&
    !clientId.startsWith("seu_") &&
    !clientSecret.startsWith("seu_");
  return { clientId, clientSecret, redirectUri, configured };
}

function buildDiscordAuthorizeUrl({ oauthState, redirectUri, clientId = null }) {
  const cfg = getDiscordOAuthConfig({ discordClientId: clientId });
  const params = new URLSearchParams({
    client_id: cfg.clientId,
    response_type: "code",
    redirect_uri: redirectUri || cfg.redirectUri,
    scope: "identify email",
    state: String(oauthState),
    prompt: "consent",
  });
  return `https://discord.com/api/oauth2/authorize?${params.toString()}`;
}

async function defaultDiscordOAuthVerifier({ code, redirectUri }) {
  const { clientId, clientSecret, redirectUri: defaultRedirectUri, configured } = getDiscordOAuthConfig();
  if (!configured) {
    throw new Error("DISCORD_CLIENT_ID / DISCORD_CLIENT_SECRET não configurados no servidor.");
  }

  const form = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: "authorization_code",
    code: String(code),
    redirect_uri: redirectUri || defaultRedirectUri,
  });

  const tokenRes = await fetch("https://discord.com/api/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString(),
    signal: AbortSignal.timeout(8000),
  });

  if (!tokenRes.ok) {
    throw new Error(`Discord OAuth token exchange falhou (HTTP ${tokenRes.status}).`);
  }
  const tokenData = await tokenRes.json();
  if (!tokenData?.access_token) {
    throw new Error("Token de acesso Discord ausente.");
  }

  const userRes = await fetch("https://discord.com/api/users/@me", {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
    signal: AbortSignal.timeout(8000),
  });

  if (!userRes.ok) {
    throw new Error(`Falha ao obter perfil Discord (HTTP ${userRes.status}).`);
  }
  const profile = await userRes.json();
  return {
    discordId: profile.id,
    username: profile.username,
    discriminator: profile.discriminator || "0",
    globalName: profile.global_name || profile.username,
    avatar: profile.avatar || null,
    email: profile.email || null,
  };
}

class AuthService {
  constructor(db, options = {}) {
    this.db = db || getDatabase();
    this.discordOAuthVerifier = options.discordOAuthVerifier || defaultDiscordOAuthVerifier;
  }

  async exchangeDiscordOAuthCode({ code, redirectUri }) {
    if (!code || typeof code !== "string") {
      throw new Error("Código OAuth do Discord é obrigatório.");
    }
    const profile = await this.discordOAuthVerifier({ code, redirectUri });
    return await this.handleDiscordCallback(profile);
  }

  async handleDiscordCallback({
    discordId,
    username,
    discriminator = "0",
    globalName = null,
    avatar = null,
    email = null,
  }) {
    let user = this.db.getUserByDiscordId(discordId);

    if (!user) {
      user = this.db.createUser({
        username: globalName || username,
        email,
        avatar_url: avatar ? `https://cdn.discordapp.com/avatars/${discordId}/${avatar}.png` : null,
        plan: "FREE",
      });

      this.db.linkDiscordAccount({
        discord_id: discordId,
        user_id: user.id,
        username,
        discriminator,
        global_name: globalName,
        avatar,
      });

      this.db.logAudit("USER_REGISTERED_DISCORD", user.id, { discordId, username });
    } else {
      user.username = globalName || username;
      if (email) user.email = email;
      if (avatar) user.avatar_url = `https://cdn.discordapp.com/avatars/${discordId}/${avatar}.png`;
      this.db.save();
      this.db.logAudit("USER_LOGIN_DISCORD", user.id, { discordId, username });
    }

    return user;
  }

  requestDeviceCode({ deviceName = "Desktop Windows", machineGuid = null, codeChallenge = null, state = null, redirectPort = null }) {
    const record = this.db.createDeviceAuthorization({
      device_name: deviceName,
      machine_guid: machineGuid,
      codeChallenge,
      state,
      redirectPort,
      ttlSeconds: 600,
    });

    const portalBase = process.env.FRONTEND_URL || "http://127.0.0.1:3001";
    const params = new URLSearchParams({ code: record.code });
    if (state) params.set("state", String(state));
    if (codeChallenge) {
      params.set("code_challenge", String(codeChallenge));
      params.set("code_challenge_method", "S256");
    }
    if (redirectPort) params.set("port", String(redirectPort));
    if (machineGuid) params.set("hwid", String(machineGuid));
    if (deviceName) params.set("machine_name", String(deviceName));

    const verifyUrl = `${portalBase.replace(/\/+$/, "")}/auth/desktop-authorize?${params.toString()}`;
    const deepLink = `rauloptimizer://auth?code=${encodeURIComponent(record.code)}`;

    return {
      code: record.code,
      expiresAt: record.expires_at,
      verifyUrl,
      deepLink,
    };
  }

  confirmDeviceCode(code, userId) {
    return this.db.authorizeDevice(code, userId);
  }

  pollDeviceCode(code, codeVerifier = null) {
    const record = this.db.getDeviceAuthorization(code);
    if (!record) {
      return { status: "INVALID", error: "Código inválido" };
    }

    if (record.status === "AUTHORIZED") {
      if (record.code_challenge) {
        const expectedChallenge = computeS256Challenge(codeVerifier);
        if (!codeVerifier || expectedChallenge !== record.code_challenge) {
          return { status: "INVALID_PKCE", error: "Falha na verificação PKCE do código." };
        }
      }

      const consumed = this.db.consumeAuthorizedDeviceCode(code);
      if (!consumed || !consumed.consumed) {
        return { status: "USED", error: "Código já utilizado." };
      }

      const user = this.db.getUserById(consumed.userId);
      return {
        status: "AUTHORIZED",
        sessionToken: consumed.sessionToken,
        user: {
          id: user?.id,
          username: user?.username,
          plan: user?.plan,
          avatarUrl: user?.avatar_url,
        },
      };
    }

    return { status: record.status };
  }

  validateSession(token) {
    if (!token) return { valid: false, error: "Token ausente" };
    const session = this.db.getSession(token);
    if (!session) {
      return { valid: false, error: "Sessão inválida ou expirada" };
    }

    const user = this.db.getUserById(session.user_id);
    if (!user) {
      return { valid: false, error: "Usuário não localizado" };
    }

    return {
      valid: true,
      session,
      user,
    };
  }

  logout(token) {
    return this.db.revokeSession(token);
  }
}

module.exports = {
  AuthService,
  getJwtSecret,
  get JWT_SECRET() {
    return getJwtSecret();
  },
  computeS256Challenge,
  getDiscordOAuthConfig,
  buildDiscordAuthorizeUrl,
};
