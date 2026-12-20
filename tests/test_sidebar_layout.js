// ============================================================
// TESTE DE CONFORMIDADE — LAYOUT E RESPONSIVIDADE DA SIDEBAR
// tests/test_sidebar_layout.js
// ============================================================

const fs = require("fs");
const path = require("path");
const assert = require("assert");

console.log("=================================================");
console.log("TESTE: ESTRUTURA E RESPONSIVIDADE DA SIDEBAR");
console.log("=================================================");

const sidebarPath = path.join(__dirname, "../src/components/Sidebar.jsx");
const stylesPath = path.join(__dirname, "../src/styles.css");
const appPath = path.join(__dirname, "../src/App.jsx");

const sidebarCode = fs.readFileSync(sidebarPath, "utf-8");
const stylesCode = fs.readFileSync(stylesPath, "utf-8");
const appCode = fs.readFileSync(appPath, "utf-8");

// 1. App Container Layout
console.log("[Verificando] App.jsx Container Hierarchy...");
assert(appCode.includes("min-h-0 w-full overflow-hidden relative"), "App.jsx deve ter min-h-0 no container principal");
assert(appCode.includes("<Sidebar"), "Sidebar deve estar montada no container principal");
console.log("[PASS] App.jsx container hierarchy correto com min-h-0");

// 2. Sidebar Component Structure
console.log("[Verificando] Sidebar.jsx Component Layout...");
assert(sidebarCode.includes("relative shrink-0 h-full max-h-full min-h-0 select-none"), "Wrapper da sidebar deve ter relative h-full min-h-0");
assert(sidebarCode.includes("absolute top-0 bottom-0 left-0 z-40 h-full max-h-full min-h-0 select-none flex flex-col"), "Aside deve ser flex-col com h-full e min-h-0");
assert(!sidebarCode.includes('contain: "layout paint"'), "Contain layout paint não deve bloquear scroll");

// 3. Header, Nav and Footer Hierarchy
console.log("[Verificando] Hierarquia Header -> Scroll Central -> Footer Fixo...");
assert(sidebarCode.includes("sidebar-header shrink-0 h-9"), "Header deve ter shrink-0 e altura de 36px (h-9)");
assert(sidebarCode.includes("sidebar-scroll flex-1 min-h-0 overflow-y-auto overflow-x-hidden"), "Área de navegação central deve ter flex-1 min-h-0 overflow-y-auto");
assert(sidebarCode.includes("sidebar-footer shrink-0 p-2 border-t"), "Footer deve ter classe sidebar-footer e shrink-0");
assert(sidebarCode.includes("Configurações"), "Footer deve conter botão de Configurações");
assert(sidebarCode.includes("BRANDING.version"), "Footer deve exibir versão da marca");
console.log("[PASS] Hierarquia da Sidebar validada com sucesso");

// 4. CSS Rules & Discreet Scrollbar
console.log("[Verificando] CSS Rules em styles.css...");
assert(stylesCode.includes(".sidebar-scroll {"), "styles.css deve ter regras para .sidebar-scroll");
assert(stylesCode.includes("flex: 1 1 0% !important;"), "sidebar-scroll deve ter flex: 1 1 0% !important");
assert(stylesCode.includes("min-height: 0 !important;"), "sidebar-scroll deve ter min-height: 0 !important");
assert(stylesCode.includes("scrollbar-width: thin !important;"), "sidebar-scroll deve ter scrollbar-width: thin");
assert(stylesCode.includes("width: 4px !important;"), "Scrollbar webkit deve ter 4px de largura discreta");
assert(stylesCode.includes("rgba(122, 108, 235,"), "Thumb do scrollbar deve usar cor acentuada violeta do Raul Otimização");
console.log("[PASS] Scrollbar discreto e regras flexbox validadas");

// 5. Total Nav Items
console.log("[Verificando] Quantidade de Itens de Navegação...");
const menuCode = fs.readFileSync(path.resolve(__dirname, "../src/config/menu.mjs"), "utf8");
const itemMatches = (menuCode.match(/path:\s*"/g) || []).length;
assert(itemMatches >= 18, `Deveria ter pelo menos 18 rotas na navegação, encontrado: ${itemMatches}`);
console.log(`[PASS] ${itemMatches} rotas de navegação preservadas sem ocultação artificial`);

console.log("\n=================================================");
console.log("RESULTADO FINAL: Todos os testes da Sidebar aprovados!");
console.log("=================================================");
