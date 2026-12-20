import { useEffect } from "react";
import { useSystemStore } from "../store/systemStore";

export function isIdle() {
  return document.hidden || document.documentElement.hasAttribute("data-economy");
}

export function usePanelEconomy() {
  useEffect(() => {
    const root = document.documentElement;
    const update = enabled => {
      root.toggleAttribute("data-economy", enabled);
      if (enabled) useSystemStore.getState().discardExpired();
      window.dispatchEvent(new Event("panel-visibility"));
    };
    const off = window.api?.on?.("panel:economy", update);
    const restore = () => { if (root.hasAttribute("data-economy")) update(false); };
    window.addEventListener("focus", restore);
    return () => {
      off?.();
      window.removeEventListener("focus", restore);
      root.removeAttribute("data-economy");
    };
  }, []);
}

// Agenda a próxima leitura só depois de concluir a anterior.
export function observeVisible(read, interval) {
  let timer, disposed = false, running = false;
  async function refresh() {
    clearTimeout(timer);
    if (disposed || running || isIdle()) return;
    running = true;
    try { await read(); }
    finally {
      running = false;
      if (!disposed && !isIdle()) timer = setTimeout(refresh, interval);
    }
  }
  window.addEventListener("panel-visibility", refresh);
  document.addEventListener("visibilitychange", refresh);
  refresh();
  return () => {
    disposed = true;
    clearTimeout(timer);
    window.removeEventListener("panel-visibility", refresh);
    document.removeEventListener("visibilitychange", refresh);
  };
}
