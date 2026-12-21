// Chave efêmera e conta sintética. Nenhum acesso a credenciais do usuário.
const crypto = require("node:crypto");
const assert = require("node:assert/strict");
const auth = require("../src/electron/handlers/entitlements.cjs");
const catalog = require("../src-tauri/src/auth/catalog.json");
assert.deepEqual(catalog, Object.fromEntries(Object.entries(auth.ENTITLEMENT_CATALOG)
  .map(([key, rule]) => [key, rule.isCommunity ? "community" : rule.isVip ? "vip" : "free"])));
const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
const user = { userId: "test", plan: "VIP", hasCommunityFeedback: false, updatedAt: new Date().toISOString() };
const data = Buffer.from(auth.canonicalizeEntitlementPayload(user));
user._sig = crypto.sign(null, data, privateKey).toString("base64");
const times = [];
for (let batch = 0; batch < 25; batch++) {
  const start = performance.now();
  for (let i = 0; i < 200; i++) {
    assert(user.userId === "test" && auth.isValidEntitlementTimestamp(user.updatedAt)
      && auth.verifyPayloadSignature(user, publicKey) && user.plan === "VIP");
  }
  if (batch >= 4) times.push((performance.now() - start) * 5);
}
times.sort((a,b) => a-b);
console.log(process.versions.electron, "mediana", times[10], "µs");
