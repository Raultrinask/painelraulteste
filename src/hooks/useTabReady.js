import { useEffect, useRef, useState, useCallback } from "react";
import { TAB_LOADING_MAX } from "../components/TabLoading.jsx";

const warmTabs = new Set();

export function markTabWarm(tabKey) {
  if (tabKey) warmTabs.add(tabKey);
}

export function isTabWarm(tabKey) {
  return Boolean(tabKey && warmTabs.has(tabKey));
}

export function resetWarmTabs() {
  warmTabs.clear();
}

/**
 * Garante que a aba só seja revelada ao usuário após concluir o carregamento inicial.
 * - A inicialização não aguarda um frame adicional.
 * - A prontidão da tela é independente do cache de leituras.
 * - Aplica timeout de segurança para nunca prender o usuário em tela de carregamento.
 */
export function useTabReady(tabKey, initFn = null, options = {}) {
  const { skipIfWarm = true, isReady = false, timeoutMs = TAB_LOADING_MAX } = options;
  // Uma visita anterior não preserva o estado local de uma página desmontada.
  const alreadyWarm = Boolean(isReady || (!initFn && skipIfWarm && tabKey && warmTabs.has(tabKey)));

  const [ready, setReady] = useState(alreadyWarm);
  const initRef = useRef(initFn);
  initRef.current = initFn;
  const startedRef = useRef(alreadyWarm);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const markReady = useCallback(() => {
    if (tabKey) warmTabs.add(tabKey);
    if (mountedRef.current) setReady(true);
  }, [tabKey]);

  useEffect(() => {
    if (isReady) {
      if (tabKey) warmTabs.add(tabKey);
      setReady(true);
    }
  }, [isReady, tabKey]);

  useEffect(() => {
    if (ready || startedRef.current) return;
    startedRef.current = true;

    let cancelled = false;
    const safetyTimer = setTimeout(() => {
      if (!cancelled && mountedRef.current) {
        if (tabKey) warmTabs.add(tabKey);
        setReady(true);
      }
    }, timeoutMs);

    const runInit = async () => {
      try {
        if (typeof initRef.current === "function") {
          await initRef.current();
        }
      } catch (_) {
      } finally {
        clearTimeout(safetyTimer);
        if (!cancelled && mountedRef.current) {
          if (tabKey) warmTabs.add(tabKey);
          setReady(true);
        }
      }
    };

    // Agrupa a inicialização no mesmo ciclo e descarta montagens canceladas.
    queueMicrotask(() => { if (!cancelled) void runInit(); });

    return () => {
      cancelled = true;
      startedRef.current = false; // Permite reiniciar após o ciclo de montagem do StrictMode.
      clearTimeout(safetyTimer);
    };
  }, [ready, tabKey, timeoutMs]);

  return { ready, markReady };
}

export default useTabReady;
