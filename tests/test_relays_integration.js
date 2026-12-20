const assert = require("assert");
const os = require("os");
const fs = require("fs");
const path = require("path");
const { invalidateCommunityCache } = require("../src/electron/handlers/communityUnlock.cjs");
const smartRouting = require("../src/electron/handlers/smartRouting.cjs");
const biosOpt = require("../src/electron/handlers/BiosOptimization.cjs");

async function runTests() {
  const prevAppData = process.env.APPDATA;
  const tmpAppData = fs.mkdtempSync(path.join(os.tmpdir(), "raul-relays-test-"));
  process.env.APPDATA = tmpAppData;
  invalidateCommunityCache();

  try {
  console.log("=================================================");
  console.log("TESTE DE INTEGRAÇÃO: RELAYS PRIVADOS E HARDWARE");
  console.log("=================================================");

  const handlers = {};
  const mockIpc = {
    handle: (channel, fn) => {
      handlers[channel] = fn;
    },
    on: () => {},
  };

  smartRouting.registerSmartRoutingHandlers(mockIpc);
  biosOpt.registerBiosOptimizationHandlers(mockIpc);

  // 1. Relays Catalog (honesto: Em Implantação / homologação, sem latência fake)
  console.log("[1] Verificando catálogo de Relays Privados Raul...");
  const catalogRes = await handlers["routing:get-relays"]();
  assert.strictEqual(catalogRes.ok, true, "Catálogo deve retornar ok: true");
  assert.strictEqual(catalogRes.isHomologation, true, "Deve indicar fase de homologação");
  assert.strictEqual(Array.isArray(catalogRes.relays), true, "Relays deve ser array");
  assert.strictEqual(catalogRes.relays.length, 5, "Devem existir 5 relays no catálogo");
  for (const relay of catalogRes.relays) {
    assert.strictEqual(relay.status, "Em Implantação", `Relay ${relay.id} deve estar Em Implantação`);
    assert.strictEqual(relay.isOnline, false, `Relay ${relay.id} não deve simular online`);
    assert.strictEqual(relay.pingMs, null, `Relay ${relay.id} não deve ter ping falso`);
  }
  console.log(`[PASS] 5 nós de relay em homologação validados: ${catalogRes.relays.map((r) => r.id).join(", ")}`);

  // 2. Latency Probing transparency (sem simulação falsa)
  console.log("[2] Testando resposta transparente de teste dos relays...");
  const testRes = await handlers["routing:test-relays"]();
  assert.strictEqual(testRes.ok, true, "Medição deve retornar ok: true");
  assert.strictEqual(testRes.directModeActive, true, "Deve confirmar Modo Direto ativo");
  assert.strictEqual(testRes.isHomologation, true, "Deve indicar homologação");
  assert.strictEqual(testRes.relays.length, 5, "Todos os 5 relays devem ser listados");
  for (const relay of testRes.relays) {
    assert.strictEqual(relay.status, "Em Implantação");
    assert.strictEqual(relay.pingMs, null);
  }
  console.log("[PASS] Medição honesta validada (Modo Direto sem ping sintético).");

  // 3. Apply Relay Routing blocked honestly when VIP or in homologation
  console.log("[3] Testando resposta honesta de aplicação de Relay...");
  const applyRes = await handlers["routing:apply-relay-routing"]({}, { relayId: "relay-sp-01" });
  assert.strictEqual(applyRes.ok, false, "Aplicação de relay não deve simular túnel ativo");
  assert.ok(applyRes.vipRequired === true || applyRes.isHomologation === true, "Deve informar VIP_REQUIRED ou homologação");
  console.log(`[PASS] ${applyRes.error || applyRes.message}`);

  // 4. Get Relay Status (sem túnel fake ativo)
  console.log("[4] Verificando status de roteamento em Modo Direto...");
  const statusRes = await handlers["routing:get-relay-status"]();
  assert.strictEqual(statusRes.ok, true, "Status deve retornar ok: true");
  assert.strictEqual(statusRes.isHomologation, true);
  assert.strictEqual(statusRes.state.active, false, "Estado deve ser active: false");
  assert.strictEqual(statusRes.state.mode, "direct", "Modo deve ser direct");
  console.log("[PASS] Status confirmado: Modo Direto (sem túnel simulado).");

  // 5. Disable Relay Routing
  console.log("[5] Testando restauração para Modo Direto...");
  const disableRes = await handlers["routing:disable-relay-routing"]();
  assert.strictEqual(disableRes.ok, true, "Desativação deve retornar ok: true");
  assert.strictEqual(disableRes.active, false);
  console.log("[PASS] Modo direto confirmado.");

  // 6. Hardware & BIOS diagnostics (gate fail-closed + buildDiagnosticReport honesto)
  console.log("[6] Testando gate comunitário e motor de diagnóstico de Hardware e BIOS...");
  const biosRes = await handlers["system:bios-diagnostics"]({}, { force: true });
  assert.strictEqual(typeof biosRes.ok, "boolean", "Resposta de BIOS deve conter flag booleana ok");
  if (!biosRes.ok) {
    assert.strictEqual(biosRes.locked, true, "Quando não desbloqueado, deve falhar fechado com locked: true");
    assert.strictEqual(biosRes.requiresCommunityUnlock, true, "Deve indicar requiresCommunityUnlock: true");
  } else {
    assert.strictEqual(typeof biosRes.summary, "object");
  }

  const report = biosOpt.buildDiagnosticReport({
    boardVendor: "ASUS",
    boardModel: "ROG STRIX B550-F",
    boardIdentified: true,
    cpuName: "AMD Ryzen 7 5800X3D",
  });
  assert.strictEqual(report.ok, true, "buildDiagnosticReport deve retornar ok: true");
  assert.strictEqual(report.summary.cpu, "AMD Ryzen 7 5800X3D");
  assert.ok(report.summary.motherboard.includes("B550-F"));
  console.log("[PASS] Gate comunitário fail-closed e diagnóstico de Hardware/BIOS validados.");

  console.log("=================================================");
  console.log("SUCESSO: Todos os testes passaram perfeitamente!");
  console.log("=================================================");
  } finally {
    if (prevAppData === undefined) delete process.env.APPDATA;
    else process.env.APPDATA = prevAppData;
    invalidateCommunityCache();
    fs.rmSync(tmpAppData, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error("FALHA NO TESTE:", err);
  process.exit(1);
});
