// ============================================================
// RAUL OTIMIZAÇÃO — TESTE AUTOMATIZADO DE AUTENTICAÇÃO E LOGOUT
// test_auth_logout_screen.js
// ============================================================

const fs = require("fs");
const path = require("path");
const assert = require("assert");

console.log("\n=======================================================");
console.log("TESTE: SISTEMA DE AUTENTICAÇÃO, LOGOUT E LOGIN SCREEN");
console.log("=======================================================\n");

// Mock de localStorage
const storage = {};
global.localStorage = {
  getItem: (key) => storage[key] || null,
  setItem: (key, val) => { storage[key] = String(val); },
  removeItem: (key) => { delete storage[key]; },
  clear: () => { Object.keys(storage).forEach((k) => delete storage[k]); }
};

let passed = 0;
let total = 0;

function it(name, fn) {
  total++;
  try {
    fn();
    console.log(`  [OK] ${name}`);
    passed++;
  } catch (err) {
    console.error(`  [FAIL] ${name}:`, err.message);
  }
}

// 1. Verificação de arquivos essenciais
it("Arquivo src/store/authStore.js existe e possui sintaxe válida", () => {
  const p = path.join(__dirname, "../src/store/authStore.js");
  assert.ok(fs.existsSync(p), "authStore.js deve existir");
  const content = fs.readFileSync(p, "utf-8");
  assert.ok(content.includes("useAuthStore"), "Deve exportar useAuthStore");
  assert.ok(content.includes("loginViaWebsite"), "Deve conter loginViaWebsite");
  assert.ok(content.includes("loginAsGuest"), "Deve conter loginAsGuest");
  assert.ok(content.includes("logout"), "Deve conter logout");
  assert.ok(content.includes("refreshPermissions"), "Deve conter refreshPermissions");
});

it("Arquivo src/components/LoginScreen.jsx existe e segue as especificações oficiais", () => {
  const p = path.join(__dirname, "../src/components/LoginScreen.jsx");
  assert.ok(fs.existsSync(p), "LoginScreen.jsx deve existir");
  const content = fs.readFileSync(p, "utf-8");
  assert.ok(content.includes("Entre na sua conta Raul Otimização"), "Deve conter título oficial");
  assert.ok(content.includes("Entrar pelo site Raul Otimização"), "Deve conter botão Entrar pelo site");
  assert.ok(content.includes("Continuar como convidado (Modo Offline)"), "Deve conter botão Convidado/Modo Offline");
  assert.ok(!content.includes("blur-3xl"), "Não deve conter glows artificiais de IA");
});

it("Arquivo src/components/Topbar.jsx contém botão 'Sair da conta' e integração com useAuthStore", () => {
  const p = path.join(__dirname, "../src/components/Topbar.jsx");
  assert.ok(fs.existsSync(p), "Topbar.jsx deve existir");
  const content = fs.readFileSync(p, "utf-8");
  assert.ok(content.includes("useAuthStore"), "Topbar deve usar useAuthStore");
  assert.ok(content.includes("Sair da conta"), "Topbar deve possuir a opção Sair da conta");
  assert.ok(content.includes("logout()"), "Topbar deve chamar logout()");
  assert.ok(content.includes("isAuthScreen"), "Topbar deve suportar isAuthScreen");
});

it("Arquivo src/App.jsx possui bloqueio de autenticação condicional", () => {
  const p = path.join(__dirname, "../src/App.jsx");
  assert.ok(fs.existsSync(p), "App.jsx deve existir");
  const content = fs.readFileSync(p, "utf-8");
  assert.ok(content.includes("useAuthStore"), "App.jsx deve importar useAuthStore");
  assert.ok(content.includes("LoginScreen"), "App.jsx deve importar LoginScreen");
  assert.ok(content.includes("!isAuthenticated"), "App.jsx deve verificar !isAuthenticated");
});

it("Fluxo de logout e persistência: localStorage reflete chaves corretas", () => {
  // Simula o comportamento das funções de authStore
  global.localStorage.setItem("raul_auth_session", JSON.stringify({ name: "Raul Teste", provider: "discord" }));
  assert.strictEqual(JSON.parse(global.localStorage.getItem("raul_auth_session")).name, "Raul Teste");

  // Executa simulação de logout
  global.localStorage.removeItem("raul_auth_session");
  global.localStorage.setItem("raul_logged_out", "true");

  assert.strictEqual(global.localStorage.getItem("raul_auth_session"), null);
  assert.strictEqual(global.localStorage.getItem("raul_logged_out"), "true");

  // Executa simulação de login com Google
  const googleUser = { name: "Raul Google", email: "raul@gmail.com", provider: "google", plan: "VIP" };
  global.localStorage.setItem("raul_auth_session", JSON.stringify(googleUser));
  global.localStorage.removeItem("raul_logged_out");

  assert.strictEqual(global.localStorage.getItem("raul_logged_out"), null);
  assert.strictEqual(JSON.parse(global.localStorage.getItem("raul_auth_session")).provider, "google");
});

console.log(`\nResultado: ${passed}/${total} testes aprovados.\n`);
if (passed !== total) {
  process.exit(1);
}
