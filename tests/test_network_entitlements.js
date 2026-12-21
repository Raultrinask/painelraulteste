// ============================================================
// RAUL OTIMIZAÇÃO — TESTE AUTOMATIZADO: MATRIZ FREE/VIP DE REDE
// test_network_entitlements.js
// ============================================================

const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const assert = require("assert");

console.log("\n============================================================");
console.log("INICIANDO SUÍTE DE TESTES: MATRIZ FREE/VIP DA ABA REDE");
console.log("============================================================\n");

const entitlements = require("../src/electron/handlers/entitlements.cjs");
const { saveSecureSession, clearSecureSession } = require("../src/electron/handlers/authDesktop.cjs");
const {
  NETWORK_ENTITLEMENT_KEYS,
  ENTITLEMENTS_METADATA,
  FREE_FEATURES,
  canonicalizeEntitlementPayload,
  checkEntitlement,
  getAllEntitlements,
  saveVerifiedEntitlements,
  clearEntitlementsCache,
} = entitlements;

const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519", {
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});

const prevPublicKeyEnv = process.env.RAUL_ENTITLEMENTS_PUBLIC_KEY;
process.env.RAUL_ENTITLEMENTS_PUBLIC_KEY = publicKey;

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "raul-net-ent-"));
const mockApp = { getPath: () => tmpDir };
saveSecureSession(mockApp, { sessionToken: "network-test-session", user: { id: "test-user-1" } });

function signBundle(plan, extras = {}) {
  const payload = {
    userId: extras.userId || "test-user-1",
    plan,
    hasCommunityFeedback: Boolean(extras.hasCommunityFeedback),
    updatedAt: extras.updatedAt || new Date().toISOString(),
  };
  const canonical = canonicalizeEntitlementPayload(payload);
  const sig = crypto.sign(null, Buffer.from(canonical, "utf8"), privateKey).toString("base64");
  return { ...payload, _sig: sig };
}

let passed = 0;
let total = 0;

function it(name, fn) {
  total++;
  try {
    fn();
    console.log(`[PASS] Teste ${total}: ${name}`);
    passed++;
  } catch (err) {
    console.error(`[FAIL] Teste ${total}: ${name}`);
    console.error(`       Motivo: ${err.message}`);
  }
}

try {
  // 1. Matriz de chaves oficiais
  it("Todas as 11 chaves oficiais de entitlements da aba Rede estão presentes", () => {
    const expectedKeys = [
      "network.dns_advanced_benchmark",
      "network.dns_provider_ranking",
      "network.dns_advanced_history",
      "network.mtu_advanced",
      "network.bufferbloat_advanced",
      "network.multi_path_benchmark",
      "network.route_comparison",
      "network.advanced_game_profiles",
      "network.smart_routing",
      "network.relay_connection",
      "network.relay_monitoring",
    ];

    const actualKeys = Object.values(NETWORK_ENTITLEMENT_KEYS);
    expectedKeys.forEach((key) => {
      assert.ok(actualKeys.includes(key), `Chave obrigatória não encontrada: ${key}`);
      assert.ok(ENTITLEMENTS_METADATA[key], `Metadados ausentes para a chave: ${key}`);
    });
  });

  // 2. Recursos Gratuitos (FREE)
  it("Garantia de 11 recursos essenciais gratuitos para todos os usuários", () => {
    assert.strictEqual(FREE_FEATURES.length, 11);
    const ids = FREE_FEATURES.map((f) => f.id);
    assert.ok(ids.includes("network.connection_state"));
    assert.ok(ids.includes("network.adapter_identification"));
    assert.ok(ids.includes("network.basic_ping"));
    assert.ok(ids.includes("network.basic_latency_jitter"));
    assert.ok(ids.includes("network.manual_dns_apply"));
    assert.ok(ids.includes("network.restore_dhcp_dns"));
    assert.ok(ids.includes("network.flush_dns"));
    assert.ok(ids.includes("network.basic_traceroute"));
  });

  // 3. Ferramentas de Rede liberadas gratuitamente para todos os usuários FREE
  it("Usuário com plano FREE tem acesso gratuito a todas as ferramentas de Rede", () => {
    clearEntitlementsCache(mockApp);
    saveVerifiedEntitlements(signBundle("FREE"), mockApp, publicKey);
    const check = checkEntitlement("network.multi_path_benchmark", mockApp, publicKey);
    assert.strictEqual(check.allowed, true);
    assert.strictEqual(check.hasAccess, true);
    assert.strictEqual(check.plan, "FREE");

    const checkDns = checkEntitlement("network.dns_advanced_benchmark", mockApp, publicKey);
    assert.strictEqual(checkDns.allowed, true);

    const checkMtu = checkEntitlement("network.mtu_advanced", mockApp, publicKey);
    assert.strictEqual(checkMtu.allowed, true);

    // Recursos exclusivos VIP continuam bloqueados para FREE
    const checkVipOnly = checkEntitlement("cleanup.deep_scan", mockApp, publicKey);
    assert.strictEqual(checkVipOnly.allowed, false);
    assert.strictEqual(checkVipOnly.reason, "VIP_REQUIRED");
  });

  // 4. Usuário VIP assinado com Ed25519 possui acesso às ferramentas VIP
  it("Usuário com plano VIP assinado é liberado em todos os recursos avançados", () => {
    saveVerifiedEntitlements(signBundle("VIP"), mockApp, publicKey);
    const checkMulti = checkEntitlement("network.multi_path_benchmark", mockApp, publicKey);
    assert.strictEqual(checkMulti.allowed, true);
    assert.strictEqual(checkMulti.hasAccess, true);
    assert.strictEqual(checkMulti.plan, "VIP");

    const checkMtu = checkEntitlement("network.mtu_advanced", mockApp, publicKey);
    assert.strictEqual(checkMtu.allowed, true);

    const checkDns = checkEntitlement("network.dns_advanced_benchmark", mockApp, publicKey);
    assert.strictEqual(checkDns.allowed, true);
  });

  // 5. Relays em Implantação: transparência sem simulação falsa
  it("Nós de relay retornam 'Em Implantação' e sinalizam homologação sem latência falsa", () => {
    const { PROPRIETARY_RELAYS_CATALOG } = require("../src/electron/handlers/smartRouting.cjs");
    assert.ok(Array.isArray(PROPRIETARY_RELAYS_CATALOG));
    assert.strictEqual(PROPRIETARY_RELAYS_CATALOG.length, 5);

    const checkRelay = checkEntitlement("network.relay_connection", mockApp, publicKey);
    assert.strictEqual(checkRelay.inHomologation, true);
    assert.ok(checkRelay.message.includes("homologação"));
  });

  // 6. Preload expõe canais somente leitura e NÃO expõe bypass entitlements:set-plan
  it("Preload expõe 'entitlements:get-all' e 'entitlements:check' sem expor 'entitlements:set-plan'", () => {
    const preloadContent = fs.readFileSync(path.join(__dirname, "../src/electron/preload.cjs"), "utf8");
    assert.ok(preloadContent.includes("entitlements:get-all"));
    assert.ok(preloadContent.includes("entitlements:check"));
    assert.ok(!preloadContent.includes("entitlements:set-plan"), "Bypass entitlements:set-plan não deve existir");
  });

  // 7. Store frontend gerencia autorização de forma reativa sem setPlan
  it("Frontend store entitlementsStore.js possui hasEntitlement e chaves oficiais", () => {
    const storePath = path.join(__dirname, "../src/store/entitlementsStore.js");
    assert.ok(fs.existsSync(storePath));
    const content = fs.readFileSync(storePath, "utf8");
    assert.ok(content.includes("useEntitlementsStore"));
    assert.ok(content.includes("hasEntitlement"));
    assert.ok(!/\bsetPlan\s*:/.test(content), "setPlan local não deve existir no frontend");
    assert.ok(content.includes("DNS_ADVANCED_BENCHMARK"));
    assert.ok(content.includes("MULTI_PATH_BENCHMARK"));
  });

  // 8. Componente VipFeatureLock é sóbrio e sem cara de IA
  it("Componente VipFeatureLock.jsx existe, não possui glows de IA e possui fallback discreto", () => {
    const compPath = path.join(__dirname, "../src/components/VipFeatureLock.jsx");
    assert.ok(fs.existsSync(compPath));
    const content = fs.readFileSync(compPath, "utf8");
    assert.ok(!content.includes("blur-3xl"), "Não deve conter efeitos exagerados de IA");
    assert.ok(content.includes("VipFeatureLock"));
    assert.ok(content.includes("VipBadge"));
    assert.ok(content.includes("Fazer Upgrade VIP"));
  });

  // 9. Persistência assinada e rejeição fail-closed contra adulteração
  it("saveVerifiedEntitlements valida Ed25519 e falha fechado em caso de adulteração", () => {
    const vipRes = saveVerifiedEntitlements(signBundle("VIP"), mockApp, publicKey);
    assert.strictEqual(vipRes.ok, true);
    assert.strictEqual(getAllEntitlements(mockApp).plan, "VIP");

    // Adultera o arquivo salvo manualmente mantendo assinatura antiga
    const entFile = path.join(tmpDir, "user-entitlements.json");
    const tampered = signBundle("FREE");
    tampered.plan = "VIP";
    fs.writeFileSync(entFile, JSON.stringify(tampered), "utf8");
    assert.strictEqual(getAllEntitlements(mockApp).plan, "FREE");
    assert.strictEqual(getAllEntitlements(mockApp).isVip, false);

    // saveVerifiedEntitlements também rejeita payload adulterado antes de gravar
    const rejectRes = saveVerifiedEntitlements(tampered, mockApp, publicKey);
    assert.strictEqual(rejectRes.ok, false);
  });
} finally {
  if (prevPublicKeyEnv === undefined) delete process.env.RAUL_ENTITLEMENTS_PUBLIC_KEY;
  else process.env.RAUL_ENTITLEMENTS_PUBLIC_KEY = prevPublicKeyEnv;
  clearSecureSession(mockApp);
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

console.log(`\n============================================================`);
console.log(`RESULTADO FINAL: ${passed}/${total} TESTES APROVADOS COM SUCESSO!`);
console.log(`============================================================\n`);

if (passed !== total) {
  process.exit(1);
}
