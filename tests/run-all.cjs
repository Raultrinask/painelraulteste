const { spawnSync } = require("child_process");
const path = require("path");

const NODE_TEST_SUITES = [
  "tests/abas772.test.cjs",
  "tests/system-changes.test.cjs",
  "tests/memory-policy.test.cjs",
  "tests/panel-sync-paths.test.cjs",
  "tests/fps-boost.test.cjs",
  "tests/gamer-panel.test.cjs",
  "tests/ram-saver.test.cjs",
  "tests/game-boost.test.cjs",
  "tests/pacote780.test.cjs",
  "tests/pacote7100.test.cjs",
  "tests/pacote7110.test.cjs",
  "tests/fps-regression.test.cjs",
  "tests/benchmark750.test.cjs",
  "tests/recovery750.test.cjs",
  "tests/network750.test.cjs",
  "tests/fortnite750.test.cjs",
  "tests/graphics760.test.cjs",
  "tests/optimization761.test.cjs",
  "tests/startup762.test.cjs",
  "tests/renderer763.test.cjs",
  "tests/panel764.test.cjs",
  "tests/keepalive765.test.cjs",
  "tests/discos7150.test.cjs", "tests/visual765.test.cjs", "tests/logoCarregamento.test.cjs",
  "tests/psWorker.test.cjs",
  "tests/discovery760.test.cjs",
  "tests/network760.test.cjs",
  "tests/softwareUpdates.test.cjs",
  "tests/security-ipc.test.cjs",
  "tests/security-updater.test.cjs",
  "tests/entitlements-ed25519.test.cjs",
  "tests/auth-logout-loop.test.cjs",
  "tests/cleanup-and-backup.test.cjs",
  "tests/windows-backup-security.test.cjs",
  "tests/backend-http.test.cjs",
  "tests/powershell-scripts.test.cjs",
  "tests/uninstaller770.test.cjs",
  "tests/dashboard790.test.cjs",
  "tests/obs7120.test.cjs",
  "tests/diagnostico7111.test.cjs", "tests/rede7160.test.cjs",
];

const STANDALONE_TESTS = [
  "tests/cleanup-selection.test.cjs",
  "tests/network-dns.test.cjs",
  "tests/registry-feature.test.cjs",
  "tests/registry-roundtrip.test.cjs",
  "tests/test_auth_logout_screen.js",
  "tests/test_commercial_distribution_matrix.js",
  "tests/test_community_unlock.js",
  "tests/test_hardware_bios_matrix.js",
  "tests/test_network_entitlements.js",
  "tests/test_relays_integration.js",
  "tests/test_theme_lifecycle_onboarding.js",
  "tests/test_tweaks_and_traceroute.js",
  "tests/test_v73_integration.js",
];

const rootDir = path.resolve(__dirname, "..");
const failures = [];

console.log("=== [1/2] Executando suítes node --test ===");
const nodeTestRun = spawnSync(process.execPath, ["--test", ...NODE_TEST_SUITES], {
  cwd: rootDir,
  stdio: "inherit",
});
if (nodeTestRun.status !== 0) {
  failures.push("node --test");
}

console.log("\n=== [2/2] Executando suítes standalone ===");
for (const testFile of STANDALONE_TESTS) {
  console.log(`\n---> Executando ${testFile}`);
  const run = spawnSync(process.execPath, [testFile], {
    cwd: rootDir,
    stdio: "inherit",
  });
  if (run.status !== 0) {
    failures.push(testFile);
  }
}

console.log("\n=================================================");
if (failures.length === 0) {
  console.log(`TUDO APROVADO: ${NODE_TEST_SUITES.length} suítes node:test + ${STANDALONE_TESTS.length} scripts standalone.`);
  console.log("=================================================");
  process.exit(0);
} else {
  console.error(`FALHAS (${failures.length}): ${failures.join(", ")}`);
  console.log("=================================================");
  process.exit(1);
}
