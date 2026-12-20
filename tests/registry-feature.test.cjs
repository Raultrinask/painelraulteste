const assert = require("node:assert/strict");
const path = require("node:path");
const { registerRegistryHandlers, validateStartupIssue } = require("../src/electron/handlers/registry.cjs");

const handlers = new Map();
const ipcMain = { handle: (channel, handler) => handlers.set(channel, handler) };
const scriptPath = (name) => path.join(__dirname, "..", "resources", "scripts", name);

registerRegistryHandlers(ipcMain, scriptPath);

async function main() {
  const progress = [];
  const event = { sender: { isDestroyed: () => false, send: (_channel, payload) => progress.push(payload) } };
  const result = await handlers.get("registry:scan")(event);

assert.equal(result.ok, true, "O scan IPC deve concluir com sucesso.");
for (const category of ["registry", "startup", "security", "performance"]) {
  assert.ok(result.byCategory[category], `A categoria ${category} deve existir.`);
  assert.ok(Array.isArray(result.byCategory[category].items), `A categoria ${category} deve retornar itens.`);
}
assert.ok(progress.some((item) => item.phase === "stage" && item.status === "done"), "O scan deve emitir progresso por etapa.");
assert.equal(validateStartupIssue({ category: "registry", action: "review-only", fixable: false }), false);
assert.equal(validateStartupIssue({ category: "startup", action: "disable-startup", fixable: true, registryPath: "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run", valueName: "Discord", valueData: "x" }), true);

const safeFix = await handlers.get("registry:fix")({}, { issues: result.byCategory.registry.items });
  assert.equal(safeFix.changed, 0, "Referencias de Registro devem permanecer apenas para revisao.");

  const batchFix = await handlers.get("registry:fix")({}, {
    issues: [
      { id: "one", category: "startup", action: "disable-startup", fixable: true },
      { id: "two", category: "startup", action: "disable-startup", fixable: true },
    ],
  });
  assert.equal(batchFix.ok, false, "O backend deve bloquear correcoes em lote.");
  assert.equal(batchFix.changed, 0, "Correcoes em lote nao podem alterar o sistema.");

  console.log("registry feature test: OK");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
