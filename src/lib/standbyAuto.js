import { useEffect } from "react";
import { create } from "zustand";
import { pushToast } from "../store/toastStore.js";

const STORAGE_KEY = "raul_standby_auto_5m";
export const STANDBY_INTERVAL_MS = 5 * 60 * 1000;

function readInitialEnabled() {
  try {
    return localStorage.getItem(STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export const useStandbyAutoStore = create((set, get) => ({
  enabled: readInitialEnabled(),
  nextRunAt: readInitialEnabled() ? Date.now() + STANDBY_INTERVAL_MS : null,
  lastRunAt: null,
  lastFreedMb: null,
  lastError: null,
  running: false,

  setEnabled: (next) => {
    const enabled = Boolean(next);
    try {
      localStorage.setItem(STORAGE_KEY, String(enabled));
    } catch (_) {}
    set({
      enabled,
      nextRunAt: enabled ? Date.now() + STANDBY_INTERVAL_MS : null,
      lastError: null,
    });
  },

  runNow: async ({ silent = false, action = "run" } = {}) => {
    if (!window.api?.invoke || get().running) return null;
    set({ running: true, lastError: null });
    try {
      const res = await window.api.invoke("memory:standbylist", action);
      if (!res?.ok) {
        const msg = res?.needsAdmin
          ? "Execute o painel como Administrador para limpar a Standby List automaticamente."
          : res?.error || "Não foi possível limpar a Standby List.";
        set({
          lastError: msg,
          nextRunAt: get().enabled ? Date.now() + STANDBY_INTERVAL_MS : null,
        });
        if (!silent) pushToast({ type: "warning", title: "Memória em espera", message: msg });
        return res;
      }
      const freedMb = Number(res.freedMb) || 0;
      set({
        lastRunAt: Date.now(),
        lastFreedMb: freedMb,
        lastError: null,
        nextRunAt: get().enabled ? Date.now() + STANDBY_INTERVAL_MS : null,
      });
      if (!silent || freedMb > 0) {
        pushToast({
          type: "success",
          title: "Standby List limpa",
          message: freedMb > 0 ? `${freedMb.toLocaleString("pt-BR")} MB liberados automaticamente.` : "Limpeza concluída sem engasgos.",
        });
      }
      return res;
    } catch (err) {
      const msg = err?.message || String(err);
      set({
        lastError: msg,
        nextRunAt: get().enabled ? Date.now() + STANDBY_INTERVAL_MS : null,
      });
      return null;
    } finally {
      set({ running: false });
    }
  },
}));

export function useStandbyAutoRunner(active = true, action = "run") {
  const enabled = useStandbyAutoStore((s) => s.enabled);
  const runNow = useStandbyAutoStore((s) => s.runNow);

  useEffect(() => {
    if (!active || !enabled || !window.api?.invoke) return;
    if (!useStandbyAutoStore.getState().nextRunAt) {
      useStandbyAutoStore.setState({ nextRunAt: Date.now() + STANDBY_INTERVAL_MS });
    }
    const tick = setInterval(() => {
      const state = useStandbyAutoStore.getState();
      if (!state.enabled || state.running) return;
      if (state.nextRunAt && Date.now() >= state.nextRunAt) {
        void runNow({ silent: true, action });
      }
    }, 1000);
    return () => clearInterval(tick);
  }, [active, enabled, runNow, action]);
}
