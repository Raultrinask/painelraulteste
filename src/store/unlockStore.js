// ============================================================
// RAUL OTIMIZAÇÃO x SUPREMACY — STORE DE DESBLOQUEIO COMUNITÁRIO
// src/store/unlockStore.js
//
// Gerenciamento de estado comunitário via canal IPC autorizado
// (sem canais/funções de autoaprovação ou administração local).
// ============================================================

import { create } from "zustand";
import { CONFIG } from "../config/links.js";

const DEFAULT_CONFIG = {
  discordInvite: CONFIG?.SUPREMACY?.DISCORD || "https://discord.gg/VPS2ERa2w",
  guildId: "108392183921820160",
  feedbackChannel: "feedback-raul",
  instructions:
    "1. Entre no servidor Discord oficial da Supremacy.\n2. Navegue até o canal #feedback-raul.\n3. Envie sua opinião sincera (positiva, neutra ou construtiva).\n4. Copie o link da sua mensagem e informe seu usuário do Discord.",
};

export const useUnlockStore = create((set, get) => {
  let inFlightLoadStatus = null;
  let lastStatusLoadedAt = 0;

  return {
    isUnlocked: false,
  status: "BLOQUEADO",
  isLoading: false,
  isSubmitting: false,
  error: null,
  successCelebration: false,
  currentRequest: null,
  machineGuidMasked: "",
  config: DEFAULT_CONFIG,
  stats: {
    inviteClicks: 0,
    requestsCount: 0,
    validatedCount: 0,
    pendingCount: 0,
    rejectedCount: 0,
    unlockedCount: 0,
  },

  loadStatus: async (silent = false, options = {}) => {
    const force = Boolean(options?.force);
    if (inFlightLoadStatus) {
      return inFlightLoadStatus;
    }
    if (!force && lastStatusLoadedAt > 0 && Date.now() - lastStatusLoadedAt < 3000) {
      return { ok: true, isUnlocked: get().isUnlocked, status: get().status };
    }
    if (!silent) set({ isLoading: true, error: null });
    inFlightLoadStatus = (async () => {
      try {
        if (!window.api?.invoke) {
          set({ isLoading: false });
          return null;
        }
        const res = await window.api.invoke("unlock:get-status");
        if (res?.ok) {
          lastStatusLoadedAt = Date.now();
          const wasUnlocked = get().isUnlocked;
          const nowUnlocked = res.isUnlocked === true;
          const triggerCelebration = !wasUnlocked && nowUnlocked;

          set({
            isUnlocked: nowUnlocked,
            status: res.status || (nowUnlocked ? "APROVADO" : "BLOQUEADO"),
            machineGuidMasked: res.machineGuidMasked || "",
            currentRequest: res.currentRequest || null,
            config: { ...DEFAULT_CONFIG, ...(res.config || {}) },
            stats: res.stats || get().stats,
            isLoading: false,
            successCelebration: triggerCelebration ? true : get().successCelebration,
          });
          return res;
        }
        set({ isLoading: false });
        return null;
      } catch (err) {
        console.error("[unlockStore] Erro ao carregar status de desbloqueio:", err);
        set({ error: err?.message || String(err), isLoading: false });
        return null;
      } finally {
        inFlightLoadStatus = null;
      }
    })();
    return inFlightLoadStatus;
  },

  openDiscord: async () => {
    set({ error: null });
    try {
      if (window.api?.invoke) {
        const res = await window.api.invoke("unlock:open-discord");
        if (res?.ok) {
          set((state) => ({
            stats: { ...state.stats, inviteClicks: (state.stats.inviteClicks || 0) + 1 },
            status: state.isUnlocked ? "APROVADO" : "ACESSANDO DISCORD",
          }));
          return true;
        }
      } else {
        window.open(DEFAULT_CONFIG.discordInvite, "_blank", "noopener,noreferrer");
      }
    } catch (err) {
      set({ error: "Não foi possível abrir o link do Discord: " + (err?.message || err) });
    }
    return false;
  },

  submitFeedback: async ({ discordTag, messageLink, feedbackType = "neutro", comment = "" }) => {
    set({ isSubmitting: true, error: null });
    try {
      if (!window.api?.invoke) {
        throw new Error("Comunicação com o painel Electron não disponível.");
      }
      const res = await window.api.invoke("unlock:submit-request", {
        discordTag,
        messageLink,
        feedbackType,
        comment,
      });

      if (!res?.ok) {
        set({ isSubmitting: false, error: res?.error || "Falha ao registrar solicitação." });
        return { ok: false, error: res?.error };
      }

      if (res.alreadyUnlocked || res.status === "APROVADO") {
        set({
          isUnlocked: true,
          status: "APROVADO",
          isSubmitting: false,
          successCelebration: true,
        });
        return { ok: true, message: res.message };
      }

      set({
        isSubmitting: false,
        status: "VALIDANDO",
        currentRequest: res.request,
        error: null,
      });

      get().loadStatus(true, { force: true });
      return { ok: true, message: res.message };
    } catch (err) {
      const errorMsg = err?.message || String(err);
      set({ isSubmitting: false, error: errorMsg });
      return { ok: false, error: errorMsg };
    }
  },

  recheckStatus: async () => {
    try {
      if (!window.api?.invoke) return null;
      const res = await window.api.invoke("unlock:recheck-status");
      if (res?.ok) {
        lastStatusLoadedAt = Date.now();
        const wasUnlocked = get().isUnlocked;
        const nowUnlocked = res.isUnlocked === true;
        set({
          isUnlocked: nowUnlocked,
          status: res.status || (nowUnlocked ? "APROVADO" : "BLOQUEADO"),
          currentRequest: res.currentRequest || null,
          successCelebration: !wasUnlocked && nowUnlocked ? true : get().successCelebration,
        });
        return res;
      }
    } catch (err) {
      console.error("[unlockStore] Erro ao rechecar status:", err);
    }
    return null;
  },

  dismissCelebration: () => {
    set({ successCelebration: false });
  },
  };
});
