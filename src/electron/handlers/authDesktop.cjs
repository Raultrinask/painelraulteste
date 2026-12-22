// ============================================================
// RAUL OTIMIZAÇÃO — MÓDULO DE AUTENTICAÇÃO SSO DESKTOP
// authDesktop.cjs
//
// - Endereço do servidor em _serverUrl.cjs (RAUL_API_URL / RAUL_PORTAL_URL)
// - Deep link oficial: rauloptimizer://auth
// - Timeouts em todo fetch (AbortSignal.timeout)
// - Polling sequencial com trava inFlight (sem sobreposição de setInterval)
// - Persistência criptografada exclusivamente via safeStorage (sem PII em plaintext)
// - Limpeza imediata de user-entitlements.json em 401 e logout
// ============================================================

const http = require("http");
const net = require("net");
const crypto = require("crypto");
const os = require("os");
const path = require("path");
const fs = require("fs");
// In Electron the real storage API is required. Plain Node may load a test double
// or run before npm ci, when the native Electron package is unavailable.
let electron = {};
try {
  electron = require("electron");
} catch (err) {
  if (process.versions.electron) throw err;
}
const { shell, safeStorage, app: electronAppRef } = electron;

const { API_URL: PORTAL_URL_API, SITE_URL: PORTAL_URL_SITE } = require("./_serverUrl.cjs");
const FETCH_TIMEOUT_MS = 8000;

let activeServer = null;
let pendingLogin = null;
let loginGeneration = 0;
let activePollTimer = null;
const volatileSessions = new Map();
let embeddedBackendServer = null;
let startingBackendPromise = null;

function isNonLoopbackHttpsUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    const isLoopback = host === "127.0.0.1" || host === "localhost" || host === "::1" || host === "[::1]";
    return parsed.protocol === "https:" && !isLoopback;
  } catch (_) {
    return false;
  }
}

function getUserDataDir(app) {
  const activeApp = app || electronAppRef;
  try {
    return activeApp ? activeApp.getPath("userData") : path.join(process.env.APPDATA || ".", "painel-otimizador-windows");
  } catch (_) {
    return path.join(process.env.APPDATA || ".", "painel-otimizador-windows");
  }
}

function isLocalDefaultBackend() {
  try {
    const parsed = new URL(PORTAL_URL_API);
    return (
      parsed.protocol === "http:" &&
      (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost") &&
      (parsed.port || "80") === "3001"
    );
  } catch (_) {
    return false;
  }
}

function localPortalOptions(app) {
  if (!app?.isPackaged) return {};
  // O build local pode usar o portal do desenvolvedor sem distribuir .env ou chaves.
  const config = path.join(app.getPath("appData"), "painel-otimizador-windows", "portal-local.json");
  if (fs.existsSync(config)) {
    const { backendDir } = JSON.parse(fs.readFileSync(config, "utf8"));
    if (!path.isAbsolute(backendDir) || !fs.existsSync(path.join(backendDir, ".env"))) {
      throw new Error("A pasta configurada para o portal local não está disponível.");
    }
    return { envPath: path.join(backendDir, ".env") };
  }
  const dir = getUserDataDir(app);
  return { dbPath: path.join(dir, "backend-data", "database.json"), envPath: path.join(dir, "backend.env") };
}

async function ensureLocalBackendRunning(appInstance = null) {
  if (isNonLoopbackHttpsUrl(PORTAL_URL_API) || !isLocalDefaultBackend()) return true;

  try {
    const healthRes = await fetch(`${PORTAL_URL_API}/health`, {
      signal: AbortSignal.timeout(1500),
    });
    if (healthRes.ok) return true;
  } catch (_) {}

  if (startingBackendPromise) return startingBackendPromise;

  startingBackendPromise = (async () => {
    const activeApp = appInstance || electronAppRef;
    const isPackaged = Boolean(activeApp && activeApp.isPackaged);
    const backendServerPath = isPackaged
      ? path.join(process.resourcesPath, "backend", "src", "server.js")
      : path.resolve(__dirname, "../../../backend/src/server.js");
    if (!fs.existsSync(backendServerPath)) return false;
    try {
      const { startServer } = require(backendServerPath);
      embeddedBackendServer = await startServer(3001, null, {
        host: "127.0.0.1",
        loadEnv: true,
        ...localPortalOptions(activeApp),
      });
      return true;
    } catch (err) {
      if (err?.code === "EADDRINUSE") return true;
      console.warn("[AuthDesktop] Falha ao iniciar backend local:", err?.message || err);
      return false;
    } finally {
      startingBackendPromise = null;
    }
  })();

  return startingBackendPromise;
}

function stopEmbeddedBackend() {
  if (embeddedBackendServer) {
    try {
      embeddedBackendServer.close();
    } catch (_) {}
    embeddedBackendServer = null;
  }
}

let entitlementsModule = null;
try {
  entitlementsModule = require("./entitlements.cjs");
} catch (_) {}

function base64Url(buf) {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}

function getMachineHWID() {
  try {
    const cpus = os.cpus().map((c) => c.model).join(";");
    const totalMem = os.totalmem();
    const hostname = os.hostname();
    const raw = `${hostname}|${cpus}|${totalMem}|RAUL_V74`;
    return crypto.createHash("sha256").update(raw).digest("hex");
  } catch (_) {
    return "RAUL_FALLBACK_HWID_740";
  }
}

function findFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", (err) => {
      reject(new Error(`Falha ao alocar porta loopback: ${err?.message || err}`));
    });
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      server.close((closeErr) => {
        if (closeErr || !port) {
          reject(closeErr || new Error("Porta loopback inválida."));
          return;
        }
        resolve(port);
      });
    });
  });
}

function getAuthSessionFilePath(app) {
  let baseDir;
  try {
    baseDir = app ? app.getPath("userData") : path.join(process.env.APPDATA || ".", "painel-otimizador-windows");
  } catch (_) {
    baseDir = path.join(process.env.APPDATA || ".", "painel-otimizador-windows");
  }
  return path.join(baseDir, "auth-session-secure.dat");
}

function getAllowedPortalOrigin() {
  try {
    return new URL(PORTAL_URL_SITE).origin;
  } catch (_) {
    return "http://127.0.0.1:3001";
  }
}

function isAllowedAuthExternalUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === "https:") return true;
    if (parsed.protocol === "http:" && (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost")) {
      return true;
    }
    return false;
  } catch (_) {
    return false;
  }
}

function saveSecureSession(app, sessionData) {
  const filePath = getAuthSessionFilePath(app);
  volatileSessions.set(filePath, sessionData);
  try {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

    if (safeStorage && typeof safeStorage.isEncryptionAvailable === "function" && safeStorage.isEncryptionAvailable()) {
      const encrypted = safeStorage.encryptString(JSON.stringify(sessionData));
      fs.writeFileSync(filePath, encrypted);
      volatileSessions.delete(filePath);
    } else {
      console.warn("[AuthDesktop] safeStorage indisponível; sessão mantida apenas em memória (sem gravação em texto claro).");
    }

    // Remove eventual arquivo legado em plaintext caso exista de versões anteriores
    const legacyFile = path.join(dir, "auth-session.json");
    if (fs.existsSync(legacyFile)) {
      fs.unlinkSync(legacyFile);
    }
  } catch (err) {
    console.warn("[AuthDesktop] Falha ao persistir sessão segura:", err?.message || err);
  }
  if (volatileSessions.has(filePath)) {
    try { fs.rmSync(filePath, { force: true }); } catch (_) {}
  }
}

function readSecureSession(app) {
  try {
    const filePath = getAuthSessionFilePath(app);
    if (volatileSessions.has(filePath)) return volatileSessions.get(filePath);
    if (!fs.existsSync(filePath)) return null;

    if (safeStorage && typeof safeStorage.isEncryptionAvailable === "function" && safeStorage.isEncryptionAvailable()) {
      const buffer = fs.readFileSync(filePath);
      const decrypted = safeStorage.decryptString(buffer);
      return JSON.parse(decrypted);
    }
  } catch (err) {
    console.warn("[AuthDesktop] Falha ao ler sessão segura:", err?.message || err);
  }
  return null;
}

function clearSecureSession(app) {
  const filePath = getAuthSessionFilePath(app);
  // Um logout continua válido neste processo mesmo se a remoção falhar.
  volatileSessions.set(filePath, null);
  try {
    fs.rmSync(filePath, { force: true });
    volatileSessions.delete(filePath);
    const legacyFile = path.join(path.dirname(filePath), "auth-session.json");
    if (fs.existsSync(legacyFile)) fs.unlinkSync(legacyFile);
  } catch (err) {
    console.warn("[AuthDesktop] Falha ao remover sessão local:", err.message);
  }
}

function clearLocalEntitlements(app) {
  if (entitlementsModule && typeof entitlementsModule.clearEntitlementsCache === "function") {
    entitlementsModule.clearEntitlementsCache(app);
  }
}

function readEntitlementsCache(app) {
  if (entitlementsModule && typeof entitlementsModule.getStoredEntitlements === "function") {
    return entitlementsModule.getStoredEntitlements(app);
  }
  return { plan: "FREE", isVip: false, supremacyActive: false };
}
function persistSignedEntitlements(app, data) {
  const bundle = data?.signedEntitlements;
  if (!bundle?.userId || bundle.userId !== data.user?.id ||
      !entitlementsModule?.saveVerifiedEntitlements(bundle, app)?.ok) {
    clearLocalEntitlements(app);
    return false;
  }
  return true;
}

function applyAuthSuccess(app, getWin, data) {
  const token = data.sessionToken || data.session_token;
  // A sessão autenticada precisa existir antes de o cache poder ser vinculado a ela.
  saveSecureSession(app, {
    sessionToken: token,
    user: data.user,
    lastValidatedAt: new Date().toISOString(),
  });
  const verified = persistSignedEntitlements(app, data);
  const verifiedCache = readEntitlementsCache(app);
  const isVip = Boolean(verifiedCache.isVip);
  const supremacyActive = Boolean(verifiedCache.supremacyActive);

  const enrichedUser = {
    ...data.user,
    planSyncError: !verified || (data.signedEntitlements?.plan === "VIP" && !isVip),
    isVip,
    supremacyActive,
    plan: isVip ? "VIP Vitalício" : "Grátis",
  };

  const entitlementBinding = verified ? readSecureSession(app)?.entitlementBinding : null;
  saveSecureSession(app, {
    sessionToken: token,
    user: enrichedUser,
    lastValidatedAt: new Date().toISOString(),
    ...(entitlementBinding ? { entitlementBinding } : {}),
  });

  const nextEntitlements =
    verified && data.entitlements
      ? { ...data.entitlements, plan: verifiedCache.plan, isVip, supremacyActive }
      : verifiedCache;

  const win = typeof getWin === "function" ? getWin() : null;
  if (win && !win.isDestroyed()) {
    win.webContents.send("auth:state-changed", {
      isAuthenticated: true,
      user: enrichedUser,
      entitlements: nextEntitlements,
    });
  }

  return {
    ok: true,
    isAuthenticated: true,
    user: enrichedUser,
    entitlements: nextEntitlements,
  };
}

function cancelWebLogin() {
  loginGeneration++;
  if (activePollTimer) {
    clearTimeout(activePollTimer);
    activePollTimer = null;
  }
  const prev = pendingLogin;
  pendingLogin = null;

  if (prev) {
    if (prev.timeout) clearTimeout(prev.timeout);
    if (typeof prev.onCancel === "function") prev.onCancel();
  }

  if (activeServer) {
    try {
      activeServer.close();
    } catch (_) {}
    activeServer = null;
  }
}

async function startWebLogin(app, getWin) {
  cancelWebLogin();
  const generation = loginGeneration;

  const port = await findFreePort();
  const state = crypto.randomBytes(16).toString("hex");
  const codeVerifier = crypto.randomBytes(32).toString("hex");
  const codeChallenge = base64Url(crypto.createHash("sha256").update(codeVerifier).digest());
  const hwid = getMachineHWID();
  const machineName = os.hostname();

  await ensureLocalBackendRunning(app);

  // Solicita device code no backend unificado (falha explícita se servidor inacessível)
  let deviceCode = null;
  let verifyUrl = null;

  try {
    const codeRes = await fetch(`${PORTAL_URL_API}/api/auth/device-code`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceName: machineName, machineGuid: hwid, state, codeChallenge, redirectPort: port }),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    const codeJson = await codeRes.json().catch(() => ({}));
    if (codeRes.ok && codeJson.ok && codeJson.code) {
      deviceCode = codeJson.code;
      verifyUrl =
        codeJson.verifyUrl && isAllowedAuthExternalUrl(codeJson.verifyUrl)
          ? codeJson.verifyUrl
          : `${PORTAL_URL_SITE}/auth/desktop-authorize?code=${encodeURIComponent(deviceCode)}&state=${encodeURIComponent(state)}&code_challenge=${encodeURIComponent(codeChallenge)}&code_challenge_method=S256&port=${port}`;
    }
  } catch (_) {}

  if (generation !== loginGeneration) throw new Error("Autenticação cancelada.");
  if (!deviceCode || !verifyUrl) {
    throw new Error(`Servidor de autenticação indisponível em ${PORTAL_URL_API}. Verifique se o backend está ativo.`);
  }

  return new Promise((resolve, reject) => {
    let isFinished = false;
    let pollInFlight = false;
    let activePollPromise = null;
    let exchangePromise = null;

    const finishSuccess = (res) => {
      if (isFinished) return;
      isFinished = true;
      cancelWebLogin();
      resolve(res);
    };

    const finishError = (err) => {
      if (isFinished) return;
      isFinished = true;
      cancelWebLogin();
      reject(err);
    };

    const runTokenExchangeOnce = async (incomingCode) => {
      if (isFinished) return null;
      if (activePollPromise) {
        await activePollPromise.catch(() => {});
        if (isFinished) return null;
      }
      if (!exchangePromise) {
        exchangePromise = completeTokenExchange(app, getWin, incomingCode, codeVerifier, hwid, machineName);
      }
      try {
        const tokenResult = await exchangePromise;
        finishSuccess(tokenResult);
        return tokenResult;
      } catch (tokenErr) {
        if (!isFinished) {
          finishError(tokenErr);
        }
        return null;
      }
    };

    const timeout = setTimeout(() => {
      finishError(new Error("Tempo limite de login excedido (5 minutos). Tente novamente."));
    }, 5 * 60 * 1000);

    // Polling sequencial seguro (não sobreposto) com backoff em HTTP 429
    let pollIntervalMs = 3000;
    const MAX_POLL_INTERVAL_MS = 30000;
    const scheduleNextPoll = (delayMs = pollIntervalMs) => {
      if (isFinished || exchangePromise) return;
      activePollTimer = setTimeout(async () => {
        if (isFinished || exchangePromise) return;
        if (pollInFlight) {
          scheduleNextPoll(pollIntervalMs);
          return;
        }
        pollInFlight = true;
        let nextDelay = pollIntervalMs;
        activePollPromise = (async () => {
          try {
            const pollRes = await fetch(`${PORTAL_URL_API}/api/auth/device-poll`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ code: deviceCode, state, code_verifier: codeVerifier, hwid, machine_name: machineName }),
              signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
            });
            if (pollRes.status === 429) {
              const retryAfterSec = Number(pollRes.headers?.get?.("retry-after"));
              pollIntervalMs = Math.min(MAX_POLL_INTERVAL_MS, pollIntervalMs * 2);
              nextDelay =
                Number.isFinite(retryAfterSec) && retryAfterSec > 0
                  ? Math.min(MAX_POLL_INTERVAL_MS, Math.max(pollIntervalMs, retryAfterSec * 1000))
                  : pollIntervalMs;
              return;
            }
            pollIntervalMs = 3000;
            nextDelay = pollIntervalMs;
            const pollData = await pollRes.json().catch(() => ({}));
            if (!isFinished && pollRes.ok && pollData && (pollData.status === "AUTHORIZED" || pollData.success) && (pollData.sessionToken || pollData.session_token)) {
              finishSuccess(applyAuthSuccess(app, getWin, pollData));
              return;
            }
          } catch (_) {
          } finally {
            pollInFlight = false;
            activePollPromise = null;
            if (!isFinished && !exchangePromise) {
              scheduleNextPoll(nextDelay);
            }
          }
        })();
        await activePollPromise;
      }, delayMs);
    };

    scheduleNextPoll();

    const allowedOrigin = getAllowedPortalOrigin();
    const server = http.createServer(async (req, res) => {
      try {
        const corsHeaders = {
          "Access-Control-Allow-Origin": allowedOrigin,
          "Access-Control-Allow-Methods": "GET, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
        };

        if (req.method === "OPTIONS") {
          res.writeHead(204, corsHeaders);
          res.end();
          return;
        }

        const reqUrl = new URL(req.url || "/", `http://127.0.0.1:${port}`);
        if (reqUrl.pathname === "/callback") {
          const incomingCode = reqUrl.searchParams.get("code");
          const incomingState = reqUrl.searchParams.get("state");

          if (incomingState !== state || typeof incomingCode !== "string" || !incomingCode.trim()) {
            res.writeHead(400, { "Content-Type": "text/html; charset=utf-8", ...corsHeaders });
            res.end("<h3>Erro de segurança: código ou state PKCE inválido.</h3>");
            return;
          }

          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", ...corsHeaders });
          res.end(`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Raul Otimização — Autorizado</title></head><body style="margin:0;background:#08070D;color:#F5F5F7;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;"><div style="background:#111219;border:1px solid #232533;border-radius:16px;padding:32px;max-width:420px;text-align:center;"><h1 style="margin:0 0 8px;font-size:20px;">Aplicativo Autorizado!</h1><p style="margin:0;font-size:13px;color:#A1A1B2;">Você já pode fechar esta aba e retornar ao Raul Otimização.</p></div></body></html>`);

          await runTokenExchangeOnce(incomingCode.trim());
          return;
        }

        res.writeHead(404);
        res.end();
      } catch (handlerErr) {
        console.error("[AuthDesktop] Erro no handler do loopback:", handlerErr);
        if (!res.headersSent && !res.writableEnded) {
          try {
            res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
            res.end("Erro interno no callback de autenticação.");
          } catch (_) {}
        }
      }
    });

    activeServer = server;
    pendingLogin = {
      deviceCode,
      state,
      codeVerifier,
      hwid,
      machineName,
      port,
      timeout,
      onCancel: () => {
        if (!isFinished) {
          isFinished = true;
          reject(new Error("Autenticação cancelada."));
        }
      },
      exchangeAndFinish: runTokenExchangeOnce,
      resolve: finishSuccess,
      reject: finishError,
    };

    server.listen(port, "127.0.0.1", () => {
      if (isFinished) return server.close();
      if (isAllowedAuthExternalUrl(verifyUrl)) {
        shell.openExternal(verifyUrl).catch(() => {});
      }
    });

    server.on("error", (err) => {
      finishError(new Error(`Falha ao iniciar servidor local de autenticação: ${err.message}`));
    });
  });
}

async function handleDeepLink(app, getWin, urlString) {
  if (!pendingLogin) return;
  try {
    const parsed = new URL(urlString);
    const code = parsed.searchParams.get("code");
    const state = parsed.searchParams.get("state");

    if (code && state && state === pendingLogin.state) {
      if (typeof pendingLogin.exchangeAndFinish === "function") {
        await pendingLogin.exchangeAndFinish(code.trim());
        return;
      }
      const { codeVerifier, hwid, machineName, resolve, reject } = pendingLogin;
      try {
        const tokenResult = await completeTokenExchange(app, getWin, code, codeVerifier, hwid, machineName);
        resolve(tokenResult);
      } catch (err) {
        reject(err);
      }
    }
  } catch (e) {
    console.warn("[AuthDesktop] Erro ao processar deep link:", e);
  }
}

async function completeTokenExchange(app, getWin, code, codeVerifier, hwid, machineName) {
  const generation = loginGeneration;
  const response = await fetch(`${PORTAL_URL_API}/api/auth/device-poll`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, code_verifier: codeVerifier, hwid, machine_name: machineName }),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  const data = await response.json().catch(() => ({}));
  const token = data.sessionToken || data.session_token;

  if (generation !== loginGeneration) throw new Error("Autenticação cancelada.");
  if (!response.ok || !token) {
    throw new Error(data.error || "Falha na validação do token com o backend.");
  }

  return applyAuthSuccess(app, getWin, data);
}

async function validateStoredSession(app, getWin) {
  const session = readSecureSession(app);
  if (!session || !session.sessionToken) {
    return { ok: false, isAuthenticated: false, user: null };
  }

  await ensureLocalBackendRunning(app);

  try {
    const response = await fetch(`${PORTAL_URL_API}/api/auth/verify-session`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.sessionToken}`,
      },
      body: JSON.stringify({ sessionToken: session.sessionToken }),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });

    const data = await response.json().catch(() => ({}));

    if (readSecureSession(app)?.sessionToken !== session.sessionToken) {
      return { ok: false, stale: true };
    }
    if (response.ok && data.ok && data.user) {
      return applyAuthSuccess(app, getWin, { ...data, sessionToken: session.sessionToken });
    }

    if (response.status === 401 || data?.valid === false) {
      clearSecureSession(app);
      clearLocalEntitlements(app);
      const win = typeof getWin === "function" ? getWin() : null;
      if (win && !win.isDestroyed()) {
        win.webContents.send("auth:state-changed", { isAuthenticated: false, user: null });
      }
      return { ok: true, isAuthenticated: false, user: null };
    }
  } catch (err) {
    console.warn("[AuthDesktop] Servidor indisponível na validação (modo offline):", err?.message || err);
    if (session?.user && readSecureSession(app)?.sessionToken === session.sessionToken) {
      const storedEntitlements = readEntitlementsCache(app);
      return {
        ok: true,
        isAuthenticated: true,
        user: { ...session.user, isVip: storedEntitlements.isVip,
          plan: storedEntitlements.isVip ? "VIP Vitalício" : "Grátis",
          supremacyActive: storedEntitlements.supremacyActive },
        entitlements: storedEntitlements,
        isOfflineMode: true,
      };
    }
  }

  return { ok: false, isAuthenticated: false, user: null };
}

async function pullLatestLogin(app, getWin) {
  const generation = loginGeneration;
  const hwid = getMachineHWID();
  const machineName = os.hostname();
  const session = readSecureSession(app);

  await ensureLocalBackendRunning(app);

  try {
    if (generation !== loginGeneration) return { ok: false, error: "Autenticação cancelada." };
    const reqHeaders = { "Content-Type": "application/json" };
    if (session?.sessionToken) {
      reqHeaders.Authorization = `Bearer ${session.sessionToken}`;
    }

    const res = await fetch(`${PORTAL_URL_API}/api/auth/pull-latest`, {
      method: "POST",
      headers: reqHeaders,
      body: JSON.stringify({
        code: pendingLogin?.deviceCode || null,
        code_verifier: pendingLogin?.codeVerifier || null,
        hwid,
        machine_name: machineName,
      }),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    const data = await res.json().catch(() => ({}));
    const token = data.sessionToken || data.session_token;
    if (generation !== loginGeneration || readSecureSession(app)?.sessionToken !== session?.sessionToken) {
      return { ok: false, error: "A sessão mudou durante a sincronização." };
    }
    if (res.ok && data.ok && token) {
      const result = applyAuthSuccess(app, getWin, data);
      cancelWebLogin();
      return { ok: true, ...result };
    }
    return { ok: false, error: data?.error || data?.message || "Nenhuma sessão recente para sincronizar." };
  } catch (_) {
    return { ok: false, error: "Servidor indisponível no momento." };
  }
}

async function refreshPermissions(app, getWin) {
  return await validateStoredSession(app, getWin);
}

async function logout(app, getWin) {
  cancelWebLogin();
  const session = readSecureSession(app);

  // Limpa credenciais e cache VIP localmente de imediato (nunca trava esperando rede)
  clearSecureSession(app);
  clearLocalEntitlements(app);

  if (session && session.sessionToken) {
    fetch(`${PORTAL_URL_API}/api/auth/logout`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.sessionToken}`,
      },
      body: JSON.stringify({ sessionToken: session.sessionToken }),
      signal: AbortSignal.timeout(3500),
    }).catch(() => {});
  }

  const win = typeof getWin === "function" ? getWin() : null;
  if (win && !win.isDestroyed()) {
    win.webContents.send("auth:state-changed", { isAuthenticated: false, user: null });
  }

  return { ok: true };
}

function registerAuthHandlers(ipcMain, app, getWin) {
  ipcMain.handle("auth:start-web-login", async () => {
    return await startWebLogin(app, getWin);
  });

  ipcMain.handle("auth:pull-latest-login", async () => {
    return await pullLatestLogin(app, getWin);
  });

  ipcMain.handle("auth:cancel-web-login", () => {
    cancelWebLogin();
    return { ok: true };
  });

  ipcMain.handle("auth:get-session", async () => {
    return await validateStoredSession(app, getWin);
  });

  ipcMain.handle("auth:refresh-permissions", async () => {
    return await refreshPermissions(app, getWin);
  });

  ipcMain.handle("auth:logout", async () => {
    return await logout(app, getWin);
  });
}

module.exports = {
  PORTAL_URL_API,
  registerAuthHandlers,
  startWebLogin,
  cancelWebLogin,
  pullLatestLogin,
  validateStoredSession,
  getMachineHWID,
  readSecureSession,
  saveSecureSession,
  clearSecureSession,
  handleDeepLink,
  logout,
  stopEmbeddedBackend,
  ensureLocalBackendRunning,
  localPortalOptions,
};
