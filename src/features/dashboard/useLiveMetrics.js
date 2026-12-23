import { useEffect, useState } from "react";
import { observeVisible } from "../../lib/economy.js";
import { panelRead } from "../../lib/panelReads.mjs";

/** Processador, memória e ping ao vivo. A leitura para quando a janela está escondida ou em economia. */
export function useLiveMetrics(initial) {
  const [sys, setSys] = useState(null);
  const [ping, setPing] = useState({ ms: null, offline: false });
  useEffect(() => {
    if (!window.api?.invoke) return;
    let live = true;
    const stop = observeVisible(async () => {
      const [info, latency] = await Promise.allSettled([panelRead("system:info"), window.api.invoke("system:ping")]);
      if (!live) return;
      if (info.status === "fulfilled" && info.value) setSys(info.value);
      const value = latency.status === "fulfilled" ? latency.value : null;
      if (value) setPing({ ms: value.ok ? value.latencyMs : null, offline: !value.ok });
    }, 3500);
    return () => { live = false; stop(); };
  }, []);
  const now = sys || initial;
  const round = value => (value == null ? null : Math.round(value));
  return { cpu: round(now?.cpuLoad), memory: round(now?.memoryLoad), ping: ping.ms, offline: ping.offline };
}
