// Compatibilidade com as consultas compartilhadas da tela React.
let report = null;
export const memoryApi = {
  async invoke(channel, payload = null) {
    const { invoke } = window.__TAURI__.core;
    if (channel === "diagnostic:last") return { report };
    if (channel === "diagnostic:run") {
      report = await invoke("diagnostic_run");
      return { report };
    }
    try {
      return await invoke("memory_request", { channel, payload: payload ?? null });
    } catch (error) {
      throw new Error(String(error));
    }
  },
  openExternal(url) {
    return this.invoke("app:openExternal", url).catch(console.error);
  },
};
