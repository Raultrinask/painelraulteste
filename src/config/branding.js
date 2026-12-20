// ============================================================
// BRANDING CENTRAL — Raul Otimização
// Fonte única de verdade para identidade do software.
// Todas as telas devem importar daqui — nunca duplicar strings.
// ============================================================

// Versão lida do package.json via Vite define (vite.config.cjs).
// Fallback para desenvolvimento caso a variável não esteja definida.
const APP_VERSION = typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "7.4.0";
const BUILD_ID = typeof __BUILD_ID__ !== "undefined" ? __BUILD_ID__ : "RO-DEV";

export const BRANDING = {
  name: "Raul Otimização",
  shortName: "Raul",
  tagline: "Performance System",
  publisher: "Raul Otimização",
  copyright: "© 2026 Raul Otimização",
  version: APP_VERSION,
  buildId: BUILD_ID,
  description:
    "Painel profissional de limpeza, otimização e manutenção do Windows.",

  // Identidade visual compartilhada do tema Supremacy.
  colors: {
    accent: "#5B4EB5",
    accentHover: "#7A6CEB",
    bg: "#08070D",
    surface: "#12101E",
    surfaceHover: "#1A172B",
    border: "#24203D",
    borderHighlight: "#3D3766",
  },
};

export default BRANDING;