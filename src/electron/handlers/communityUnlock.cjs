// ============================================================
// RAUL OTIMIZAÇÃO x SUPREMACY — DESBLOQUEIO COMUNITÁRIO (CLIENTE SEGURO)
// communityUnlock.cjs
//
// Segurança:
// - Zero execSync na main thread
// - Sem canais de moderação/auto-aprovação administrativa no cliente (unlock:admin-*)
// - Validação estrita de URL em shell.openExternal (apenas https://discord.gg ou discord.com)
// - Validação assinada para o estado de desbloqueio vinculado ao hardware/backend
// ============================================================

const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");
const { execFile } = require("child_process");
const util = require("util");

const execFileAsync = util.promisify(execFile);

let shell = null;
try {
  shell = require("electron").shell;
} catch (_) {}

const ALLOWED_DISCORD_HOSTS = new Set(["discord.gg", "discord.com", "www.discord.com"]);

function parseDiscordMessageLink(rawLink) {
  if (typeof rawLink !== "string") return { guildId: null, channelId: null, messageId: null };
  const trimmed = rawLink.trim();
  if (!trimmed) return { guildId: null, channelId: null, messageId: null };

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (
      parsed.protocol === "https:" &&
      (host === "discord.com" || host === "www.discord.com" || host === "ptb.discord.com" || host === "canary.discord.com")
    ) {
      const m = parsed.pathname.match(/^\/channels\/(\d{15,22})\/(\d{15,22})\/(\d{15,22})\/?$/);
      if (m) {
        return { guildId: m[1], channelId: m[2], messageId: m[3] };
      }
    }
  } catch (_) {}

  if (/^\d{15,22}$/.test(trimmed)) {
    return { guildId: null, channelId: null, messageId: trimmed };
  }

  return { guildId: null, channelId: null, messageId: null };
}

let cachedMachineGuid = null;
let cachedUnlockState = null;
let lastStateCheck = 0;
let lastSubmissionTime = 0;

function computeFallbackGuid() {
  const fallbackStr = [
    os.hostname(),
    os.userInfo()?.username,
    os.arch(),
    os.cpus()?.[0]?.model || "cpu",
    Object.keys(os.networkInterfaces() || {}).join(","),
  ].join("::");
  return crypto.createHash("sha256").update(fallbackStr).digest("hex").slice(0, 36);
}

function getMachineGuid() {
  if (cachedMachineGuid) return cachedMachineGuid;
  cachedMachineGuid = computeFallbackGuid();
  return cachedMachineGuid;
}

async function refreshMachineGuidAsync() {
  try {
    const { stdout } = await execFileAsync(
      "reg.exe",
      ["query", "HKLM\\SOFTWARE\\Microsoft\\Cryptography", "/v", "MachineGuid"],
      { windowsHide: true, timeout: 3000 }
    );
    const match = String(stdout || "").match(/MachineGuid\s+REG_SZ\s+([a-f0-9-]+)/i);
    if (match && match[1]) {
      cachedMachineGuid = match[1].trim();
      return cachedMachineGuid;
    }
  } catch (_) {}
  return getMachineGuid();
}

function getStorageDir(app) {
  let baseDir;
  try {
    baseDir = app ? app.getPath("userData") : path.join(process.env.APPDATA || ".", "painel-otimizador-windows");
  } catch (_) {
    baseDir = path.join(process.env.APPDATA || ".", "painel-otimizador-windows");
  }
  const targetDir = path.join(baseDir, "supremacy-unlock");
  if (!fs.existsSync(targetDir)) {
    try {
      fs.mkdirSync(targetDir, { recursive: true });
    } catch (_) {}
  }
  return targetDir;
}

function getUnlockStateFilePath(app) {
  return path.join(getStorageDir(app), "unlock-state.json");
}

function getRequestsFilePath(app) {
  return path.join(getStorageDir(app), "feedback-requests.json");
}

function isValidDiscordInviteUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === "https:" && ALLOWED_DISCORD_HOSTS.has(parsed.hostname.toLowerCase());
  } catch (_) {
    return false;
  }
}

const DEFAULT_CONFIG = {
  discordInvite: "https://discord.gg/48VVuXwPDn",
  feedbackChannel: "feedback-raul",
  instructions:
    "1. Entre no servidor Discord oficial da Supremacy.\n2. Navegue até o canal #feedback-raul.\n3. Escreva sua avaliação ou comentário honesto sobre o Raul Otimização.\n4. Copie o link da mensagem enviada e informe seu usuário do Discord no formulário abaixo.",
};

function getRequestsData(app) {
  const filePath = getRequestsFilePath(app);
  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
      if (parsed && typeof parsed === "object") {
        const safeInvite = isValidDiscordInviteUrl(parsed.config?.discordInvite)
          ? parsed.config.discordInvite
          : DEFAULT_CONFIG.discordInvite;
        return {
          config: { ...DEFAULT_CONFIG, ...(parsed.config || {}), discordInvite: safeInvite },
          stats: {
            inviteClicks: 0,
            requestsCount: 0,
            validatedCount: 0,
            pendingCount: 0,
            rejectedCount: 0,
            unlockedCount: 0,
            ...(parsed.stats || {}),
          },
          requests: Array.isArray(parsed.requests) ? parsed.requests : [],
          auditLog: Array.isArray(parsed.auditLog) ? parsed.auditLog : [],
        };
      }
    }
  } catch (err) {
    console.error("[CommunityUnlock] Erro ao ler feedback-requests.json:", err);
  }

  const initial = {
    config: DEFAULT_CONFIG,
    stats: { inviteClicks: 0, requestsCount: 0, validatedCount: 0, pendingCount: 0, rejectedCount: 0, unlockedCount: 0 },
    requests: [],
    auditLog: [
      {
        timestamp: new Date().toISOString(),
        action: "INITIALIZED",
        details: "Sistema de desbloqueio comunitário inicializado.",
      },
    ],
  };
  saveRequestsData(initial, app);
  return initial;
}

function saveRequestsData(data, app) {
  const filePath = getRequestsFilePath(app);
  try {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf8");
    return true;
  } catch (err) {
    console.error("[CommunityUnlock] Erro ao salvar feedback-requests.json:", err);
    return false;
  }
}

function invalidateCommunityCache() {
  cachedUnlockState = null;
  lastStateCheck = 0;
}

function isCommunityEntitledViaSignedCache(app) {
  try {
    const entMod = require("./entitlements.cjs");
    if (typeof entMod.readSignedCommunityFlag === "function") {
      return entMod.readSignedCommunityFlag(app) === true;
    }
  } catch (_) {}
  return false;
}

function readUnlockState(app) {
  const filePath = getUnlockStateFilePath(app);
  const machineGuid = getMachineGuid();

  try {
    if (fs.existsSync(filePath)) {
      const state = JSON.parse(fs.readFileSync(filePath, "utf8"));
      if (state && state.isUnlocked === true) {
        const { verifyPayloadSignature, isValidEntitlementTimestamp } = require("./entitlements.cjs");
        const hasFields =
          state.hasCommunityFeedback === true &&
          state.machineGuid === machineGuid &&
          typeof state._sig === "string" &&
          state._sig.length > 0;

        if (hasFields && verifyPayloadSignature(state, null, app) && isValidEntitlementTimestamp(state.updatedAt)) {
          return {
            isUnlocked: true,
            status: "APROVADO",
            unlockedAt: state.unlockedAt,
            discordTag: state.discordTag,
            requestId: state.requestId,
          };
        }
        return { isUnlocked: false, status: "BLOQUEADO", reason: "InvalidOrExpiredSignature" };
      }
    }
  } catch (err) {
    console.error("[CommunityUnlock] Erro ao ler unlock-state.json:", err);
    return { isUnlocked: false, status: "BLOQUEADO", reason: "ReadError" };
  }

  if (isCommunityEntitledViaSignedCache(app)) {
    return { isUnlocked: true, status: "APROVADO", source: "SITE_SYNC" };
  }

  return { isUnlocked: false, status: "BLOQUEADO" };
}

function isCommunityUnlocked(app) {
  const now = Date.now();
  if (cachedUnlockState && now - lastStateCheck < 5000) {
    return cachedUnlockState.isUnlocked === true;
  }
  const state = readUnlockState(app);
  cachedUnlockState = state;
  lastStateCheck = now;
  return state.isUnlocked === true;
}

function registerCommunityUnlockHandlers(ipcMain, app) {
  // Atualiza MachineGuid assíncrono em background sem bloquear startup
  setImmediate(() => {
    refreshMachineGuidAsync().catch(() => {});
  });

  ipcMain.handle("unlock:get-status", async () => {
    const machineGuid = await refreshMachineGuidAsync();
    const unlockState = readUnlockState(app);
    cachedUnlockState = unlockState;
    lastStateCheck = Date.now();

    const data = getRequestsData(app);
    const myRequest =
      data.requests
        .filter((r) => r.machineGuid === machineGuid)
        .sort((a, b) => new Date(b.submittedAt) - new Date(a.submittedAt))[0] || null;

    let currentStatus = "BLOQUEADO";
    if (unlockState.isUnlocked) currentStatus = "APROVADO";
    else if (myRequest) currentStatus = myRequest.status;

    return {
      ok: true,
      isUnlocked: unlockState.isUnlocked === true,
      status: currentStatus,
      machineGuidMasked: `${machineGuid.slice(0, 8)}...${machineGuid.slice(-4)}`,
      currentRequest: myRequest,
      config: {
        discordInvite: data.config.discordInvite,
        feedbackChannel: data.config.feedbackChannel,
        instructions: data.config.instructions,
      },
      stats: data.stats,
    };
  });

  ipcMain.handle("unlock:open-discord", async () => {
    const data = getRequestsData(app);
    // Convites salvos antes de 7.6.7 apontam para um link que expirou.
    const saved = data.config.discordInvite;
    const candidate = saved && !/VPS2ERa2w/i.test(saved) ? saved : DEFAULT_CONFIG.discordInvite;
    const inviteUrl = isValidDiscordInviteUrl(candidate) ? candidate : DEFAULT_CONFIG.discordInvite;

    data.stats.inviteClicks = (data.stats.inviteClicks || 0) + 1;
    data.auditLog.unshift({
      timestamp: new Date().toISOString(),
      action: "DISCORD_INVITE_CLICKED",
      details: `Usuário abriu o convite oficial: ${inviteUrl}`,
    });
    saveRequestsData(data, app);

    try {
      if (shell && typeof shell.openExternal === "function") {
        await shell.openExternal(inviteUrl);
      }
      return { ok: true, opened: true, inviteUrl };
    } catch (err) {
      return { ok: false, opened: false, inviteUrl, error: err.message };
    }
  });

  ipcMain.handle("unlock:submit-request", async (_event, payload = {}) => {
    const now = Date.now();
    const isTest = process.env.NODE_ENV === "test";
    if (!isTest && now - lastSubmissionTime < 10_000) {
      return { ok: false, error: "Aguarde alguns segundos antes de enviar uma nova solicitação." };
    }

    const discordTag = String(payload?.discordTag || "").trim();
    const messageLink = String(payload?.messageLink || "").trim();
    const feedbackType = String(payload?.feedbackType || "neutro").trim();
    const comment = String(payload?.comment || "").trim();

    if (!discordTag || discordTag.length < 2) {
      return { ok: false, error: "Informe seu usuário ou tag do Discord válido." };
    }
    if (!messageLink || messageLink.length < 5) {
      return { ok: false, error: "Informe o link ou ID da sua mensagem enviada no canal de feedback." };
    }

    const machineGuid = await refreshMachineGuidAsync();
    const data = getRequestsData(app);

    const requestId = `req-${Date.now().toString(36)}-${crypto.randomBytes(3).toString("hex")}`;
    const newRequest = {
      id: requestId,
      machineGuid,
      discordTag,
      messageLink,
      feedbackType,
      comment,
      status: "VALIDANDO",
      rejectionReason: null,
      submittedAt: new Date().toISOString(),
      reviewedAt: null,
      reviewer: null,
    };

    data.requests = data.requests.filter((r) => !(r.machineGuid === machineGuid && r.status === "VALIDANDO"));
    data.requests.unshift(newRequest);
    data.stats.requestsCount = (data.stats.requestsCount || 0) + 1;
    data.stats.pendingCount = data.requests.filter((r) => r.status === "VALIDANDO").length;
    data.auditLog.unshift({
      timestamp: new Date().toISOString(),
      action: "FEEDBACK_SUBMITTED",
      details: `Solicitação ${requestId} criada (${feedbackType}) — aguardando validação no servidor.`,
    });

    saveRequestsData(data, app);
    lastSubmissionTime = now;

    if (!isTest) {
      try {
        const authDesktop = require("./authDesktop.cjs");
        const session = typeof authDesktop.readSecureSession === "function" ? authDesktop.readSecureSession(app) : null;
        if (session && session.sessionToken) {
          const apiBase = require("./_serverUrl.cjs").API_URL;
          if (typeof authDesktop.ensureLocalBackendRunning === "function") {
            await authDesktop.ensureLocalBackendRunning(app).catch(() => false);
          }

          const { guildId, channelId, messageId } = parseDiscordMessageLink(messageLink);
          const verifyRes = await fetch(`${apiBase}/api/community/verify-feedback`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${session.sessionToken}`,
            },
            body: JSON.stringify({
              guildId,
              channelId,
              messageId,
              feedbackContent: comment || messageLink,
            }),
            signal: AbortSignal.timeout(8000),
          });

          const verifyBody = await verifyRes.json().catch(() => null);
          if (verifyRes.ok && verifyBody?.ok) {
            if (verifyBody.signedEntitlements) {
              const entitlementsMod = require("./entitlements.cjs");
              if (typeof entitlementsMod.saveVerifiedEntitlements === "function") {
                entitlementsMod.saveVerifiedEntitlements(verifyBody.signedEntitlements, app);
              }
              invalidateCommunityCache();
            }

            newRequest.status = "APROVADO";
            newRequest.reviewedAt = new Date().toISOString();
            newRequest.reviewer = "SERVER_VERIFIED";
            data.stats.validatedCount = (data.stats.validatedCount || 0) + 1;
            data.stats.unlockedCount = (data.stats.unlockedCount || 0) + 1;
            data.stats.pendingCount = data.requests.filter((r) => r.status === "VALIDANDO").length;
            data.auditLog.unshift({
              timestamp: new Date().toISOString(),
              action: "FEEDBACK_VERIFIED",
              details: `Solicitação ${requestId} validada automaticamente pelo servidor.`,
            });
            saveRequestsData(data, app);

            return {
              ok: true,
              approved: true,
              isUnlocked: true,
              request: newRequest,
              message: verifyBody.message || "Feedback validado pelo servidor! Benefícios Supremacy desbloqueados.",
            };
          }

          if (verifyRes.status >= 400 && verifyRes.status < 500 && verifyBody && (verifyBody.code || verifyBody.error || verifyBody.message)) {
            const errMsg = verifyBody.message || verifyBody.error || "Falha ao validar feedback no servidor.";
            newRequest.serverMessage = errMsg;
            if (verifyBody.code === "DISCORD_NOT_LINKED" || verifyBody.code === "MESSAGE_NOT_FOUND") {
              newRequest.status = "PENDENTE_DISCORD";
            }
            saveRequestsData(data, app);
            return {
              ok: false,
              code: verifyBody.code || "VERIFY_FAILED",
              error: errMsg,
              request: newRequest,
            };
          }
        }
      } catch (err) {
        console.warn("[CommunityUnlock] Backend indisponível; solicitação mantida na fila local:", err?.message || err);
      }
    }

    return {
      ok: true,
      request: newRequest,
      message: "Feedback registrado! A validação é realizada pelo servidor após conferência no Discord Supremacy.",
    };
  });

  ipcMain.handle("unlock:recheck-status", async () => {
    const machineGuid = await refreshMachineGuidAsync();
    let unlockState = readUnlockState(app);

    if (process.env.NODE_ENV !== "test" && !unlockState.isUnlocked) {
      try {
        const authDesktop = require("./authDesktop.cjs");
        const session = typeof authDesktop.readSecureSession === "function" ? authDesktop.readSecureSession(app) : null;
        if (session && session.sessionToken) {
          const apiBase = require("./_serverUrl.cjs").API_URL;
          if (typeof authDesktop.ensureLocalBackendRunning === "function") {
            await authDesktop.ensureLocalBackendRunning(app).catch(() => false);
          }
          const verifyRes = await fetch(`${apiBase}/api/auth/verify-session`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${session.sessionToken}`,
            },
            body: JSON.stringify({ sessionToken: session.sessionToken }),
            signal: AbortSignal.timeout(4000),
          });
          const verifyBody = await verifyRes.json().catch(() => null);
          if (verifyRes.ok && verifyBody?.signedEntitlements) {
            const entitlementsMod = require("./entitlements.cjs");
            if (typeof entitlementsMod.saveVerifiedEntitlements === "function") {
              entitlementsMod.saveVerifiedEntitlements(verifyBody.signedEntitlements, app);
            }
            invalidateCommunityCache();
            unlockState = readUnlockState(app);
          }
        }
      } catch (_) {}
    }

    cachedUnlockState = unlockState;
    lastStateCheck = Date.now();

    const data = getRequestsData(app);
    const myRequest =
      data.requests
        .filter((r) => r.machineGuid === machineGuid)
        .sort((a, b) => new Date(b.submittedAt) - new Date(a.submittedAt))[0] || null;

    if (unlockState.isUnlocked && myRequest && myRequest.status !== "APROVADO") {
      myRequest.status = "APROVADO";
      myRequest.reviewedAt = myRequest.reviewedAt || new Date().toISOString();
      myRequest.reviewer = myRequest.reviewer || "SERVER_SYNC";
      data.stats.pendingCount = data.requests.filter((r) => r.status === "VALIDANDO").length;
      saveRequestsData(data, app);
    }

    let currentStatus = "BLOQUEADO";
    if (unlockState.isUnlocked) currentStatus = "APROVADO";
    else if (myRequest) currentStatus = myRequest.status;

    return {
      ok: true,
      isUnlocked: unlockState.isUnlocked === true,
      status: currentStatus,
      currentRequest: myRequest,
    };
  });
}

module.exports = {
  getMachineGuid,
  refreshMachineGuidAsync,
  isValidDiscordInviteUrl,
  parseDiscordMessageLink,
  isCommunityUnlocked,
  readUnlockState,
  invalidateCommunityCache,
  registerCommunityUnlockHandlers,
};
