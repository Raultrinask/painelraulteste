// ============================================================
// RAUL OTIMIZAÇÃO — PAYMENT SERVICE & WEBHOOK PROCESSOR
// backend/src/services/paymentService.js
//
// - Assinatura HMAC-SHA256 OBRIGATÓRIA sobre o corpo bruto (rawBody Buffer/string)
// - Comparação constante via crypto.timingSafeEqual
// - Falha fechada (fail-closed) se segredo ou assinatura estiverem ausentes
// ============================================================

const crypto = require("crypto");
const { getDatabase } = require("../db/database.js");

function getWebhookSecret() {
  const envSecret = process.env.PAYMENT_WEBHOOK_SECRET;
  if (envSecret && envSecret.trim().length > 0) {
    return envSecret.trim();
  }
  return null;
}

class PaymentService {
  constructor(db, options = {}) {
    this.db = db || getDatabase();
    this.webhookSecret = options.webhookSecret || getWebhookSecret();
  }

  /**
   * Valida a assinatura HMAC-SHA256 do webhook sobre o Buffer exato da requisição
   */
  verifySignature(rawBody, signature, secret = this.webhookSecret) {
    if (!secret || !signature || rawBody === undefined || rawBody === null) return false;
    try {
      const normalizedSig = String(signature).trim().replace(/^sha256=/i, "");
      const bodyBuffer = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), "utf8");
      const expectedHex = crypto.createHmac("sha256", secret).update(bodyBuffer).digest("hex");

      const expectedBuf = Buffer.from(expectedHex, "utf8");
      const receivedBuf = Buffer.from(normalizedSig, "utf8");
      if (expectedBuf.length !== receivedBuf.length) return false;

      return crypto.timingSafeEqual(expectedBuf, receivedBuf);
    } catch (_) {
      return false;
    }
  }

  /**
   * Processador de eventos de Webhook unificado, autenticado por HMAC e idempotente
   */
  async processWebhookEvent({
    transactionId,
    userId,
    gatewayName = "generic_gateway",
    amountCents = 0,
    currency = "BRL",
    eventStatus,
    paymentMethod = "pix",
    rawPayload = null,
    signature = null,
    rawBody = null,
    timestamp = null,
  }) {
    if (!transactionId || !userId) {
      return {
        ok: false,
        code: "INVALID_PAYLOAD",
        message: "ID de transação e ID de usuário são obrigatórios.",
      };
    }

    const activeSecret = this.webhookSecret || getWebhookSecret();
    if (!activeSecret) {
      this.db.logAudit("WEBHOOK_SECRET_MISSING", userId, { transactionId, gatewayName });
      return {
        ok: false,
        code: "WEBHOOK_SECRET_NOT_CONFIGURED",
        message: "PAYMENT_WEBHOOK_SECRET não configurado no servidor.",
      };
    }

    if (!signature || rawBody === null || rawBody === undefined) {
      this.db.logAudit("WEBHOOK_SIGNATURE_MISSING", userId, { transactionId, gatewayName });
      return {
        ok: false,
        code: "INVALID_SIGNATURE",
        message: "Assinatura HMAC obrigatória ausente.",
      };
    }

    const isValid = this.verifySignature(rawBody, signature, activeSecret);
    if (!isValid) {
      this.db.logAudit("WEBHOOK_SIGNATURE_FAILED", userId, { transactionId, gatewayName });
      return {
        ok: false,
        code: "INVALID_SIGNATURE",
        message: "Assinatura do webhook inválida.",
      };
    }

    if (timestamp !== null && timestamp !== undefined && String(timestamp).trim() !== "") {
      const rawTs = String(timestamp).trim();
      let tsMs = NaN;
      if (/^\d{10,13}$/.test(rawTs)) {
        const num = Number(rawTs);
        tsMs = rawTs.length <= 10 ? num * 1000 : num;
      } else {
        tsMs = Date.parse(rawTs);
      }
      const deltaMs = Date.now() - tsMs;
      if (!Number.isFinite(tsMs) || deltaMs > 300_000 || deltaMs < -60_000) {
        return {
          ok: false,
          code: "REPLAY_EXPIRED",
          message: "Timestamp do webhook expirado ou inválido.",
        };
      }
    }

    const statusMap = {
      PAID: "COMPLETED",
      SUCCEEDED: "COMPLETED",
      COMPLETED: "COMPLETED",
      REFUNDED: "REFUNDED",
      CHARGED_BACK: "CHARGEBACK",
      CHARGEBACK: "CHARGEBACK",
      FAILED: "FAILED",
      PENDING: "PENDING",
      WAITING: "PENDING",
    };
    const rawStatusKey = String(eventStatus || "").trim().toUpperCase();
    if (!Object.hasOwn(statusMap, rawStatusKey)) {
      return {
        ok: false,
        code: "INVALID_STATUS",
        message: "Status de evento de pagamento inválido.",
      };
    }
    const normalizedStatus = statusMap[rawStatusKey];

    const targetUser = this.db.getUserById(userId);
    if (!targetUser) {
      return {
        ok: false,
        code: "USER_NOT_FOUND",
        message: "Usuário não encontrado para esta transação.",
      };
    }

    const existing = this.db.getPurchaseById(transactionId);
    if (existing && existing.status === normalizedStatus) {
      return {
        ok: true,
        idempotent: true,
        message: "Evento duplicado já processado anteriormente.",
        purchase: existing,
      };
    }

    if (existing && (existing.status === "REFUNDED" || existing.status === "CHARGEBACK")) {
      return {
        ok: false,
        code: "INVALID_STATE_TRANSITION",
        message: "Não é permitido alterar uma transação já estornada ou em chargeback.",
      };
    }

    const result = this.db.recordPurchase({
      id: transactionId,
      user_id: userId,
      gateway_name: gatewayName,
      amount_cents: amountCents,
      currency,
      status: normalizedStatus,
      payment_method: paymentMethod,
      raw_payload: rawPayload,
    });

    const user = this.db.getUserById(userId);

    return {
      ok: true,
      idempotent: false,
      isNew: result.isNew,
      status: normalizedStatus,
      currentPlan: user?.plan || "FREE",
      purchase: result.purchase,
    };
  }

  getUserPurchases(userId) {
    const all = Object.values(this.db.data.purchases);
    return all.filter((p) => p.user_id === userId);
  }
}

module.exports = {
  PaymentService,
  getWebhookSecret,
};
