// ============================================================
// RAUL OTIMIZAÇÃO — REST API ROUTER (HARDENED)
// backend/src/routes/api.js
//
// Endpoints de autenticação, webhooks HMAC, desbloqueio comunitário
// e entitlements assinados com Ed25519.
// ============================================================

const crypto = require("crypto");
const { getDatabase } = require("../db/database.js");
const { AuthService, getDiscordOAuthConfig, buildDiscordAuthorizeUrl } = require("../services/authService.js");
const { PaymentService } = require("../services/paymentService.js");
const { CommunityService } = require("../services/communityService.js");
const { EntitlementsService } = require("../services/entitlementsService.js");

function verifyAdminKey(headers = {}, options = {}) {
  const configured = String(options.adminApiKey ?? process.env.ADMIN_API_KEY ?? "").trim();
  if (!configured || configured.startsWith("substitua_") || configured.length < 16) {
    return { ok: false, status: 503, error: "ADMIN_API_KEY não configurada no servidor." };
  }
  const received = String(headers["x-admin-key"] || "").trim();
  if (!received) {
    return { ok: false, status: 401, error: "Cabeçalho X-Admin-Key obrigatório." };
  }
  const a = Buffer.from(configured, "utf8");
  const b = Buffer.from(received, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, status: 401, error: "Chave administrativa inválida." };
  }
  return { ok: true };
}

function renderAdminHtmlPage() {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Painel Administrativo — Raul Otimização</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; min-height: 100vh; background: #08070d; color: #f5f5f7; font-family: system-ui, -apple-system, sans-serif; padding: 24px; }
    .wrap { max-width: 1020px; margin: 0 auto; display: grid; gap: 18px; }
    .card { background: #111219; border: 1px solid #232533; border-radius: 16px; padding: 20px; }
    h1 { margin: 0 0 6px; font-size: 22px; font-weight: 800; }
    h2 { margin: 0 0 12px; font-size: 15px; font-weight: 700; color: #e2e8f0; }
    p { margin: 0; font-size: 13px; color: #a1a1b2; line-height: 1.5; }
    .row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
    input, select { background: #161722; border: 1px solid #2b2d3c; color: #f5f5f7; border-radius: 10px; padding: 9px 12px; font-size: 13px; }
    input.grow { flex: 1; min-width: 220px; }
    button { border: 0; border-radius: 10px; padding: 9px 14px; font-size: 12px; font-weight: 700; cursor: pointer; transition: opacity .15s; }
    button:hover { opacity: .9; }
    .btn-primary { background: #7a6ceb; color: #fff; }
    .btn-vip { background: #f59e0b; color: #09090b; }
    .btn-free { background: #262938; color: #e2e8f0; }
    .btn-bios { background: #10b981; color: #09090b; }
    .btn-lock { background: #3f2230; color: #fda4af; }
    table { width: 100%; border-collapse: collapse; margin-top: 12px; }
    th, td { text-align: left; padding: 11px 10px; border-bottom: 1px solid #1e202c; font-size: 13px; }
    th { font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: #8c8fa3; }
    .pill { display: inline-block; padding: 3px 9px; border-radius: 999px; font-size: 11px; font-weight: 700; }
    .pill-vip { background: rgba(245, 158, 11, .16); color: #fbbf24; border: 1px solid rgba(245, 158, 11, .35); }
    .pill-free { background: rgba(148, 163, 184, .12); color: #cbd5e1; border: 1px solid rgba(148, 163, 184, .25); }
    .pill-on { background: rgba(16, 185, 129, .15); color: #34d399; border: 1px solid rgba(16, 185, 129, .35); }
    .pill-off { background: rgba(244, 63, 94, .12); color: #fda4af; border: 1px solid rgba(244, 63, 94, .3); }
    .banner { padding: 11px 14px; border-radius: 10px; font-size: 13px; display: none; }
    .banner.ok { display: block; background: rgba(16, 185, 129, .14); border: 1px solid rgba(16, 185, 129, .35); color: #6ee7b7; }
    .banner.err { display: block; background: rgba(244, 63, 94, .14); border: 1px solid rgba(244, 63, 94, .35); color: #fda4af; }
    .muted { color: #8c8fa3; font-size: 12px; }
  </style>
</head>
<body>
  <div class="wrap">
    <section class="card">
      <h1>Administração — Raul Otimização</h1>
      <p>Conceda ou remova <strong>VIP</strong> e destrave/bloqueie as abas <strong>BIOS &amp; Memória RAM</strong> pelo site. O painel desktop sincroniza automaticamente ao focar a janela ou ao clicar em <em>Atualizar Permissões</em> / <em>Verificar status agora</em>.</p>
      <div class="row" style="margin-top:14px;">
        <input id="adminKeyInput" type="password" class="grow" placeholder="Cole aqui sua ADMIN_API_KEY do arquivo backend/.env" />
        <button id="connectBtn" class="btn-primary" type="button">Conectar e Carregar Contas</button>
      </div>
      <div id="statusBanner" class="banner" style="margin-top:12px;"></div>
    </section>

    <section class="card">
      <h2>Criar Conta Manualmente</h2>
      <div class="row">
        <input id="newUsername" type="text" placeholder="Nome / Usuário Discord" />
        <input id="newEmail" type="email" placeholder="E-mail (opcional)" />
        <select id="newPlan"><option value="FREE">FREE</option><option value="VIP">VIP</option></select>
        <button id="createUserBtn" class="btn-primary" type="button">Criar Usuário</button>
      </div>
    </section>

    <section class="card">
      <div class="row" style="justify-content:space-between;">
        <h2 style="margin:0;">Contas Cadastradas</h2>
        <input id="searchInput" type="text" placeholder="Filtrar por nome, Discord ou ID..." />
      </div>
      <div style="overflow-x:auto;">
        <table>
          <thead>
            <tr>
              <th>Usuário / Discord</th>
              <th>Plano</th>
              <th>BIOS &amp; RAM (Supremacy)</th>
              <th>Ações</th>
            </tr>
          </thead>
          <tbody id="usersTbody">
            <tr><td colspan="4" class="muted">Informe a ADMIN_API_KEY acima para listar os usuários.</td></tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>

  <script>
    const keyInput = document.getElementById("adminKeyInput");
    const banner = document.getElementById("statusBanner");
    const tbody = document.getElementById("usersTbody");
    const searchInput = document.getElementById("searchInput");
    let cachedUsers = [];

    try {
      const saved = sessionStorage.getItem("raul_admin_key");
      if (saved) keyInput.value = saved;
    } catch (_) {}

    function showBanner(msg, ok) {
      banner.textContent = msg;
      banner.className = "banner " + (ok ? "ok" : "err");
    }

    function getAdminKey() {
      const val = keyInput.value.trim();
      try {
        if (val) sessionStorage.setItem("raul_admin_key", val);
      } catch (_) {}
      return val;
    }

    async function apiCall(path, method, payload) {
      const key = getAdminKey();
      if (!key) throw new Error("Informe a ADMIN_API_KEY primeiro.");
      const res = await fetch(path, {
        method,
        headers: { "Content-Type": "application/json", "X-Admin-Key": key },
        body: payload ? JSON.stringify(payload) : undefined
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Erro na requisição administrativa.");
      }
      return data;
    }

    function makeCell(text, subtext) {
      const td = document.createElement("td");
      const strong = document.createElement("div");
      strong.style.fontWeight = "700";
      strong.textContent = text;
      td.appendChild(strong);
      if (subtext) {
        const sub = document.createElement("div");
        sub.className = "muted";
        sub.textContent = subtext;
        td.appendChild(sub);
      }
      return td;
    }

    function renderUsers() {
      const q = searchInput.value.trim().toLowerCase();
      const filtered = cachedUsers.filter((u) => {
        if (!q) return true;
        return [u.username, u.discordUsername, u.email, u.id].some((v) => String(v || "").toLowerCase().includes(q));
      });
      tbody.textContent = "";
      if (filtered.length === 0) {
        const tr = document.createElement("tr");
        const td = document.createElement("td");
        td.colSpan = 4;
        td.className = "muted";
        td.textContent = "Nenhuma conta encontrada.";
        tr.appendChild(td);
        tbody.appendChild(tr);
        return;
      }

      for (const u of filtered) {
        const tr = document.createElement("tr");
        const sub = [u.discordUsername ? "Discord: " + u.discordUsername : null, u.email, u.id].filter(Boolean).join(" • ");
        tr.appendChild(makeCell(u.username || "Usuário Raul", sub));

        const planTd = document.createElement("td");
        const planPill = document.createElement("span");
        planPill.className = "pill " + (u.isVip ? "pill-vip" : "pill-free");
        planPill.textContent = u.isVip ? "VIP VITALÍCIO" : "FREE";
        planTd.appendChild(planPill);
        tr.appendChild(planTd);

        const biosTd = document.createElement("td");
        const biosPill = document.createElement("span");
        biosPill.className = "pill " + (u.hasCommunityUnlock ? "pill-on" : "pill-off");
        biosPill.textContent = u.hasCommunityUnlock ? "DESBLOQUEADA" : "BLOQUEADA";
        biosTd.appendChild(biosPill);
        tr.appendChild(biosTd);

        const actTd = document.createElement("td");
        const actRow = document.createElement("div");
        actRow.className = "row";

        const vipBtn = document.createElement("button");
        vipBtn.type = "button";
        vipBtn.className = u.isVip ? "btn-free" : "btn-vip";
        vipBtn.textContent = u.isVip ? "Remover VIP" : "Tornar VIP";
        vipBtn.onclick = async () => {
          try {
            await apiCall("/api/admin/users/plan", "POST", { userId: u.id, plan: u.isVip ? "FREE" : "VIP" });
            showBanner((u.isVip ? "VIP removido" : "VIP concedido") + " para " + u.username + ". O painel sincronizará automaticamente.", true);
            await loadUsers();
          } catch (e) { showBanner(e.message, false); }
        };

        const biosBtn = document.createElement("button");
        biosBtn.type = "button";
        biosBtn.className = u.hasCommunityUnlock ? "btn-lock" : "btn-bios";
        biosBtn.textContent = u.hasCommunityUnlock ? "Bloquear BIOS/RAM" : "Destravar BIOS/RAM";
        biosBtn.onclick = async () => {
          try {
            await apiCall("/api/admin/users/community-unlock", "POST", { userId: u.id, unlocked: !u.hasCommunityUnlock });
            showBanner((u.hasCommunityUnlock ? "BIOS & RAM bloqueadas" : "BIOS & RAM destravadas") + " para " + u.username + ". O painel sincronizará automaticamente.", true);
            await loadUsers();
          } catch (e) { showBanner(e.message, false); }
        };

        actRow.appendChild(vipBtn);
        actRow.appendChild(biosBtn);
        actTd.appendChild(actRow);
        tr.appendChild(actTd);
        tbody.appendChild(tr);
      }
    }

    async function loadUsers() {
      const data = await apiCall("/api/admin/users", "GET");
      cachedUsers = Array.isArray(data.users) ? data.users : [];
      renderUsers();
      showBanner("Conectado! " + cachedUsers.length + " conta(s) carregada(s).", true);
    }

    document.getElementById("connectBtn").onclick = () => loadUsers().catch((e) => showBanner(e.message, false));
    document.getElementById("createUserBtn").onclick = async () => {
      try {
        const username = document.getElementById("newUsername").value.trim();
        const email = document.getElementById("newEmail").value.trim() || null;
        const plan = document.getElementById("newPlan").value;
        if (!username) throw new Error("Informe o nome do usuário.");
        await apiCall("/api/admin/users/create", "POST", { username, email, plan });
        document.getElementById("newUsername").value = "";
        document.getElementById("newEmail").value = "";
        showBanner("Usuário criado com sucesso.", true);
        await loadUsers();
      } catch (e) { showBanner(e.message, false); }
    };
    searchInput.oninput = renderUsers;
    if (keyInput.value.trim()) loadUsers().catch(() => {});
  </script>
</body>
</html>`;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderHtmlPage({ title, heading, bodyHtml, badge = "Raul Otimização" }) {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <style>
    body { margin: 0; min-height: 100vh; background: #08070d; color: #f5f5f7; font-family: system-ui, -apple-system, sans-serif; display: flex; align-items: center; justify-content: center; padding: 24px; }
    .card { width: 100%; max-width: 480px; background: #111219; border: 1px solid #232533; border-radius: 18px; padding: 28px; box-shadow: 0 20px 50px rgba(0, 0, 0, 0.55); }
    .badge { display: inline-block; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #a59bff; background: rgba(122, 108, 235, 0.14); border: 1px solid rgba(122, 108, 235, 0.35); border-radius: 999px; padding: 4px 10px; margin-bottom: 14px; }
    h1 { margin: 0 0 10px; font-size: 20px; font-weight: 800; color: #ffffff; }
    p, li { font-size: 13px; line-height: 1.55; color: #a1a1b2; }
    code { background: #181924; border: 1px solid #2b2d3c; color: #e2e8f0; border-radius: 6px; padding: 2px 6px; font-size: 12px; }
    .btn { display: inline-block; width: 100%; box-sizing: border-box; text-align: center; text-decoration: none; background: #5865F2; color: #ffffff; font-weight: 700; font-size: 14px; padding: 13px 18px; border-radius: 11px; margin-top: 16px; }
    .btn:hover { background: #4752c4; }
    .box { background: #0d0e14; border: 1px solid #232533; border-radius: 12px; padding: 14px; margin-top: 14px; }
    ol { margin: 8px 0 0 18px; padding: 0; }
    li + li { margin-top: 6px; }
  </style>
</head>
<body>
  <main class="card">
    <span class="badge">${escapeHtml(badge)}</span>
    <h1>${escapeHtml(heading)}</h1>
    ${bodyHtml}
  </main>
</body>
</html>`;
}

function getAllowedOrigins() {
  const raw =
    process.env.ALLOWED_ORIGINS ||
    [process.env.FRONTEND_URL, "http://localhost:5173", "http://127.0.0.1:3001", "http://localhost:3001"]
      .filter(Boolean)
      .join(",");
  return new Set(
    raw
      .split(",")
      .map((item) => item.trim().replace(/\/+$/, ""))
      .filter(Boolean)
  );
}

function extractBearerToken(headers = {}, fallbackToken = null) {
  const authHeader = String(headers.authorization || headers.Authorization || "").trim();
  if (/^Bearer\s+/i.test(authHeader)) {
    return authHeader.replace(/^Bearer\s+/i, "").trim();
  }
  if (typeof fallbackToken === "string" && fallbackToken.trim()) {
    return fallbackToken.trim();
  }
  return null;
}

function createApiRouter(customDb = null, options = {}) {
  const db = customDb || getDatabase(options.dbPath);
  const authService = options.authService || new AuthService(db, options);
  const paymentService = options.paymentService || new PaymentService(db, options);
  const communityService = options.communityService || new CommunityService(db, options);
  const entitlementsService = options.entitlementsService || new EntitlementsService(db, options);
  const oauthStates = new Map();

  function pruneOAuthStates() {
    const now = Date.now();
    for (const [key, item] of oauthStates.entries()) {
      if (!item || item.expiresAt < now) oauthStates.delete(key);
    }
  }

  return async function handleApiRequest(req, res, pathname, method, body, headers = {}, query = {}) {
    const allowedOrigins = getAllowedOrigins();
    const requestOrigin = typeof headers.origin === "string" ? headers.origin.trim().replace(/\/+$/, "") : "";

    const sendHtml = (statusCode, html) => {
      if (res.headersSent || res.writableEnded) return;
      res.writeHead(statusCode, {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy":
          "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' https://cdn.discordapp.com data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Referrer-Policy": "no-referrer",
        "Cache-Control": "no-store",
      });
      res.end(html);
    };

    const buildCorsHeaders = () => {
      const responseHeaders = {
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Referrer-Policy": "no-referrer",
        "Cache-Control": "no-store",
        Vary: "Origin",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Signature, X-Webhook-Secret, X-Admin-Key",
      };
      if (requestOrigin && allowedOrigins.has(requestOrigin)) {
        responseHeaders["Access-Control-Allow-Origin"] = requestOrigin;
      }
      return responseHeaders;
    };

    const sendJson = (statusCode, data) => {
      if (res.headersSent || res.writableEnded) return;
      const responseHeaders = {
        "Content-Type": "application/json; charset=utf-8",
        ...buildCorsHeaders(),
      };
      res.writeHead(statusCode, responseHeaders);
      res.end(JSON.stringify(data));
    };

    if (method === "OPTIONS") {
      if (res.headersSent || res.writableEnded) return;
      res.writeHead(204, buildCorsHeaders());
      res.end();
      return;
    }

    try {
      if (pathname === "/health" && method === "GET") {
        return sendJson(200, { ok: true, status: "healthy" });
      }

      if (pathname === "/" && method === "GET") {
        return sendHtml(
          200,
          renderHtmlPage({
            title: "Portal Oficial — Raul Otimização",
            heading: "Portal Web Raul Otimização",
            bodyHtml: `
              <p>O servidor de autenticação, pagamentos e sincronização com o painel está ativo.</p>
              <a class="btn" href="/admin">Abrir Painel Administrativo (VIP &amp; BIOS)</a>
            `,
          })
        );
      }

      if (pathname === "/admin" && method === "GET") {
        return sendHtml(200, renderAdminHtmlPage());
      }

      if (pathname === "/api/admin/users" && method === "GET") {
        const auth = verifyAdminKey(headers, options);
        if (!auth.ok) return sendJson(auth.status, { ok: false, error: auth.error });
        return sendJson(200, { ok: true, users: db.listUsers() });
      }

      if (pathname === "/api/admin/users/create" && method === "POST") {
        const auth = verifyAdminKey(headers, options);
        if (!auth.ok) return sendJson(auth.status, { ok: false, error: auth.error });
        const username = String(body?.username || "").trim();
        if (!username) return sendJson(400, { ok: false, error: "Nome de usuário obrigatório." });
        const plan = String(body?.plan || "FREE").toUpperCase() === "VIP" ? "VIP" : "FREE";
        const user = db.createUser({
          username,
          email: body?.email ? String(body.email).trim() : null,
          plan,
        });
        return sendJson(201, { ok: true, user });
      }

      if (pathname === "/api/admin/users/plan" && method === "POST") {
        const auth = verifyAdminKey(headers, options);
        if (!auth.ok) return sendJson(auth.status, { ok: false, error: auth.error });
        const userId = String(body?.userId || "").trim();
        const plan = String(body?.plan || "").toUpperCase() === "VIP" ? "VIP" : "FREE";
        const updated = db.updateUserPlan(userId, plan, String(body?.reason || "ADMIN_PANEL"));
        if (!updated) return sendJson(404, { ok: false, error: "Usuário não encontrado." });
        const entitlements = entitlementsService.calculateEntitlements(updated.id);
        const signedEntitlements = entitlementsService.signEntitlementsPayload(updated.id);
        return sendJson(200, { ok: true, user: updated, entitlements, signedEntitlements });
      }

      if (pathname === "/api/admin/users/community-unlock" && method === "POST") {
        const auth = verifyAdminKey(headers, options);
        if (!auth.ok) return sendJson(auth.status, { ok: false, error: auth.error });
        const userId = String(body?.userId || "").trim();
        const unlocked = Boolean(body?.unlocked);
        const updated = db.setCommunityUnlock(userId, unlocked, String(body?.reason || "ADMIN_PANEL"));
        if (!updated) return sendJson(404, { ok: false, error: "Usuário não encontrado." });
        const entitlements = entitlementsService.calculateEntitlements(userId);
        const signedEntitlements = entitlementsService.signEntitlementsPayload(userId);
        return sendJson(200, {
          ok: true,
          user: updated.user,
          hasCommunityUnlock: updated.hasCommunityUnlock,
          entitlements,
          signedEntitlements,
        });
      }

      // ============================================================
      // 0. FLUXO WEB DE AUTORIZAÇÃO DISCORD OAUTH2 (NAVEGADOR)
      // ============================================================
      if (pathname === "/auth/desktop-authorize" && method === "GET") {
        const oauthCfg = getDiscordOAuthConfig(options);
        let record = null;
        if (query.code) {
          record = db.getDeviceAuthorization(String(query.code).trim());
        } else if (query.state) {
          record = db.getDeviceAuthorizationByState(String(query.state).trim());
        }

        if (!record && query.state && query.code_challenge) {
          const created = authService.requestDeviceCode({
            clientIp: req.clientIp,
            deviceName: query.machine_name ? String(query.machine_name).slice(0, 80) : "Desktop Windows",
            machineGuid: query.hwid ? String(query.hwid).slice(0, 128) : null,
            codeChallenge: String(query.code_challenge),
            state: String(query.state),
            redirectPort: query.port ? Number(query.port) : null,
          });
          record = db.getDeviceAuthorization(created.code);
        }

        if (!record || record.status !== "PENDING") {
          return sendHtml(
            400,
            renderHtmlPage({
              title: "Sessão de login inválida",
              heading: "Solicitação expirada ou inválida",
              bodyHtml:
                "<p>Esta solicitação de autorização expirou ou já foi utilizada.</p><p>Volte ao aplicativo <strong>Raul Otimização</strong> e clique em <strong>Entrar pelo site Raul Otimização</strong> novamente.</p>",
            })
          );
        }

        if (!oauthCfg.configured) {
          return sendHtml(
            200,
            renderHtmlPage({
              title: "Configurar Discord OAuth2 — Raul Otimização",
              badge: "Configuração Necessária",
              heading: "Configure o aplicativo Discord OAuth2",
              bodyHtml: `
                <p>O servidor local já está rodando na porta <code>3001</code>, mas as credenciais do Discord ainda não foram preenchidas em <code>backend/.env</code>.</p>
                <div class="box">
                  <ol>
                    <li>Acesse <code>https://discord.com/developers/applications</code> e crie (ou abra) seu aplicativo.</li>
                    <li>Em <strong>OAuth2 &gt; Redirects</strong>, adicione exatamente:<br /><code>${escapeHtml(oauthCfg.redirectUri)}</code></li>
                    <li>Copie o <strong>Client ID</strong> e o <strong>Client Secret</strong> para as chaves <code>DISCORD_CLIENT_ID</code> e <code>DISCORD_CLIENT_SECRET</code> no arquivo <code>backend/.env</code>.</li>
                    <li>Reinicie o backend/painel e clique novamente em entrar.</li>
                  </ol>
                </div>
              `,
            })
          );
        }

        const startHref = `/auth/discord/start?code=${encodeURIComponent(record.code)}`;
        return sendHtml(
          200,
          renderHtmlPage({
            title: "Autorizar Acesso — Raul Otimização",
            heading: "Entrar com sua conta Discord",
            bodyHtml: `
              <p>Conecte sua conta Discord para sincronizar seu painel no dispositivo <strong>${escapeHtml(record.device_name || "Desktop Windows")}</strong>.</p>
              <a class="btn" href="${escapeHtml(startHref)}">Continuar com Discord</a>
              <p style="margin-top:14px;font-size:12px;">Após autorizar no Discord, você retornará automaticamente ao aplicativo.</p>
            `,
          })
        );
      }

      if (pathname === "/auth/discord/start" && method === "GET") {
        pruneOAuthStates();
        const code = String(query.code || "").trim();
        const record = code ? db.getDeviceAuthorization(code) : null;
        if (!record || record.status !== "PENDING") {
          return sendHtml(
            400,
            renderHtmlPage({
              title: "Código inválido",
              heading: "Código de pareamento inválido ou expirado",
              bodyHtml: "<p>Retorne ao aplicativo e inicie o login novamente.</p>",
            })
          );
        }

        const oauthCfg = getDiscordOAuthConfig(options);
        if (!oauthCfg.configured) {
          return sendHtml(
            503,
            renderHtmlPage({
              title: "Discord OAuth2 não configurado",
              heading: "DISCORD_CLIENT_ID / DISCORD_CLIENT_SECRET ausentes",
              bodyHtml: "<p>Configure as credenciais do Discord em <code>backend/.env</code> e reinicie o servidor.</p>",
            })
          );
        }

        // Um único desafio OAuth ativo por pedido. Descarte também os pedidos já removidos.
        for (const [state, entry] of oauthStates) {
          if (entry.deviceCode === record.code || db.getDeviceAuthorization(entry.deviceCode)?.status !== "PENDING") {
            oauthStates.delete(state);
          }
        }
        if (oauthStates.size >= 2000) {
          return sendHtml(
            503,
            renderHtmlPage({
              title: "Muitas sessões de login ativas",
              heading: "Serviço temporariamente ocupado",
              bodyHtml: "<p>Aguarde alguns instantes e tente iniciar o login novamente.</p>",
            })
          );
        }

        const oauthState = crypto.randomBytes(16).toString("hex");
        oauthStates.set(oauthState, {
          deviceCode: record.code,
          desktopState: record.state,
          redirectPort: record.redirect_port,
          redirectUri: oauthCfg.redirectUri,
          expiresAt: Date.now() + 10 * 60 * 1000,
        });

        const authorizeUrl = buildDiscordAuthorizeUrl({
          oauthState,
          redirectUri: oauthCfg.redirectUri,
          clientId: oauthCfg.clientId,
        });
        res.writeHead(302, { Location: authorizeUrl, "Cache-Control": "no-store" });
        res.end();
        return;
      }

      if (pathname === "/auth/discord/callback" && method === "GET") {
        pruneOAuthStates();
        if (query.error) {
          return sendHtml(
            400,
            renderHtmlPage({
              title: "Autorização cancelada",
              heading: "Login cancelado no Discord",
              bodyHtml: `<p>O Discord retornou: <code>${escapeHtml(query.error_description || query.error)}</code>.</p><p>Você pode fechar esta aba e tentar novamente no painel.</p>`,
            })
          );
        }

        const oauthState = String(query.state || "").trim();
        const oauthCode = String(query.code || "").trim();
        const entry = oauthState ? oauthStates.get(oauthState) : null;
        if (oauthState) oauthStates.delete(oauthState);

        if (!entry || entry.expiresAt < Date.now() || !oauthCode) {
          return sendHtml(
            400,
            renderHtmlPage({
              title: "Estado OAuth inválido",
              heading: "Sessão OAuth inválida ou expirada",
              bodyHtml: "<p>Por segurança, o estado desta autorização expirou ou já foi consumido. Inicie o login novamente no aplicativo.</p>",
            })
          );
        }

        const user = await authService.exchangeDiscordOAuthCode({
          code: oauthCode,
          redirectUri: entry.redirectUri,
        });

        const confirm = authService.confirmDeviceCode(entry.deviceCode, user.id, { rotateCode: true });
        if (!confirm?.ok) {
          return sendHtml(
            400,
            renderHtmlPage({
              title: "Pareamento expirado",
              heading: "Não foi possível parear o dispositivo",
              bodyHtml: `<p>${escapeHtml(confirm?.error || "Código expirado ou já utilizado.")}</p>`,
            })
          );
        }

        if (
          Number.isInteger(entry.redirectPort) &&
          entry.redirectPort >= 1024 &&
          entry.redirectPort <= 65535 &&
          entry.desktopState
        ) {
          const callbackUrl = `http://127.0.0.1:${entry.redirectPort}/callback?code=${encodeURIComponent(confirm.code)}&state=${encodeURIComponent(entry.desktopState)}`;
          res.writeHead(302, { Location: callbackUrl, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
          res.end();
          return;
        }

        const deepLink = `rauloptimizer://auth?code=${encodeURIComponent(confirm.code)}&state=${encodeURIComponent(entry.desktopState || "")}`;
        return sendHtml(
          200,
          renderHtmlPage({
            title: "Login Concluído — Raul Otimização",
            badge: "Autenticado",
            heading: `Bem-vindo, ${user.username}!`,
            bodyHtml: `
              <p>Sua conta Discord foi conectada com sucesso. O aplicativo detectará o login automaticamente em instantes.</p>
              <a class="btn" href="${escapeHtml(deepLink)}">Abrir Raul Otimização</a>
            `,
          })
        );
      }

      // ============================================================
      // 1. AUTENTICAÇÃO DISCORD OAUTH2 & PAREAMENTO DESKTOP (SSO)
      // ============================================================
      if (pathname === "/api/auth/discord/login" && method === "POST") {
        const { code, redirectUri } = body || {};
        if (!code || typeof code !== "string") {
          return sendJson(400, { ok: false, error: "Código OAuth do Discord (code) é obrigatório." });
        }

        const user = await authService.exchangeDiscordOAuthCode({ code, redirectUri });
        const sessionToken = `sess_${crypto.randomBytes(32).toString("hex")}`;
        db.createSession({ token: sessionToken, userId: user.id });

        const entitlements = entitlementsService.calculateEntitlements(user.id);
        const signedEntitlements = entitlementsService.signEntitlementsPayload(user.id);

        return sendJson(200, {
          ok: true,
          user,
          sessionToken,
          entitlements,
          signedEntitlements,
        });
      }

      // Solicita código de pareamento do dispositivo (Desktop)
      if (pathname === "/api/auth/device-code" && method === "POST") {
        const { deviceName, machineGuid, codeChallenge, state, redirectPort } = body || {};
        const authData = authService.requestDeviceCode({
          clientIp: req.clientIp,
          deviceName,
          machineGuid,
          codeChallenge,
          state,
          redirectPort,
        });
        return sendJson(200, { ok: true, ...authData });
      }

      // Consulta se o código foi autorizado (uso único)
      if (pathname === "/api/auth/device-poll" && method === "POST") {
        const { code, code_verifier } = body || {};
        if (!code) return sendJson(400, { ok: false, error: "Código obrigatório." });
        const result = authService.pollDeviceCode(code, code_verifier || null);

        if (result.status === "AUTHORIZED" && result.user?.id) {
          const entitlements = entitlementsService.calculateEntitlements(result.user.id);
          const signedEntitlements = entitlementsService.signEntitlementsPayload(result.user.id);
          return sendJson(200, {
            ok: true,
            success: true,
            ...result,
            entitlements,
            signedEntitlements,
          });
        }

        const codeStatus = result.status === "INVALID_PKCE" ? 403 : 200;
        return sendJson(codeStatus, { ok: result.status !== "INVALID_PKCE", ...result });
      }

      // Pull-latest exige sessão Bearer válida OU código pendente + code_verifier (nunca só HWID)
      if (pathname === "/api/auth/pull-latest" && method === "POST") {
        const bearerToken = extractBearerToken(headers);
        if (bearerToken) {
          const check = authService.validateSession(bearerToken);
          if (check.valid) {
            const entitlements = entitlementsService.calculateEntitlements(check.user.id);
            const signedEntitlements = entitlementsService.signEntitlementsPayload(check.user.id);
            return sendJson(200, {
              ok: true,
              sessionToken: bearerToken,
              user: check.user,
              entitlements,
              signedEntitlements,
            });
          }
        }

        const { code, code_verifier } = body || {};
        if (code) {
          const result = authService.pollDeviceCode(code, code_verifier || null);
          if (result.status === "AUTHORIZED" && result.user?.id) {
            const entitlements = entitlementsService.calculateEntitlements(result.user.id);
            const signedEntitlements = entitlementsService.signEntitlementsPayload(result.user.id);
            return sendJson(200, {
              ok: true,
              ...result,
              entitlements,
              signedEntitlements,
            });
          }
        }

        return sendJson(401, {
          ok: false,
          error: "Sessão ausente ou expirada. Inicie o login pelo navegador.",
        });
      }

      // Usuário autenticado confirma o código no portal web (exige Bearer válido)
      if (pathname === "/api/auth/device-confirm" && method === "POST") {
        const token = extractBearerToken(headers);
        const sessionCheck = authService.validateSession(token);
        if (!sessionCheck.valid) {
          return sendJson(401, { ok: false, error: "Autenticação obrigatória para confirmar pareamento." });
        }

        const { code } = body || {};
        if (!code) return sendJson(400, { ok: false, error: "Código obrigatório." });

        // Deriva userId exclusivamente da sessão autenticada
        const result = authService.confirmDeviceCode(code, sessionCheck.user.id);
        return sendJson(result.ok ? 200 : 400, result);
      }

      // Validação de token de sessão
      if (pathname === "/api/auth/verify-session" && method === "POST") {
        const token = extractBearerToken(headers, body?.sessionToken);
        const result = authService.validateSession(token);
        if (!result.valid) {
          return sendJson(401, { ok: false, valid: false, error: result.error });
        }
        const entitlements = entitlementsService.calculateEntitlements(result.user.id);
        const signedEntitlements = entitlementsService.signEntitlementsPayload(result.user.id);
        return sendJson(200, {
          ok: true,
          valid: true,
          user: result.user,
          session: result.session,
          entitlements,
          signedEntitlements,
        });
      }

      // Logout de sessão
      if (pathname === "/api/auth/logout" && method === "POST") {
        const token = extractBearerToken(headers, body?.sessionToken);
        if (token) authService.logout(token);
        return sendJson(200, { ok: true, message: "Sessão encerrada com sucesso." });
      }

      // ============================================================
      // 2. PAGAMENTOS & WEBHOOKS (HMAC OBRIGATÓRIO SOBRE RAW BODY)
      // ============================================================
      if (pathname === "/api/webhooks/payment" && method === "POST") {
        const signature = headers["x-signature"] || headers["x-webhook-secret"] || null;
        const rawBody = Buffer.isBuffer(req.rawBody)
          ? req.rawBody
          : typeof body === "string"
            ? Buffer.from(body, "utf8")
            : null;
        const parsedBody = body && typeof body === "object" && !Buffer.isBuffer(body) ? body : {};

        const result = await paymentService.processWebhookEvent({
          transactionId: parsedBody.transactionId || parsedBody.id,
          userId: parsedBody.userId || parsedBody.user_id,
          gatewayName: parsedBody.gatewayName || parsedBody.gateway || "generic_gateway",
          amountCents: parsedBody.amountCents || parsedBody.amount || 0,
          currency: parsedBody.currency || "BRL",
          eventStatus: parsedBody.eventStatus || parsedBody.status,
          paymentMethod: parsedBody.paymentMethod || parsedBody.method || "pix",
          rawPayload: parsedBody,
          signature,
          rawBody,
          timestamp: parsedBody.timestamp ?? headers["x-webhook-timestamp"] ?? null,
        });

        const statusCode = result.ok
          ? 200
          : result.code === "INVALID_SIGNATURE"
            ? 401
            : result.code === "WEBHOOK_SECRET_NOT_CONFIGURED"
              ? 503
              : result.code === "USER_NOT_FOUND"
                ? 404
                : result.code === "INVALID_STATE_TRANSITION"
                  ? 409
                  : 400;
        return sendJson(statusCode, result);
      }

      // ============================================================
      // 3. DESBLOQUEIO COMUNITÁRIO SUPREMACY (EXIGE BEARER)
      // ============================================================
      if (pathname === "/api/community/verify-feedback" && method === "POST") {
        const token = extractBearerToken(headers, body?.sessionToken);
        const sessionCheck = authService.validateSession(token);
        if (!sessionCheck.valid) {
          return sendJson(401, { ok: false, error: "Autenticação obrigatória para validar feedback." });
        }

        const linkedDiscord = db.getDiscordAccountByUserId(sessionCheck.user.id);
        if (!linkedDiscord || !linkedDiscord.discord_id) {
          return sendJson(400, {
            ok: false,
            code: "DISCORD_NOT_LINKED",
            message: "Vincule sua conta do Discord antes de validar feedback.",
          });
        }

        const { discordId, guildId, channelId, messageId, feedbackContent } = body || {};
        if (discordId && String(discordId) !== String(linkedDiscord.discord_id)) {
          return sendJson(403, {
            ok: false,
            code: "DISCORD_ID_MISMATCH",
            message: "O ID do Discord informado não corresponde à conta autenticada.",
          });
        }

        const result = await communityService.verifyFeedbackSubmission({
          userId: sessionCheck.user.id,
          discordId: linkedDiscord.discord_id,
          guildId,
          channelId,
          messageId,
          feedbackContent,
        });

        if (result.ok) {
          const entitlements = entitlementsService.calculateEntitlements(sessionCheck.user.id);
          const signedEntitlements = entitlementsService.signEntitlementsPayload(sessionCheck.user.id);
          return sendJson(200, { ...result, entitlements, signedEntitlements });
        }
        return sendJson(400, result);
      }

      // ============================================================
      // 4. ENTITLEMENTS & CENTRAL DA CONTA
      // ============================================================
      if (pathname === "/api/entitlements/matrix" && method === "GET") {
        const token = extractBearerToken(headers);
        const sessionCheck = authService.validateSession(token);
        const userId = sessionCheck.valid ? sessionCheck.user.id : null;

        const matrix = entitlementsService.calculateEntitlements(userId);
        const signedEntitlements = userId ? entitlementsService.signEntitlementsPayload(userId) : null;
        return sendJson(200, { ok: true, ...matrix, signedEntitlements });
      }

      if (pathname === "/api/account/game-profiles" && method === "POST") {
        const check=authService.validateSession(extractBearerToken(headers,body?.sessionToken));
        if (!check.valid) return sendJson(401,{ok:false,error:"Entre novamente na conta."});
        const matrix=entitlementsService.calculateEntitlements(check.user.id);
        if (!matrix.isVip) return sendJson(403,{ok:false,error:"Disponível no plano VIP."});
        const {manageProfiles}=require("../services/gameProfiles.js");
        const response=manageProfiles(db,check.user.id,body);
        return sendJson(response.ok?200:400,response);
      }

      if (pathname === "/api/account/summary" && method === "POST") {
        const token = extractBearerToken(headers, body?.sessionToken);
        const sessionCheck = authService.validateSession(token);
        if (!sessionCheck.valid) {
          return sendJson(401, { ok: false, error: "Sessão inválida ou expirada." });
        }

        const user = sessionCheck.user;
        const purchases = paymentService.getUserPurchases(user.id);
        const feedback = db.getFeedbackByUserId(user.id);
        const entitlements = entitlementsService.calculateEntitlements(user.id);

        return sendJson(200, {
          ok: true,
          account: {
            id: user.id,
            username: user.username,
            email: user.email,
            avatarUrl: user.avatar_url,
            plan: user.plan,
            isVip: user.plan === "VIP",
            vipGrantedAt: user.vip_granted_at,
            createdAt: user.created_at,
          },
          supremacy: {
            unlocked: !!feedback,
            verifiedAt: feedback?.verified_at || null,
            messageId: feedback?.message_id || null,
          },
          purchases: purchases.map((p) => ({
            id: p.id,
            gateway: p.gateway_name,
            amountCents: p.amount_cents,
            status: p.status,
            createdAt: p.created_at,
          })),
          session: {
            deviceId: sessionCheck.session.device_id,
            expiresAt: sessionCheck.session.expires_at,
          },
          entitlementsSummary: {
            totalFeatures: Object.keys(entitlements.entitlements).length,
            accessibleFeatures: Object.values(entitlements.entitlements).filter((e) => e.hasAccess).length,
          },
        });
      }

      return sendJson(404, { ok: false, error: `Rota não encontrada: ${pathname}` });
    } catch (err) {
      if (res.headersSent || res.writableEnded) return;
      if (err?.code === "INVALID_DEVICE_REQUEST") {
        return sendJson(400, { ok: false, error: err.message });
      }
      if (err?.code === "PAIRING_LIMIT") {
        return sendJson(429, { ok: false, error: err.message });
      }
      if (err?.code === "DEVICE_CAPACITY") {
        return sendJson(503, { ok: false, error: err.message });
      }
      console.error("[API Router Erro]:", err?.message || err);
      return sendJson(500, { ok: false, error: "Erro interno no servidor." });
    }
  };
}

module.exports = {
  createApiRouter,
};
