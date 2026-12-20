const test = require("node:test");
const assert = require("node:assert/strict");
const { getMemoryCompressionRecommendation } = require("../src/electron/handlers/memoryPolicy.cjs");

test("recomenda compactação para 8 GB ou menos", () => {
  assert.equal(getMemoryCompressionRecommendation(8), "enable");
  assert.equal(getMemoryCompressionRecommendation(4), "enable");
});

test("preserva o estado atual entre mais de 8 e 16 GB", () => {
  assert.equal(getMemoryCompressionRecommendation(8.01), "keep");
  assert.equal(getMemoryCompressionRecommendation(16), "keep");
});

test("RAM alta por si só não justifica desativar a compactação", () => {
  assert.equal(getMemoryCompressionRecommendation(16.01), "keep");
  assert.equal(getMemoryCompressionRecommendation(32), "keep");
});

test("não inventa recomendação sem quantidade de RAM válida", () => {
  assert.equal(getMemoryCompressionRecommendation(0), "unknown");
  assert.equal(getMemoryCompressionRecommendation("indisponível"), "unknown");
});

test("pressão de RAM considera a margem em bytes e em percentual", () => {
  const { getMemoryPressure } = require("../src/electron/handlers/memoryPolicy.cjs");
  const gb = 1024 ** 3;
  assert.equal(getMemoryPressure(4 * gb, 0.5 * gb), "high");
  assert.equal(getMemoryPressure(8 * gb, gb), "moderate");
  assert.equal(getMemoryPressure(64 * gb, 2 * gb), "high");
  assert.equal(getMemoryPressure(64 * gb, 9 * gb), "normal");
  assert.equal(getMemoryPressure(0, 0), "unknown");
});
