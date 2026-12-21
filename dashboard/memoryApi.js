// Compatibilidade com as consultas compartilhadas da tela React.
import { useSession } from "./session.js";
let report = null;
let sessionId = 0;
useSession.subscribe(({ account }) => { if (!account) { report = null; sessionId++; } });
export const memoryApi = {
  async invoke(channel, payload = null) {
    const { invoke } = window.__TAURI__.core;
    if (channel === "diagnostic:last") return { report };
    if (channel === "diagnostic:run") {
      const started = sessionId;
      const result = await invoke("diagnostic_run");
      if (started !== sessionId) return {};
      report = result;
      return { report };
    }
    try {
      return await invoke("memory_request", { channel, payload: payload ?? null });
    } catch (error) {
      if (channel === "memory:standbylist" && payload === "automatic") {
        await useSession.getState().refresh();
      }
      throw new Error(String(error));
    }
  },
  openExternal(url) {
    return this.invoke("app:openExternal", url).catch(console.error);
  },
};
