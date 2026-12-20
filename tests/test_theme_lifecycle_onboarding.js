// ============================================================
// TESTE DE VERIFICAÇÃO AUTOMATIZADA — TEMA, CICLO DE VIDA E ONBOARDING
// Raul Otimização v7.3.0
// ============================================================

const fs = require("fs");
const path = require("path");
const assert = require("assert");

console.log("=================================================");
console.log("TESTE: SISTEMA DE TEMAS + CICLO DE VIDA ELECTRON");
console.log("=================================================\n");

let passedTests = 0;
let totalTests = 0;

function runTest(name, fn) {
  totalTests++;
  try {
    fn();
    console.log(`[PASS] ${name}`);
    passedTests++;
  } catch (err) {
    console.error(`[FAIL] ${name}:`, err.message);
  }
}

// 1. Verificação de Single Instance Lock e Remoção de Splash Window em main.cjs
runTest("Electron Lifecycle: Single Instance Lock em main.cjs", () => {
  const mainCjs = fs.readFileSync(path.join(__dirname, "../src/electron/main.cjs"), "utf8");
  assert(mainCjs.includes("app.requestSingleInstanceLock()"), "requestSingleInstanceLock ausente");
  assert(mainCjs.includes("second-instance"), "Handler second-instance ausente");
  assert(!mainCjs.includes("createSplashWindow"), "createSplashWindow ainda existe em main.cjs");
  assert(!mainCjs.includes("finishSplash"), "finishSplash ainda existe em main.cjs");
  assert(!mainCjs.includes("splashWindow"), "splashWindow ainda existe em main.cjs");
});

// 2. Verificação de Janela Única direta com ready-to-show
runTest("Electron Lifecycle: Janela Única com ready-to-show", () => {
  const mainCjs = fs.readFileSync(path.join(__dirname, "../src/electron/main.cjs"), "utf8");
  assert(mainCjs.includes("mainWindow.once(\"ready-to-show\""), "ready-to-show ausente em mainWindow");
});

// 3. Verificação de Design Tokens no styles.css
runTest("Theme Engine: Tokens de Design CSS Definidos em styles.css", () => {
  const css = fs.readFileSync(path.join(__dirname, "../src/styles.css"), "utf8");
  const requiredTokens = [
    "--app-background",
    "--sidebar-background",
    "--topbar-background",
    "--card-background",
    "--surface-secondary",
    "--surface-hover",
    "--border-color",
    "--text-primary",
    "--text-secondary",
    "--text-muted",
    "--accent-primary",
    "--modal-background",
    "--input-background"
  ];

  requiredTokens.forEach(token => {
    assert(css.includes(token), `Token CSS ausente: ${token}`);
  });
});

// 4. Verificação de Atributo data-theme e classes de compatibilidade
runTest("Theme Engine: Suporte a data-theme='dark' e data-theme='light'", () => {
  const css = fs.readFileSync(path.join(__dirname, "../src/styles.css"), "utf8");
  assert(css.includes("[data-theme=\"dark\"]"), "Seletor [data-theme='dark'] ausente");
  assert(css.includes("[data-theme=\"light\"]"), "Seletor [data-theme='light'] ausente");
  assert(css.includes("html.theme-light"), "Seletor html.theme-light ausente");
  assert(css.includes("html.theme-dark"), "Seletor html.theme-dark ausente");
});

// 5. Verificação da Inicialização Precoce do Tema via public/theme-init.js
runTest("Theme Engine: Early Theme Resolution via theme-init.js", () => {
  const indexHtml = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
  const themeInitJs = fs.readFileSync(path.join(__dirname, "../public/theme-init.js"), "utf8");
  assert(!/<script(?![^>]*\bsrc=)[^>]*>[\s\S]*?\S[\s\S]*?<\/script>/i.test(indexHtml), "index.html não deve conter script inline");
  assert(indexHtml.includes("theme-init.js"), "index.html deve carregar theme-init.js");
  assert(themeInitJs.includes("localStorage.getItem(\"raul_theme\")"), "Leitura prévia de tema ausente em theme-init.js");
  assert(themeInitJs.includes("data-theme"), "Atribuição data-theme em theme-init.js ausente");
  assert(!indexHtml.includes("class=\"bg-ink-950"), "Hardcoded bg-ink-950 ainda presente no body de index.html");
});

// 6. Verificação do theme.js (Zustand + matchMedia)
runTest("Theme Engine: theme.js implementa Zustand com matchMedia nativo", () => {
  const themeJs = fs.readFileSync(path.join(__dirname, "../src/lib/theme.js"), "utf8");
  assert(themeJs.includes("prefers-color-scheme: dark"), "matchMedia ausente");
  assert(themeJs.includes("data-theme"), "applyThemeToDom não define data-theme");
  assert(themeJs.includes("setTheme"), "Método setTheme ausente");
  assert(themeJs.includes("updateFromSystem"), "Método updateFromSystem ausente");
});

// 7. Verificação de Isolamento da Primeira Execução no App.jsx (Zero Dashboard Flash)
runTest("First-Run: Zero Dashboard Flash no App.jsx", () => {
  const appJsx = fs.readFileSync(path.join(__dirname, "../src/App.jsx"), "utf8");
  assert(appJsx.includes("isOnboardingCompleted"), "Estado isOnboardingCompleted ausente");
  assert(appJsx.includes("if (!isOnboardingCompleted)"), "Condição exclusiva de primeira execução ausente");
  assert(appJsx.includes("<FirstRunWizard"), "FirstRunWizard não chamado na primeira execução");
});

// 8. Verificação da Máquina de Estados no FirstRunWizard.jsx (7 estados, PT-BR)
runTest("FirstRunWizard: Máquina de Estados e Resunção Segura", () => {
  const wizardJsx = fs.readFileSync(path.join(__dirname, "../src/components/FirstRunWizard.jsx"), "utf8");
  assert(wizardJsx.includes("ONBOARDING_STATES"), "Constante ONBOARDING_STATES ausente");
  assert(wizardJsx.includes("NOT_STARTED"), "Estado NOT_STARTED ausente");
  assert(!wizardJsx.includes("LANGUAGE_SELECTED"), "Estado legado LANGUAGE_SELECTED não deve mais existir");
  assert(wizardJsx.includes("THEME_SELECTED"), "Estado THEME_SELECTED ausente");
  assert(wizardJsx.includes("TERMS_ACCEPTED"), "Estado TERMS_ACCEPTED ausente");
  assert(wizardJsx.includes("DIAGNOSTIC_RUNNING"), "Estado DIAGNOSTIC_RUNNING ausente");
  assert(wizardJsx.includes("BACKUP_RUNNING"), "Estado BACKUP_RUNNING ausente");
  assert(wizardJsx.includes("COMPLETED"), "Estado COMPLETED ausente");
  assert(wizardJsx.includes("raul_onboarding_state"), "Persistência do estado ausente");
});

// 9. Verificação de Abertura da Pasta de Backups
runTest("Backup System: IPC backup:open-folder registrado", () => {
  const backupCjs = fs.readFileSync(path.join(__dirname, "../src/electron/handlers/backupManager.cjs"), "utf8");
  const preloadCjs = fs.readFileSync(path.join(__dirname, "../src/electron/preload.cjs"), "utf8");
  const wizardJsx = fs.readFileSync(path.join(__dirname, "../src/components/FirstRunWizard.jsx"), "utf8");

  assert(backupCjs.includes("backup:open-folder"), "Handler backup:open-folder ausente em backupManager.cjs");
  assert(preloadCjs.includes("backup:open-folder"), "Whitelist backup:open-folder ausente em preload.cjs");
  assert(wizardJsx.includes("backup:open-folder"), "Chamada backup:open-folder ausente em FirstRunWizard.jsx");
  assert(wizardJsx.includes("Abrir Pasta de Backups"), "Botão de abrir pasta ausente no wizard");
});

// 10. Verificação da Topbar com Suporte a Tema e Primeira Execução
runTest("Topbar: Alternador de Tema e Suporte a isFirstRun", () => {
  const topbarJsx = fs.readFileSync(path.join(__dirname, "../src/components/Topbar.jsx"), "utf8");
  assert(topbarJsx.includes("isFirstRun"), "Prop isFirstRun ausente em Topbar");
  assert(topbarJsx.includes("cycleTheme"), "Função cycleTheme ausente em Topbar");
  assert(topbarJsx.includes("useThemeStore"), "useThemeStore não importado em Topbar");
});

// 11. Verificação do Dist Build após Vite
runTest("Vite Build Output: Integridade do pacote gerado em dist", () => {
  assert(fs.existsSync(path.join(__dirname, "../dist/index.html")), "dist/index.html não existe");
  const files = fs.readdirSync(path.join(__dirname, "../dist/assets"));
  assert(files.some(f => f.startsWith("index-") && f.endsWith(".css")), "CSS empacotado não encontrado");
  assert(files.some(f => f.startsWith("index-") && f.endsWith(".js")), "JS empacotado não encontrado");
});

console.log(`\n=================================================`);
console.log(`RESULTADO FINAL: ${passedTests} de ${totalTests} testes aprovados!`);
console.log(`=================================================`);

if (passedTests !== totalTests) {
  process.exit(1);
}
