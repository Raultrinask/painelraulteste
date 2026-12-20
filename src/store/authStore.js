// ============================================================
// RAUL OTIMIZAÇÃO — STORE DE AUTENTICAÇÃO E SESSÃO
// src/store/authStore.js
//
// - Registro único de listener auth:state-changed (sem duplicidade)
// - Quebra do loop infinito de logout via applyLoggedOutState()
// - Sincronização automática de useEntitlementsStore em login/logout
// ============================================================

import { create } from "zustand";
import { useEntitlementsStore } from "./entitlementsStore.js";
import { useUnlockStore } from "./unlockStore.js";

const STORAGE_KEY = "raul_auth_session";
const LOGGED_OUT_KEY = "raul_logged_out";
let authListenerUnsubscribe = null;

function mapAuthUser(payload) {
  const userObj = payload?.user || {};
  const ent = payload?.entitlements || {};
  const isVip = Boolean(
    ent.isVip === true ||
      userObj.isVip === true ||
      (userObj.plan && String(userObj.plan).toUpperCase().includes("VIP")) ||
      (ent.plan && String(ent.plan).toUpperCase().includes("VIP"))
  );

  return {
    id: userObj.id || null,
    name: userObj.username || userObj.name || "Usuário Raul",
    email: userObj.email || "",
    avatar: userObj.avatar || userObj.avatarUrl || userObj.avatar_url || null,
    planSyncError: Boolean(userObj.planSyncError),
    plan: isVip ? "VIP Vitalício" : userObj.plan || "Grátis",
    isVip,
    supremacyActive: Boolean(ent.supremacyActive || ent.hasCommunityUnlock),
    role: isVip ? "Membro VIP Vitalício" : "Membro Comunitário",
    provider:
      userObj.linkedAccounts?.[0]?.provider ||
      (String(userObj.avatarUrl || userObj.avatar_url || "").includes("discordapp.com") ? "discord" : "site"),
    linkedAccounts: userObj.linkedAccounts || [],
    licenseKey: userObj.licenseKey || "",
    connectedAt: new Date().toISOString(),
  };
}

function getSavedSession() {
  try {
    if (typeof localStorage === "undefined") return null;
    if (localStorage.getItem(LOGGED_OUT_KEY) === "true") return null;
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function saveSessionLocally(mappedUser) {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(mappedUser));
      localStorage.removeItem(LOGGED_OUT_KEY);
    }
  } catch (_) {}
}

function applyLoggedOutState() {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.setItem(LOGGED_OUT_KEY, "true");
    }
  } catch (_) {}

  useAuthStore.setState({
    user: null,
    entitlements: null,
    isAuthenticated: false,
    isLoading: false,
    isWaitingWebAuth: false,
    error: null,
  });

  try {
    useEntitlementsStore.getState().resetEntitlements();
    useUnlockStore.getState().loadStatus(true, { force: true });
  } catch (_) {}
}

function applyAuthenticatedPayload(payload) {
  const mappedUser = mapAuthUser(payload);
  saveSessionLocally(mappedUser);

  useAuthStore.setState({
    user: mappedUser,
    entitlements: payload?.entitlements || null,
    isAuthenticated: true,
    isLoading: false,
    isWaitingWebAuth: false,
    error: null,
  });

  try {
    useEntitlementsStore.getState().setFromAuth(
      payload?.entitlements || {
        isVip: mappedUser.isVip,
        plan: mappedUser.isVip ? "VIP" : "FREE",
        supremacyActive: mappedUser.supremacyActive,
      }
    );
    useUnlockStore.getState().loadStatus(true, { force: true });
  } catch (_) {}

  return mappedUser;
}

function ensureAuthListener() {
  if (authListenerUnsubscribe || typeof window === "undefined") return;
  const authApi = window.electronAPI?.auth || window.api?.auth;
  if (!authApi || typeof authApi.onAuthStateChanged !== "function") return;

  authListenerUnsubscribe = authApi.onAuthStateChanged((data) => {
    if (data && data.isAuthenticated && data.user) {
      applyAuthenticatedPayload(data);
    } else if (data && data.isAuthenticated === false) {
      // Nunca chamar logout() aqui para não reiniciar loop IPC -> store -> IPC
      applyLoggedOutState();
    }
  });
}

const initialSession = getSavedSession();

export const useAuthStore = create((set, get) => ({
  user: initialSession,
  entitlements: null,
  isAuthenticated: !!initialSession,
  isLoading: false,
  isWaitingWebAuth: false,
  error: null,

  initSession: async () => {
    ensureAuthListener();
    try {
      const authApi = window.electronAPI?.auth || window.api?.auth;
      if (authApi && typeof authApi.getSession === "function") {
        const res = await authApi.getSession();
        if (res && res.ok && res.isAuthenticated && res.user) {
          applyAuthenticatedPayload(res);
          return true;
        }
        if (res && res.isAuthenticated === false && typeof localStorage !== "undefined") {
          const hadSaved = Boolean(get().user);
          if (hadSaved && (res.ok || get().user?.provider !== "guest")) {
            applyLoggedOutState();
          }
        }
      }
    } catch (err) {
      console.warn("[AuthStore] Erro ao validar sessão inicial:", err);
    }
    return false;
  },

  loginViaWebsite: async () => {
    ensureAuthListener();
    set({ isLoading: true, isWaitingWebAuth: true, error: null });

    try {
      const authApi = window.electronAPI?.auth || window.api?.auth;
      if (!authApi || typeof authApi.startWebLogin !== "function") {
        throw new Error("Módulo de autenticação Electron não disponível.");
      }

      const res = await authApi.startWebLogin();
      if (res && res.ok && res.user) {
        const mappedUser = applyAuthenticatedPayload(res);
        return { ok: true, user: mappedUser };
      }
      throw new Error("Resposta de autenticação inválida.");
    } catch (err) {
      const msg = err?.message || "Falha na autenticação pelo site.";
      set({ isLoading: false, isWaitingWebAuth: false, error: msg });
      return { ok: false, error: msg };
    }
  },

  pullLatestLogin: async () => {
    set({ isLoading: true, error: null });
    try {
      const authApi = window.electronAPI?.auth || window.api?.auth;
      if (!authApi || typeof authApi.pullLatestLogin !== "function") {
        set({ isLoading: false, error: "Sincronização indisponível fora do Electron." });
        return { ok: false };
      }
      const res = await authApi.pullLatestLogin();
      if (res && res.ok && res.user) {
        const mappedUser = applyAuthenticatedPayload(res);
        return { ok: true, user: mappedUser };
      }
      const msg = res?.error || "Nenhuma autorização recente encontrada no site para este computador.";
      set({ isLoading: false, error: msg });
      return { ok: false, error: msg };
    } catch (err) {
      const msg = err?.message || "Falha ao sincronizar sessão com o servidor.";
      set({ isLoading: false, error: msg });
      return { ok: false, error: msg };
    }
  },

  cancelWebLogin: async () => {
    try {
      const authApi = window.electronAPI?.auth || window.api?.auth;
      if (authApi && typeof authApi.cancelWebLogin === "function") {
        await authApi.cancelWebLogin();
      }
    } catch (_) {}
    set({ isLoading: false, isWaitingWebAuth: false });
  },

  loginAsGuest: () => {
    const guestUser = {
      name: "Convidado Local",
      email: "offline@localhost",
      provider: "guest",
      plan: "Grátis",
      isVip: false,
      supremacyActive: false,
      avatar: null,
      role: "Modo Offline",
      connectedAt: new Date().toISOString(),
    };

    saveSessionLocally(guestUser);
    const guestEntitlements = {
      plan: "FREE",
      isVip: false,
      supremacyActive: false,
      unlockedRam: false,
      unlockedBios: false,
      stateLabel: "FREE_NO_FEEDBACK",
    };

    set({
      user: guestUser,
      entitlements: guestEntitlements,
      isAuthenticated: true,
      isLoading: false,
      isWaitingWebAuth: false,
      error: null,
    });

    try {
      useEntitlementsStore.getState().setFromAuth(guestEntitlements);
    } catch (_) {}

    return { ok: true, user: guestUser };
  },

  refreshPermissions: async () => {
    try {
      const authApi = window.electronAPI?.auth || window.api?.auth;
      if (authApi && typeof authApi.refreshPermissions === "function") {
        const res = await authApi.refreshPermissions();
        if (res && res.ok && res.user) {
          const mappedUser = applyAuthenticatedPayload(res);
          if (res.isOfflineMode || mappedUser.planSyncError) {
            return { ok: false, error: res.isOfflineMode ? "Sem conexão com o site. Mostrando o último plano verificado." : "O site não confirmou a assinatura do plano. Verifique o servidor de login." };
          }
          return { ok: true, user: mappedUser, entitlements: res.entitlements };
        }
      }
    } catch (err) {
      console.warn("[AuthStore] Erro ao atualizar permissões:", err);
    }
    return { ok: false };
  },

  logout: async () => {
    applyLoggedOutState();
    try {
      const authApi = window.electronAPI?.auth || window.api?.auth;
      if (authApi && typeof authApi.logout === "function") {
        await authApi.logout();
      }
    } catch (_) {}
  },

  updateProfile: (updates) => {
    const current = get().user;
    if (!current) return;
    const merged = { ...current, ...updates };
    saveSessionLocally(merged);
    set({ user: merged });
  },

  clearError: () => set({ error: null }),
}));

ensureAuthListener();
