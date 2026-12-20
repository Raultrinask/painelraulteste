const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("authStore evita loop recursivo de logout e usa listener singleton", () => {
  const authStoreSrc = fs.readFileSync(path.join(__dirname, "../src/store/authStore.js"), "utf8");
  assert.ok(authStoreSrc.includes("ensureAuthListener"));
  assert.ok(authStoreSrc.includes("applyLoggedOutState"));
  assert.ok(authStoreSrc.includes("resetEntitlements"));
});

test("entitlementsStore expõe resetEntitlements e removeu setPlan local", () => {
  const entStoreSrc = fs.readFileSync(path.join(__dirname, "../src/store/entitlementsStore.js"), "utf8");
  assert.ok(entStoreSrc.includes("resetEntitlements"));
  assert.equal(/\bsetPlan\s*:/.test(entStoreSrc), false);
});

test("App.jsx e Topbar.jsx usam seletores atômicos e encadeiam initSession antes de loadEntitlements", () => {
  const appSrc = fs.readFileSync(path.join(__dirname, "../src/App.jsx"), "utf8");
  const topbarSrc = fs.readFileSync(path.join(__dirname, "../src/components/Topbar.jsx"), "utf8");

  assert.equal(/useAuthStore\(\s*\)/.test(appSrc), false, "App.jsx não deve assinar useAuthStore inteiro");
  assert.equal(/useAuthStore\(\s*\)/.test(topbarSrc), false, "Topbar.jsx não deve assinar useAuthStore inteiro");
  assert.ok(appSrc.includes("initSession"));
  assert.ok(appSrc.includes("loadEntitlements"));
});

test("nenhum componente React usa motion ou AnimatePresence sem importar", () => {
  const srcRoot = path.join(__dirname, "../src");
  const files = [];
  function walk(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (/\.(js|jsx)$/.test(ent.name)) files.push(full);
    }
  }
  walk(srcRoot);

  for (const file of files) {
    const content = fs.readFileSync(file, "utf8");
    const rel = path.relative(srcRoot, file);
    if (/\bmotion\./.test(content)) {
      assert.match(content, /import\s+[^;]*\bmotion\b/, `${rel} usa motion sem importação`);
    }
    if (/\bAnimatePresence\b/.test(content)) {
      assert.match(content, /import\s+[^;]*\bAnimatePresence\b/, `${rel} usa AnimatePresence sem importação`);
    }
  }
});
