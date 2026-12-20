// ============================================================
// RAUL OTIMIZAÇÃO x SUPREMACY — COMMUNITY FEEDBACK SERVICE
// backend/src/services/communityService.js
//
// Segurança:
// - Exige guildId e channelId explícitos correspondendo ao servidor/canal oficial
// - Quando DISCORD_BOT_TOKEN (ou verifier injetado) está configurado, valida
//   autoria e conteúdo real na API do Discord; caso contrário grava status PENDING
//   para análise em vez de autoaprovar desbloqueio
// ============================================================

const { getDatabase } = require("../db/database.js");

const DEFAULT_SUPREMACY_GUILD_ID = "108392183921820160";
const DEFAULT_FEEDBACK_CHANNEL_ID = "109827361524312890";

function getSupremacyGuildId() {
  return process.env.SUPREMACY_GUILD_ID || DEFAULT_SUPREMACY_GUILD_ID;
}

function getFeedbackChannelId() {
  return process.env.FEEDBACK_CHANNEL_ID || DEFAULT_FEEDBACK_CHANNEL_ID;
}

async function defaultDiscordMessageVerifier({ channelId, messageId, discordId }) {
  const botToken = process.env.DISCORD_BOT_TOKEN;
  if (!botToken || botToken.startsWith("seu_")) {
    return { checked: false, status: "PENDING" };
  }

  const url = `https://discord.com/api/v10/channels/${encodeURIComponent(channelId)}/messages/${encodeURIComponent(messageId)}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bot ${botToken}` },
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) {
    return {
      checked: true,
      valid: false,
      code: "DISCORD_MESSAGE_NOT_FOUND",
      message: "Mensagem não encontrada no canal oficial #feedback-raul.",
    };
  }

  const msg = await res.json();
  if (!msg?.author || msg.author.bot || String(msg.author.id) !== String(discordId)) {
    return {
      checked: true,
      valid: false,
      code: "AUTHOR_MISMATCH",
      message: "O autor da mensagem no Discord não corresponde à conta autenticada.",
    };
  }

  if (String(msg.content || "").trim().length < 10) {
    return {
      checked: true,
      valid: false,
      code: "FEEDBACK_TOO_SHORT",
      message: "A mensagem original no Discord precisa ter pelo menos 10 caracteres.",
    };
  }

  return { checked: true, valid: true, content: msg.content };
}

class CommunityService {
  constructor(db, options = {}) {
    this.db = db || getDatabase();
    this.discordVerifier = options.discordVerifier || defaultDiscordMessageVerifier;
  }

  isUserUnlocked(userId) {
    const feedback = this.db.getFeedbackByUserId(userId);
    return !!feedback;
  }

  async verifyFeedbackSubmission({
    userId,
    discordId,
    guildId,
    channelId,
    messageId,
    feedbackContent,
  }) {
    if (!userId || !discordId || !messageId || !guildId || !channelId) {
      return {
        ok: false,
        code: "MISSING_DATA",
        message: "userId, discordId, guildId, channelId e messageId são obrigatórios.",
      };
    }

    const expectedGuildId = getSupremacyGuildId();
    const expectedChannelId = getFeedbackChannelId();

    if (String(guildId) !== expectedGuildId) {
      this.db.logAudit("SUPREMACY_INVALID_GUILD", userId, { guildId, expected: expectedGuildId });
      return {
        ok: false,
        code: "INVALID_GUILD",
        message: "A mensagem deve ser enviada dentro do servidor oficial da Supremacy.",
      };
    }

    if (String(channelId) !== expectedChannelId) {
      this.db.logAudit("SUPREMACY_INVALID_CHANNEL", userId, { channelId, expected: expectedChannelId });
      return {
        ok: false,
        code: "INVALID_CHANNEL",
        message: "O feedback deve ser publicado exclusivamente no canal #feedback-raul.",
      };
    }

    const cleanText = String(feedbackContent || "").trim();
    if (cleanText.length < 10) {
      return {
        ok: false,
        code: "FEEDBACK_TOO_SHORT",
        message: "O feedback deve conter pelo menos 10 caracteres expressando sua opinião real.",
      };
    }

    const existing = this.db.getFeedbackByMessageId(messageId);
    if (existing) {
      return {
        ok: false,
        code: "DUPLICATE_MESSAGE",
        message: "Esta mensagem de feedback já foi utilizada para desbloqueio anterior.",
      };
    }

    // Verificação real na API do Discord quando configurada (ou injetada)
    const verification = await this.discordVerifier({
      userId,
      discordId,
      guildId,
      channelId,
      messageId,
      feedbackContent: cleanText,
    });

    if (verification.checked && !verification.valid) {
      return {
        ok: false,
        code: verification.code || "DISCORD_VERIFICATION_FAILED",
        message: verification.message || "Falha ao validar mensagem no Discord.",
      };
    }

    const finalStatus = verification.checked ? "APPROVED" : "PENDING";

    const recordResult = this.db.recordSupremacyFeedback({
      user_id: userId,
      discord_id: discordId,
      guild_id: guildId,
      channel_id: channelId,
      message_id: messageId,
      feedback_text: verification.content || cleanText,
      status: finalStatus,
    });

    if (!recordResult.ok) {
      return recordResult;
    }

    if (finalStatus !== "APPROVED") {
      return {
        ok: true,
        pending: true,
        status: "PENDING",
        message: "Feedback registrado em fila para validação comunitária (DISCORD_BOT_TOKEN não configurado).",
        unlockedFeatures: [],
        feedback: recordResult.feedback,
      };
    }

    return {
      ok: true,
      status: "APPROVED",
      message: "Feedback validado com sucesso! Memória RAM e Hardware e BIOS liberados permanentemente.",
      unlockedFeatures: [
        { key: "community.memory_ram", name: "Memória RAM", status: "UNLOCKED" },
        { key: "community.hardware_bios", name: "Hardware e BIOS", status: "UNLOCKED" },
      ],
      feedback: recordResult.feedback,
    };
  }
}

module.exports = {
  CommunityService,
  getSupremacyGuildId,
  getFeedbackChannelId,
  get SUPREMACY_GUILD_ID() {
    return getSupremacyGuildId();
  },
  get FEEDBACK_CHANNEL_ID() {
    return getFeedbackChannelId();
  },
};
