// Endereço do servidor (login, VIP, perfis e feedback). Único lugar para trocar.
// Site publicado na Cloudflare (plano grátis). Para testar com o site local, use RAUL_API_URL.
const DEFAULT_SERVER_URL = "https://raul-otimizacao.raul-otimizacao-cloudflare.workers.dev";

const clean = (url) => url.replace(/\/+$/, "");
// O aplicativo distribuído só envia credenciais ao serviço oficial.
const packaged = Boolean(process.versions.electron && require("electron").app.isPackaged);
const API_URL = packaged ? DEFAULT_SERVER_URL : clean(process.env.RAUL_API_URL || process.env.RAUL_PORTAL_API || DEFAULT_SERVER_URL);
const SITE_URL = packaged ? DEFAULT_SERVER_URL : clean(process.env.RAUL_PORTAL_URL || API_URL);

module.exports = { API_URL, SITE_URL };
