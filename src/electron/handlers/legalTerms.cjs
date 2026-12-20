// ============================================================
// RAUL OTIMIZAÇÃO — GERENCIADOR DE TERMOS E ACEITE JURÍDICO v7.4.0
// legalTerms.cjs
//
// Termos de Uso, Política de Privacidade, Diretrizes de Backup
// e Registro auditável com Hash SHA-256 e timestamp.
// Preparado para revisão jurídica e conformidade consumerista.
// ============================================================

const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");

let PKG_VERSION = "7.4.0";
try {
  PKG_VERSION = require("../../../package.json").version || "7.4.0";
} catch (_) {}

const TERMS_VERSION = "1.0.0";

const LEGAL_DOCUMENTS = {
  "pt-BR": {
    version: TERMS_VERSION,
    title: "Termos de Uso, Responsabilidade Técnica e Política de Privacidade",
    lastUpdated: "2026-11-03",
    summary: [
      "Modificações no Sistema: O aplicativo altera chaves do Registro do Windows, serviços em segundo plano e diretivas de energia com o objetivo estrito de otimizar tempo de resposta e consumo de recursos.",
      "Variação de Resultados: Ganhos de taxa de quadros (FPS), latência e estabilidade dependem estritamente do hardware (processador, memória, placa de vídeo), drivers instalados e integridade prévia do sistema operacional.",
      "Compatibilidade Específica: Nem todas as otimizações são compatíveis com todos os computadores. O sistema inclui um verificador de compatibilidade que bloqueia ou alerta sobre ajustes incompatíveis.",
      "Necessidade de Reinicialização: Certas otimizações de temporizador do sistema (Timer Resolution), rede e subsistema gráfico exigem a reinicialização do Windows para entrarem em vigor.",
      "Escopo do Backup: A central de backup salva com precisão o estado original de cada parâmetro alterado pelo painel. No entanto, ela não substitui uma imagem completa do sistema operacional ou cópia de segurança dos seus arquivos pessoais.",
      "Proteção de Dados Pessoais: O usuário deve manter rotinas regulares de backup de seus arquivos pessoais em discos externos ou nuvem.",
      "Privilégios Administrativos: Operações que exigem privilégios elevados são transparentemente informadas e exigem elevação explícita via Controle de Conta de Usuário (UAC).",
      "Revisão Prévia: O usuário é encorajado a revisar cada ajuste, sua descrição técnica e o nível de risco associado antes de aplicar qualquer alteração em lote ou individual."
    ],
    fullText: `
TERMOS DE USO E RESPONSABILIDADE TÉCNICA — RAUL OTIMIZAÇÃO (v1.0.0)

1. INTRODUÇÃO E OBJETO
O Raul Otimização é uma ferramenta profissional desenvolvida para diagnóstico, manutenção, calibração de latência e otimização de parâmetros do sistema operacional Microsoft Windows, voltada para jogadores, profissionais de edição e entusiastas de hardware.

2. TRANSPARÊNCIA E NENHUMA ALTERAÇÃO OCULTA
O aplicativo opera sob o princípio da transparência técnica absoluta. Todas as intervenções — sejam elas em chaves do Registro do Windows (HKLM/HKCU), serviços de segundo plano (Win32_Service), planos de energia (powercfg) ou configurações de rede — são categorizadas com nível de risco (Baixo, Médio ou Alto) e descritas de forma inteligível ao usuário antes da aplicação.

3. LIMITAÇÃO DE ESCOPO E VARIABILIDADE DE RESULTADOS
Os resultados de desempenho e latência podem variar expressivamente entre diferentes configurações de hardware, revisões de BIOS/firmware e versões do Windows (Windows 10 e Windows 11). O software não faz promessas genéricas ou resultados garantidos de ganhos percentuais fixos de FPS, pois o desempenho final depende da sinergia entre hardware e software.

4. POLÍTICA DE BACKUP E RESTAURAÇÃO
Antes de permitir a execução de qualquer rotina de modificação, o Raul Otimização disponibiliza e incentiva a criação de um Ponto de Segurança e Backup Inicial. Os backups incluem a exportação das chaves de registro afetadas, estado dos serviços e parâmetros de energia com validação criptográfica SHA-256. A restauração pode ser executada a qualquer momento pela aba Configurações > Backup e Restauração.

5. POLÍTICA DE PRIVACIDADE E PROTEÇÃO DE DADOS
- Nenhum documento pessoal, histórico de navegação ou chave de criptografia (incluindo chaves do BitLocker) é coletado, transmitido ou armazenado.
- As consultas de diagnóstico de hardware e rede são executadas localmente na máquina através de APIs documentadas do sistema operacional (WMI, CIM, Netsh e PowerShell).
- Quando o usuário opta por autenticar sua conta (Discord/Google) ou validar licença VIP / desbloqueio comunitário, apenas os identificadores mínimos de sessão, plano e dispositivo necessários à autenticação são verificados junto ao portal oficial via conexão segura.
- O software não contém anunciantes de terceiros, mineradores ou código ofuscado.

6. DIRETRIZES DE SUPORTE E CONTATO
Em caso de dúvidas técnicas, relatórios de compatibilidade ou orientações para restauração de ambiente, os canais oficiais de atendimento e comunidade do projeto estão acessíveis na seção Sobre do aplicativo.
`
  },
  "en-US": {
    version: TERMS_VERSION,
    title: "Terms of Use, Technical Responsibility & Privacy Policy",
    lastUpdated: "2026-11-03",
    summary: [
      "System Modifications: The software adjusts Windows Registry keys, background services, and power policies to reduce latency and system overhead.",
      "Hardware Variation: FPS gains, latency reduction, and responsiveness depend on processor, RAM, graphics card, drivers, and OS integrity.",
      "Compatibility: Not all tweaks are suitable for all machines. A built-in compatibility checker warns or disables conflicting tweaks.",
      "Reboot Requirements: Certain timer, network, and kernel tweaks require an operating system reboot to take full effect.",
      "Backup Scope: The panel backs up all settings it alters with SHA-256 validation. It does not replace full disk images or personal document backups.",
      "Personal Data Safety: Users are responsible for maintaining independent backups of their personal files and documents.",
      "Admin Privileges: Actions requiring elevation are transparently indicated and require explicit User Account Control (UAC) authorization.",
      "Pre-Application Review: Users are encouraged to inspect individual tweaks, technical descriptions, and risk levels prior to applying."
    ],
    fullText: `
TERMS OF USE & TECHNICAL RESPONSIBILITY — RAUL OPTIMIZATION (v1.0.0)

1. INTRODUCTION & SCOPE
Raul Optimization is a professional utility engineered for diagnostics, maintenance, latency tuning, and parameter optimization on Microsoft Windows.

2. TRANSPARENCY & ZERO SILENT CHANGES
All adjustments made to Registry keys, Windows Services, power plans, or network adapters are categorized with transparent risk levels and human-readable descriptions prior to execution.

3. HARDWARE DIVERSITY & RESULTS
Performance benefits vary depending on specific hardware configurations, BIOS versions, and Windows builds. No arbitrary or fabricated gains are claimed.

4. BACKUP & RESTORATION MANDATE
Before applying tweaks, the application offers full initial baseline backups verified via SHA-256 hashes, accessible anytime in Settings > Backup & Restore.

5. PRIVACY & LOCAL PROCESSING
Diagnostics and network checks run strictly on the local machine. No personal documents, browsing data, or BitLocker recovery keys are accessed, collected, or uploaded.
`
  },
  "es-ES": {
    version: TERMS_VERSION,
    title: "Términos de Uso, Responsabilidad Técnica y Política de Privacidad",
    lastUpdated: "2026-11-03",
    summary: [
      "Modificaciones del Sistema: El software ajusta claves del Registro, servicios y directivas de energía para minimizar latencia.",
      "Variabilidad por Hardware: Las mejoras dependen del procesador, memoria RAM, tarjeta gráfica e integridad de Windows.",
      "Compatibilidad: No todas las optimizaciones son aptas para todos los ordenadores. La matriz de compatibilidad alerta sobre incompatibilidades.",
      "Reinicio Necesario: Ajustes de temporizador y red requieren reiniciar el equipo para activarse.",
      "Alcance del Respaldo: El respaldo guarda las configuraciones que el panel altera, pero no sustituye imágenes completas de disco.",
      "Seguridad de Archivos: El usuario debe mantener copias de seguridad de sus archivos personales.",
      "Permisos de Administrador: Las acciones con privilegios elevados se indican con claridad y exigen confirmación UAC.",
      "Revisión Previa: Recomendamos revisar las optimizaciones y niveles de riesgo antes de su aplicación."
    ],
    fullText: `
TÉRMINOS DE USO Y RESPONSABILIDAD TÉCNICA — RAUL OPTIMIZACIÓN (v1.0.0)

1. INTRODUCCIÓN Y OBJETO
Raul Optimización es una herramienta profesional de mantenimiento, diagnóstico y optimización para Microsoft Windows.

2. TRANSPARENCIA Y NINGÚN CAMBIO OCULTO
Cada ajuste en el Registro o Servicios se clasifica por nivel de riesgo y se explica con claridad antes de su ejecución.

3. POLÍTICA DE COPIA DE SEGURIDAD
El panel ofrece una copia de seguridad inicial verificada mediante hash SHA-256 para revertir ajustes en cualquier momento.

4. PRIVACIDAD TOTAL
Todo el procesamiento se realiza localmente en su ordenador. Ningún dato personal o clave de cifrado se transmite a servidores externos.
`
  }
};

let electronAppRef = null;

function getTermsDir() {
  if (electronAppRef && typeof electronAppRef.getPath === "function") {
    try {
      const dir = path.join(electronAppRef.getPath("userData"), "legal-terms");
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      return dir;
    } catch (_) {}
  }
  try {
    const { app } = require("electron");
    if (app && typeof app.getPath === "function") {
      const dir = path.join(app.getPath("userData"), "legal-terms");
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      return dir;
    }
  } catch (_) {}
  const baseDir = process.env.APPDATA || path.join(process.env.USERPROFILE || "", ".config");
  const dir = path.join(baseDir, "painel-otimizador-windows", "legal-terms");
  if (!fs.existsSync(dir)) {
    try { fs.mkdirSync(dir, { recursive: true }); } catch (_) {}
  }
  return dir;
}

function computeHash(text) {
  return crypto.createHash("sha256").update(String(text).trim()).digest("hex");
}

function getTerms(lang = "pt-BR") {
  const doc = LEGAL_DOCUMENTS[lang] || LEGAL_DOCUMENTS["pt-BR"];
  const hash = computeHash(doc.fullText);
  return {
    ...doc,
    hash
  };
}

function getAcceptanceHistory() {
  try {
    const historyFile = path.join(getTermsDir(), "terms-acceptance.json");
    if (!fs.existsSync(historyFile)) return [];
    const raw = fs.readFileSync(historyFile, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch (err) {
    console.error("[Terms getAcceptanceHistory Error]", err);
    return [];
  }
}

function recordAcceptance(payload = {}) {
  try {
    const lang = payload.language || "pt-BR";
    const doc = getTerms(lang);
    const historyFile = path.join(getTermsDir(), "terms-acceptance.json");
    const logFile = path.join(getTermsDir(), "terms-audit.log");

    const record = {
      id: `acceptance_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      timestamp: new Date().toISOString(),
      termsVersion: doc.version,
      appVersion: payload.appVersion || PKG_VERSION,
      language: lang,
      termsHash: doc.hash,
      explicitAcceptance: Boolean(payload.explicitAcceptance),
      user: os.userInfo()?.username || "LocalUser",
      machine: os.hostname()
    };

    const currentHistory = getAcceptanceHistory();
    currentHistory.push(record);
    fs.writeFileSync(historyFile, JSON.stringify(currentHistory, null, 2), "utf8");

    const logLine = `[${record.timestamp}] STATUS=1 | TERMS_ACCEPTANCE | VERSION=${record.termsVersion} | HASH=${record.termsHash.substring(0, 16)}... | USER=${record.user} | MSG=Aceite registrado com sucesso\n`;
    fs.appendFileSync(logFile, logLine, "utf8");

    return { ok: true, record };
  } catch (err) {
    console.error("[Terms recordAcceptance Error]", err);
    return { ok: false, error: err?.message || String(err) };
  }
}

function checkTermsAccepted() {
  const history = getAcceptanceHistory();
  const found = history.find((h) => h.termsVersion === TERMS_VERSION && h.explicitAcceptance === true);
  return {
    accepted: Boolean(found),
    latestRecord: found || null,
    currentVersion: TERMS_VERSION
  };
}

module.exports = {
  TERMS_VERSION,
  getTerms,
  recordAcceptance,
  getAcceptanceHistory,
  checkTermsAccepted,
  registerTermsHandlers: (ipcMain, appInstance) => {
    if (appInstance) electronAppRef = appInstance;
    ipcMain.handle("terms:get", async (_e, payload) => {
      return { ok: true, terms: getTerms(payload?.language || "pt-BR") };
    });

    ipcMain.handle("terms:record-acceptance", async (_e, payload) => {
      return recordAcceptance(payload);
    });

    ipcMain.handle("terms:get-history", async () => {
      return { ok: true, history: getAcceptanceHistory() };
    });

    ipcMain.handle("terms:check-status", async () => {
      return { ok: true, ...checkTermsAccepted() };
    });
  }
};
