// Chave pública Ed25519 utilizada exclusivamente para VERIFICAR caches assinados pelo backend.
// A chave privada NUNCA é embarcada no cliente desktop.
const DEFAULT_ENTITLEMENTS_PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEA2D/rho+B9PU9Gojxs/W1omjvZJnJZmvK3tIrCix25hs=
-----END PUBLIC KEY-----`;

function isPackagedElectronApp() {
  try {
    const electronMod = require("electron");
    return Boolean(electronMod && electronMod.app && electronMod.app.isPackaged);
  } catch (_) {
    return false;
  }
}

function getPublicKeyPem(appOverride = null) {
  const packaged = appOverride && typeof appOverride === "object" && "isPackaged" in appOverride
    ? Boolean(appOverride.isPackaged)
    : isPackagedElectronApp();

  if (!packaged && process.env.RAUL_ENTITLEMENTS_PUBLIC_KEY && process.env.RAUL_ENTITLEMENTS_PUBLIC_KEY.includes("BEGIN PUBLIC KEY")) {
    return process.env.RAUL_ENTITLEMENTS_PUBLIC_KEY.replace(/\\n/g, "\n");
  }
  return DEFAULT_ENTITLEMENTS_PUBLIC_KEY_PEM;
}

module.exports = { getPublicKeyPem, DEFAULT_ENTITLEMENTS_PUBLIC_KEY_PEM, isPackagedElectronApp };
