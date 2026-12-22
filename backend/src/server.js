// ============================================================
// RAUL OTIMIZAÇÃO — HTTP BACKEND SERVER (HARDENED)
// backend/src/server.js
//
// - Carrega backend/.env automaticamente (sem sobrescrever env já definida)
// - Coleta corpo bruto em Buffer[] preservando integridade de assinaturas HMAC
// - Responde HTTP 413 para payloads > 2MB
// - Rate limiting em janela deslizante por IP (específico para auth/webhooks)
// - Repassa req.rawBody e query (via WHATWG URL) para o router
// ============================================================

const http = require("http");
const net = require("net");
const fs = require("fs");
const path = require("path");
const { createApiRouter } = require("./routes/api.js");

const MAX_BODY_BYTES = 2 * 1024 * 1024;
const DEFAULT_ENV_PATH = path.resolve(__dirname, "../.env");

function loadEnvFile(envPath = DEFAULT_ENV_PATH) {
  try {
    if (!fs.existsSync(envPath)) return false;
    const raw = fs.readFileSync(envPath, "utf8");
    for (const rawLine of raw.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const eqIdx = line.indexOf("=");
      if (eqIdx <= 0) continue;
      const key = line.slice(0, eqIdx).trim();
      if (!key || Object.hasOwn(process.env, key)) continue;
      let val = line.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        const quote = val[0];
        val = val.slice(1, -1);
        if (quote === '"') {
          val = val.replace(/\\n/g, "\n");
        }
      }
      process.env[key] = val;
    }
    return true;
  } catch (err) {
    console.warn("[Raul Backend] Aviso ao ler .env:", err?.message || err);
    return false;
  }
}

function resolveCorsOrigin(req) {
  const requestOrigin = typeof req?.headers?.origin === "string"
    ? req.headers.origin.trim().replace(/\/+$/, "")
    : "";
  if (!requestOrigin) return "*";

  const raw =
    process.env.ALLOWED_ORIGINS ||
    [process.env.FRONTEND_URL, "http://localhost:5173", "http://127.0.0.1:3001", "http://localhost:3001"]
      .filter(Boolean)
      .join(",");
  const allowedOrigins = new Set(
    raw
      .split(",")
      .map((item) => item.trim().replace(/\/+$/, ""))
      .filter(Boolean)
  );
  if (allowedOrigins.has(requestOrigin)) return requestOrigin;

  // Localhost não é confiável só por ser localhost: requer allowlist explícita.
  return null;
}

// A connection's peer is authoritative unless it is an explicitly trusted proxy.
// A well-configured reverse proxy appends the real client address on the right;
// the first X-Forwarded-For entry is untrusted user input.
function normalizeIp(input) {
  const raw = String(input || "").trim();
  const ip = raw.startsWith("::ffff:") ? raw.slice(7) : raw;
  return net.isIP(ip) ? ip : null;
}

function clientIpFromRequest(req) {
  const peer = normalizeIp(req?.socket?.remoteAddress) || "unknown";
  if (process.env.TRUST_PROXY !== "1") return peer;
  const trustedPeers = new Set(
    (process.env.TRUSTED_PROXY_IPS || "127.0.0.1,::1")
      .split(",").map(normalizeIp).filter(Boolean)
  );
  if (!trustedPeers.has(peer)) return peer;
  const forwarded = req?.headers?.["x-forwarded-for"];
  if (typeof forwarded !== "string" || forwarded.length > 2048) return peer;
  return normalizeIp(forwarded.split(",").at(-1)) || peer;
}

function createRateLimiter() {
  const buckets = new Map();

  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, timestamps] of buckets.entries()) {
      const fresh = timestamps.filter((t) => now - t < 60_000);
      if (fresh.length === 0) buckets.delete(key);
      else buckets.set(key, fresh);
    }
  }, 60_000);
  if (typeof cleanupTimer.unref === "function") cleanupTimer.unref();

  function checkLimit(ip, pathname) {
    let bucketType = "general";
    let limit = 120;

    if (["/api/auth/device-code", "/auth/desktop-authorize", "/auth/discord/start", "/api/auth/device-confirm"].includes(pathname)) {
      bucketType = "pairing";
      limit = 15;
    } else if (pathname === "/api/auth/device-poll") {
      bucketType = "device-poll";
      limit = 60;
    } else if (
      pathname.startsWith("/api/auth/") ||
      pathname.startsWith("/auth/") ||
      pathname.startsWith("/api/webhooks/") ||
      pathname.startsWith("/api/admin/")
    ) {
      bucketType = "sensitive";
      limit = 30;
    }

    const key = `${ip}:${bucketType}`;
    const now = Date.now();
    const prev = (buckets.get(key) || []).filter((t) => now - t < 60_000);
    if (prev.length >= limit) {
      return false;
    }
    prev.push(now);
    buckets.set(key, prev);
    return true;
  }

  return {
    checkLimit,
    stop() {
      clearInterval(cleanupTimer);
    },
  };
}

function startServer(portOrOptions, customDb = null, options = {}) {
  let requestedPort = portOrOptions;
  let resolvedDb = customDb;
  let resolvedOptions = options || {};

  if (portOrOptions && typeof portOrOptions === "object" && !Array.isArray(portOrOptions)) {
    resolvedOptions = portOrOptions;
    requestedPort = resolvedOptions.port;
    resolvedDb = resolvedOptions.db || null;
  }

  if (resolvedOptions.loadEnv === true || (resolvedOptions.loadEnv !== false && process.env.NODE_ENV !== "test")) {
    loadEnvFile(resolvedOptions.envPath || DEFAULT_ENV_PATH);
  }

  // O portal e o Electron precisam resolver o mesmo caminho, inclusive com outro cwd.
  if (!resolvedDb && !resolvedOptions.dbPath && (process.env.DATABASE_PATH || resolvedOptions.envPath)) {
    const base = path.dirname(path.resolve(resolvedOptions.envPath || DEFAULT_ENV_PATH));
    resolvedOptions = { ...resolvedOptions, dbPath: path.resolve(base, process.env.DATABASE_PATH || "data/database.json") };
  }

  const effectivePort =
    requestedPort !== undefined && requestedPort !== null
      ? Number(requestedPort)
      : parseInt(process.env.PORT || "3001", 10);
  const bindHost = resolvedOptions.host || process.env.HOST || "127.0.0.1";

  const router = createApiRouter(resolvedDb, resolvedOptions);
  const rateLimiter = createRateLimiter();

  const server = http.createServer((req, res) => {
    let pathname = "/";
    let query = {};
    try {
      const parsedUrl = new URL(req.url || "/", `http://${req.headers?.host || "127.0.0.1"}`);
      pathname = parsedUrl.pathname || "/";
      query = Object.fromEntries(parsedUrl.searchParams.entries());
    } catch (_) {
      pathname = String(req.url || "/").split("?")[0] || "/";
    }

    const method = (req.method || "GET").toUpperCase();
    const clientIp = clientIpFromRequest(req);
    req.clientIp = clientIp;

    if (!resolvedOptions.disableRateLimit && !rateLimiter.checkLimit(clientIp, pathname)) {
      const corsOrigin = resolveCorsOrigin(req);
      const rateHeaders = {
        "Content-Type": "application/json; charset=utf-8",
        "Retry-After": "60",
        Vary: "Origin",
      };
      if (corsOrigin) {
        rateHeaders["Access-Control-Allow-Origin"] = corsOrigin;
      }
      res.writeHead(429, rateHeaders);
      res.end(JSON.stringify({ ok: false, error: "Muitas requisições. Tente novamente em instantes." }));
      return;
    }

    const chunks = [];
    let totalBytes = 0;
    let aborted = false;
    const bodyLimit = ["/api/auth/device-code", "/api/auth/device-poll", "/api/auth/device-confirm",
      "/api/auth/pull-latest"].includes(pathname) ? 16 * 1024 : MAX_BODY_BYTES;
    function rejectLargeBody() {
      aborted = true;
      chunks.length = 0;
      if (!res.headersSent && !res.writableEnded) {
        res.writeHead(413, { "Content-Type": "application/json; charset=utf-8", Connection: "close" });
        res.end(JSON.stringify({ ok: false, error: "Payload excede o limite desta rota." }));
      }
      req.resume();
    }

    req.on("error", () => {
      aborted = true;
      if (!res.headersSent && !res.writableEnded) {
        try {
          res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: "Erro ao ler corpo da requisição." }));
        } catch (_) {}
      }
    });

    if (Number(req.headers["content-length"]) > bodyLimit) {
      rejectLargeBody();
      return;
    }

    req.on("data", (chunk) => {
      if (aborted) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.length;
      if (totalBytes > bodyLimit) {
        rejectLargeBody();
        return;
      }
      chunks.push(buf);
    });

    req.on("end", async () => {
      if (aborted) return;
      try {
        const rawBuffer = Buffer.concat(chunks);
        req.rawBody = rawBuffer;
        const rawText = rawBuffer.toString("utf8");

        let body = {};
        if (rawText.trim()) {
          try {
            body = JSON.parse(rawText);
          } catch (_) {
            const contentType = String(req.headers["content-type"] || "");
            if (contentType.includes("application/json")) {
              if (!res.headersSent && !res.writableEnded) {
                res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
                res.end(JSON.stringify({ ok: false, error: "JSON inválido no corpo da requisição." }));
              }
              return;
            }
            body = rawText;
          }
        }

        await router(req, res, pathname, method, body, req.headers, query);
      } catch (err) {
        console.error("[Raul Backend] Erro inesperado ao processar requisição:", err?.message || err);
        if (!res.headersSent && !res.writableEnded) {
          try {
            res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ ok: false, error: "Erro interno no servidor." }));
          } catch (_) {}
        }
      }
    });
  });

  server.once("close", () => {
    rateLimiter.stop();
  });

  return new Promise((resolve, reject) => {
    const onError = (err) => reject(err);
    server.once("error", onError);
    server.listen(effectivePort, bindHost, () => {
      server.removeListener("error", onError);
      if (process.env.NODE_ENV !== "test") {
        console.log(`[Raul Backend] Servidor ativo em http://${bindHost}:${server.address().port}`);
      }
      resolve(server);
    });
  });
}

if (require.main === module) {
  loadEnvFile();
  startServer().catch((err) => {
    console.error("[Raul Backend] Falha ao iniciar servidor:", err?.message || err);
    process.exit(1);
  });
}

module.exports = {
  startServer,
  loadEnvFile,
  clientIpFromRequest,
  resolveCorsOrigin,
};
