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

function getWebhookSecret(value = process.env.PAYMENT_WEBHOOK_SECRET) {
  const secret = typeof value === "string" ? value.trim() : "";
  return secret && secret !== "substitua_pelo_segredo_hmac_do_gateway" ? secret : null;
}

class PaymentService {
  constructor(db, options = {}) {
    this.db = db || getDatabase();
    this.webhookSecret = getWebhookSecret(options.webhookSecret);
  }

  /**
   * Valida a assinatura HMAC-SHA256 do webhook sobre o Buffer exato da requisição
   */
  verifySignature(rawBody, signature, secret = this.webhookSecret) {
    if (!secret || typeof signature !== "string" || rawBody === undefined || rawBody === null) return false;
    try {
      const normalizedSig = signature.trim().replace(/^sha256=/i, "");
      if (!/^[a-f0-9]{64}$/.test(normalizedSig)) return false;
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

    // Requisições não autenticadas não devem alterar o banco nem o histórico de auditoria.
    // Respostas HTTP 401/503 continuam disponíveis para monitoramento no servidor/proxy.
    const activeSecret = this.webhookSecret;
    if (!activeSecret) {
      return {
        ok: false,
        code: "WEBHOOK_SECRET_NOT_CONFIGURED",
        message: "PAYMENT_WEBHOOK_SECRET não configurado no servidor.",
      };
    }

    if (!signature || rawBody === null || rawBody === undefined) {
      return {
        ok: false,
        code: "INVALID_SIGNATURE",
        message: "Assinatura HMAC obrigatória ausente.",
      };
    }

    const isValid = this.verifySignature(rawBody, signature, activeSecret);
    if (!isValid) {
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
    if (existing && (existing.user_id !== userId || existing.gateway_name !== gatewayName ||
        (existing.status === "COMPLETED" && ["PENDING", "FAILED"].includes(normalizedStatus)))) {
      return { ok: false, code: "INVALID_STATE_TRANSITION", message: "Transação incompatível com o histórico de pagamentos." };
    }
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
