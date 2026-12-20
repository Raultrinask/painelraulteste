// A análise pertence à janela. Nenhum caminho é enviado pelo React.
const listeners = new Set();
const emit = event => listeners.forEach(listener => listener(event));
let scanId;

export const cleanupApi = {
  on(name, listener) {
    if (name !== "cleanup:run:progress") throw new Error("Evento desconhecido");
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  cancel: () => window.__TAURI__.core.invoke("cleanup_cancel"),
  async invoke(name, payload) {
    const { invoke, Channel } = window.__TAURI__.core;
    if (name === "cleanup:list") return invoke("cleanup_list");
    if (name === "cleanup:scan") {
      scanId = undefined;
      const result = await invoke("cleanup_scan");
      scanId = result.scanId;
      return result;
    }
    if (name !== "cleanup:run") throw new Error("Comando desconhecido");
    const progress = new Channel();
    progress.onmessage = emit;
    const result = await invoke("cleanup_run", { scanId, selected: payload.selected, progress });
    emit({ phase: "done", results: result.results });
    return result;
  },
};
