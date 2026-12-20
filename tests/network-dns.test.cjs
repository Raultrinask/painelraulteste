const assert = require("node:assert/strict");
const { registerNetworkHandlers } = require("../src/electron/handlers/network.cjs");

const handlers = new Map();
const ipcMain = { handle: (channel, handler) => handlers.set(channel, handler) };

registerNetworkHandlers(ipcMain, () => "unused");

async function main() {
  const setDns = handlers.get("network:set-dns");
  assert.ok(setDns, "O handler de aplicação de DNS deve ser registrado.");

  const resUnknown = await setDns({}, { provider: "unknown", interfaceIndex: 7 });
  assert.equal(resUnknown.ok, false);
  assert.equal(resUnknown.status, 0);
  assert.ok(resUnknown.error.includes("Provedor desconhecido: unknown"));

  const resInvalidIf = await setDns({}, { provider: "google", interfaceIndex: "invalid" });
  assert.equal(resInvalidIf.ok, false);
  assert.equal(resInvalidIf.status, 0);
  assert.ok(resInvalidIf.error.includes("adaptador de rede válido"));

  const resNull = await setDns({}, null);
  assert.equal(resNull.ok, false);
  assert.equal(resNull.status, 0);
  assert.ok(resNull.error.includes("adaptador de rede válido"));

  const resBadIp = await setDns({}, { provider: "custom", interfaceIndex: 1, primary: "not-an-ip" });
  assert.equal(resBadIp.ok, false);
  assert.equal(resBadIp.status, 0);
  assert.ok(resBadIp.error.includes("IPv4 primário inválido"));

  console.log("network DNS validation test: OK");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
