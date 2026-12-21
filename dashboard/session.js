import { create } from "zustand";
import { clearPanelReads } from "../src/lib/panelReads.mjs";
import { useStandbyAutoStore } from "../src/lib/standbyAuto.js";

const request = action => window.__TAURI__.core.invoke("auth_request", { action });
let revision = 0;

function stopAutomation() {
  const store = useStandbyAutoStore;
  if (store.getState().enabled) store.getState().setEnabled(false);
  store.setState({ lastRunAt: null, lastFreedMb: null, lastError: null });
}

export const useSession = create((set, get) => {
  async function update(action) {
    const refreshing = action === "refresh";
    if (refreshing && (get().isLoading || get().isWaitingWebAuth || get().refreshing)) return;
    const ticket = ++revision;
    if (refreshing) set({ refreshing: true });
    else {
      clearPanelReads();
      if (action !== "restore") stopAutomation();
      set({ account: null, error: null, refreshing: false, isLoading: action !== "login", isWaitingWebAuth: action === "login" });
    }
    try {
      const account = await request(action);
      if (ticket !== revision) return;
      if (!account.automatic) stopAutomation();
      if (account.automatic && !get().account?.automatic) {
        const admin = await window.api.invoke("system:isAdmin");
        if (ticket !== revision) return;
        account.automatic = Boolean(admin?.isAdmin);
        if (!account.automatic) stopAutomation();
      }
      if (!account.authenticated) clearPanelReads();
      set({ account: account.authenticated ? account : null, error: null });
    } catch (e) {
      if (ticket !== revision) return;
      stopAutomation();
      set({ account: null, error: String(e) });
    } finally {
      if (ticket === revision) set({ isLoading: false, refreshing: false, isWaitingWebAuth: false });
    }
  }
  return {
    account: null, isLoading: true, isWaitingWebAuth: false, error: null,
    clearError: () => set({ error: null }),
    restore: () => update("restore"),
    refresh: () => update("refresh"),
    logout: () => update("logout"),
    loginViaWebsite: () => update("login"),
    loginAsGuest: () => update("guest"),
    cancelWebLogin: () => update("cancel"),
    pullLatestLogin: async () => {
      if (!get().isWaitingWebAuth) return update("restore");
      try { await request("sync"); } catch (e) { set({ error: String(e) }); }
    },
  };
});
