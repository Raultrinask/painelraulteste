const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const load = () => import(pathToFileURL(path.join(__dirname, "../src/lib/softwareUpdates.mjs")).href);
const app = (id, currentVersion, newVersion, extra = {}) => ({
  id, name: id, currentVersion, newVersion, source: "winget", updateAvailable: Boolean(newVersion), ...extra,
});

test("a aba de atualizações mostra só apps com atualização pelo Winget", async () => {
  const { pendingUpdates } = await load();
  const result = pendingUpdates([
    app("Microsoft.XboxTCUI", "1.24.10001.0", null),
    app("RARLab.WinRAR", "1.0.0.2", null),
    app("RARLab.WinRAR", "7.23.0", "7.30.0"),
    app("yt-dlp.yt-dlp", "2026.10.26", "2026.12.12"),
    app("Loja.App", "1.0", "2.0", { source: "msstore" }),
    app("Sem.Versao", "Desconhecido", "2.0"),
    app("Igual.App", "2.0", "2.0"),
    null,
  ]);
  assert.deepEqual(result.map(({ id, newVersion }) => [id, newVersion]), [
    ["RARLab.WinRAR", "7.30.0"],
    ["yt-dlp.yt-dlp", "2026.12.12"],
  ]);
});

test("os contadores separam major, minor e patch", async () => {
  const { pendingUpdates } = await load();
  const types = pendingUpdates([
    app("a", "1.9", "2.0"), app("b", "7.23.0", "7.30.0"), app("c", "1.2.3", "1.2.4"), app("d", "1", "1.0.1"),
  ]).map((item) => item.type);
  assert.deepEqual(types, ["major", "minor", "patch", "patch"]);
});

test("lista vazia ou inválida não quebra a aba", async () => {
  const { pendingUpdates } = await load();
  assert.deepEqual(pendingUpdates(undefined), []);
  assert.deepEqual(pendingUpdates([app("x", "1.0", null)]), []);
});
