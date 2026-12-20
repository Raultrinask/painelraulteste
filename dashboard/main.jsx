import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import DashboardCards from "../src/components/DashboardCards.jsx";
import "../src/styles.css";
import "../src/mono.css";

const append = (series, value) => [...series.slice(-9), Math.round(value)];

function Dashboard() {
  const [info, setInfo] = useState(null);
  const [cpu, setCpu] = useState([]);
  const [network, setNetwork] = useState(null);
  const [latency, setLatency] = useState([]);
  const [error, setError] = useState(false);

  useEffect(() => {
    let stopped = false;
    let busy = false;
    const invoke = window.__TAURI__?.core?.invoke;
    async function refresh() {
      if (stopped || document.hidden || busy) return;
      busy = true;
      try {
        await Promise.all([
          (async () => {
            try {
              const sample = await invoke("system_info");
              if (stopped) return;
              setInfo(sample);
              setError(false);
              if (sample.cpuLoad != null) setCpu(series => append(series, sample.cpuLoad));
            } catch {
              if (!stopped) { setError(true); setInfo(null); setCpu([]); }
            }
          })(),
          (async () => {
            try {
              const result = await invoke("system_ping");
              if (stopped) return;
              setNetwork(result);
              if (result.ok) setLatency(series => append(series, result.latencyMs));
            } catch {
              if (!stopped) setNetwork({ offline: true });
            }
          })(),
        ]);
      } finally { busy = false; }
    }
    refresh();
    const timer = setInterval(refresh, 3500);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  return (
    <main className="home-dashboard w-full h-full overflow-auto space-y-3.5 p-6 text-white">
      <header className="flex items-center justify-between">
        <h1 className="text-xl font-bold">Raul Otimização</h1>
        <span className="text-xs text-zinc-400">Dashboard · Prévia de leitura</span>
      </header>
      {error && <p role="alert">Não foi possível ler o sistema. Abra a prévia pelo Tauri.</p>}
      <DashboardCards {...info} showDisk={false} ramGB={info ? (info.totalMem / 2 ** 30).toFixed(1) : ""}
        cpuHistory={cpu} pingHistory={latency} pingMs={network?.latencyMs} pingOffline={network?.offline} />
      <p className="text-xs text-zinc-400">
        Atualização a cada 3,5 segundos. A CPU precisa de duas leituras.
        O ping mede a conexão TCP com 1.1.1.1 na porta 53. Uma falha pode ser específica desse destino.
      </p>
    </main>
  );
}

createRoot(document.getElementById("root")).render(<Dashboard />);
