const assert = require("assert");
const net = require("net");
const { execFileSync } = require("child_process");
const smartRouting = require("../src/electron/handlers/smartRouting.cjs");

async function runTests() {
  console.log("=================================================");
  console.log("TESTE DE AUDITORIA: ZERO-PLACEBO TWEAKS & TRACEROUTE");
  console.log("=================================================");

  // 1. Leitura read-only de status de otimizações via PowerShell
  console.log("[1] Testando leitura read-only de status de otimizações via PowerShell...");
  const statusRaw = execFileSync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", "./resources/scripts/optimization-status.ps1"],
    { encoding: "utf8", timeout: 15000, windowsHide: true }
  );
  const statusJson = JSON.parse(statusRaw.trim().split(/\r?\n/).filter(Boolean).pop());
  assert.strictEqual(statusJson.ok, true, "Script de status deve retornar ok: true");
  assert.strictEqual(Array.isArray(statusJson.checks), true, "Checks deve ser array");

  const ids = new Set(statusJson.checks.map((c) => c.id));
  for (const requiredId of ["disable_nagle", "disable_usb_selective_suspend", "disable_reserved_storage"]) {
    assert.ok(ids.has(requiredId), `Check obrigatório deve existir: ${requiredId}`);
  }

  for (const removedPlacebo of [
    "timer_resolution",
    "process_priority_gaming",
    "disable_cortana",
    "tcp_no_delay",
    "disable_network_throttling",
    "disable_printer_discovery",
  ]) {
    assert.strictEqual(ids.has(removedPlacebo), false, `Placebo removido não deve existir no status: ${removedPlacebo}`);
  }
  console.log(`[PASS] Status real lido sem mutação do host (${statusJson.checks.length} checks válidos, zero placebos).`);

  // 2. Traceroute com domínio e fallback IP (read-only)
  console.log("[2] Testando Traceroute nativo com fallback seguro...");
  const hopsFallback = [];
  const traceFallback = await smartRouting.runTraceroute(
    "gru.valve.net",
    { maxHops: 6, timeoutMs: 400, defaultIp: "104.16.24.4" },
    (_traceId, hop) => hopsFallback.push(hop)
  );
  assert.strictEqual(traceFallback.ok, true, "Traceroute deve retornar ok: true");
  assert.ok(net.isIP(traceFallback.targetIp), "targetIp deve ser IP válido");
  assert.ok(hopsFallback.length > 0 && traceFallback.totalHops > 0, "Traceroute deve registrar saltos");
  console.log(`[PASS] Traceroute para gru.valve.net (${traceFallback.targetIp}): ${traceFallback.totalHops} saltos.`);

  // 3. Traceroute direto com IP 1.1.1.1 (read-only)
  console.log("[3] Testando Traceroute nativo com IP direto (1.1.1.1)...");
  const hopsDirect = [];
  const traceDirect = await smartRouting.runTraceroute(
    "1.1.1.1",
    { maxHops: 6, timeoutMs: 400 },
    (_traceId, hop) => hopsDirect.push(hop)
  );
  assert.strictEqual(traceDirect.ok, true, "Traceroute com IP deve retornar ok: true");
  assert.strictEqual(traceDirect.targetIp, "1.1.1.1");
  assert.ok(hopsDirect.length > 0 && traceDirect.totalHops > 0, "Deve haver saltos diretos");
  console.log(`[PASS] Traceroute direto com ${traceDirect.totalHops} saltos validado!`);

  assert.strictEqual(typeof smartRouting.cleanupActiveRoutingTasks, "function", "cleanupActiveRoutingTasks deve ser exportada");
  smartRouting.cleanupActiveRoutingTasks();

  console.log("=================================================");
  console.log("SUCESSO: Auditoria Zero-Placebo & Traceroute aprovada!");
  console.log("=================================================");
}

runTests().catch((err) => {
  console.error("FALHA:", err);
  process.exit(1);
});
