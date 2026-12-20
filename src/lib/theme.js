// ============================================================
// RAUL OTIMIZAÇÃO — GERENCIADOR CENTRAL DE TEMAS VISUAIS v7.3.0
// Modos: 'dark' (Escuro), 'light' (Claro), 'system' (Seguir Windows)
// Design Tokens via CSS Variables & Atributo data-theme
// ============================================================

import { create } from "zustand";

/**
 * Detecta a preferência nativa de tema do Windows / Sistema Operacional
 */
export function getSystemPreference() {
  if (typeof window !== "undefined" && window.matchMedia) {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  return "dark";
}

/**
 * Aplica o tema diretamente ao DOM raiz (<html>) de forma atômica
 * Define o atributo data-theme, classes de compatibilidade e color-scheme
 */
export function applyThemeToDom(resolvedTheme) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const isLight = resolvedTheme === "light";

  // Atributo oficial de design tokens
  root.setAttribute("data-theme", isLight ? "light" : "dark");

  // Classes de compatibilidade CSS
  if (isLight) {
    root.classList.remove("theme-dark");
    root.classList.add("theme-light");
  } else {
    root.classList.remove("theme-light");
    root.classList.add("theme-dark");
  }

  // Sugestão ao motor de renderização do Chromium
  root.style.colorScheme = isLight ? "light" : "dark";
}

/**
 * Store global de Tema (Zustand)
 */
export const useThemeStore = create((set, get) => {
  const savedTheme = (() => {
    try {
      return typeof localStorage !== "undefined" ? localStorage.getItem("raul_theme") || "dark" : "dark";
    } catch (_) {
      return "dark";
    }
  })();
  const initialMode = ["dark", "light", "system"].includes(savedTheme) ? savedTheme : "dark";
  const initialResolved = initialMode === "system" ? getSystemPreference() : initialMode;

  // Garante aplicação imediata no carregamento do módulo
  applyThemeToDom(initialResolved);

  return {
    mode: initialMode,
    resolvedTheme: initialResolved,

    /**
     * Altera o tema e persiste a escolha no localStorage
     * @param {'dark' | 'light' | 'system'} newMode
     */
    setTheme: (newMode) => {
      const mode = ["dark", "light", "system"].includes(newMode) ? newMode : "dark";
      if (typeof localStorage !== "undefined") {
        try {
          localStorage.setItem("raul_theme", mode);
        } catch (_) {}
      }
      const resolved = mode === "system" ? getSystemPreference() : mode;
      applyThemeToDom(resolved);
      set({ mode, resolvedTheme: resolved });
    },

    /**
     * Atualização em tempo real quando o Windows altera o tema (somente se mode === 'system')
     */
    updateFromSystem: () => {
      const { mode } = get();
      if (mode === "system") {
        const resolved = getSystemPreference();
        applyThemeToDom(resolved);
        set({ resolvedTheme: resolved });
      }
    }
  };
});

// Listener nativo do Windows / Chromium com cleanup para HMR/singleton
let cleanupThemeListener = null;
if (typeof window !== "undefined" && window.matchMedia) {
  try {
    if (typeof window.__raulThemeListenerCleanup === "function") {
      window.__raulThemeListenerCleanup();
    }
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const handler = () => {
      useThemeStore.getState().updateFromSystem();
    };

    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", handler);
      cleanupThemeListener = () => mq.removeEventListener("change", handler);
    } else if (typeof mq.addListener === "function") {
      mq.addListener(handler);
      cleanupThemeListener = () => mq.removeListener(handler);
    }
    window.__raulThemeListenerCleanup = cleanupThemeListener;
    if (import.meta && import.meta.hot) {
      import.meta.hot.dispose(() => {
        if (typeof cleanupThemeListener === "function") cleanupThemeListener();
      });
    }
  } catch (err) {
    console.warn("[Theme] Falha ao registrar listener de tema do sistema:", err);
  }
}

export default useThemeStore;
