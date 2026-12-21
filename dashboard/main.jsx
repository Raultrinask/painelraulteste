import DiskManagement from "../src/pages/DiskManagement.jsx";
import ServicesPage from "../src/pages/ServicesPage.jsx";
import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Hardware, Diagnostic } from "./Hardware.jsx";
import OptimizationHub from "../src/pages/OptimizationHub.jsx";
import { PageActiveContext } from "../src/lib/pageActive.js";
import LoginScreen from "../src/components/LoginScreen.jsx";
import { useSession } from "./session.js";
import { useStandbyAutoRunner } from "../src/lib/standbyAuto.js";
import { MemoryRouter } from "react-router-dom";
import Memory from "../src/pages/Memory.jsx";
import ToastHost from "../src/components/ToastHost.jsx";
import { memoryApi } from "./memoryApi.js";
import Cleanup from "../src/pages/Cleanup.jsx";
import { cleanupApi } from "./cleanupApi.js";
import Connection from "./Connection.jsx";
import DashboardCards from "../src/components/DashboardCards.jsx";
import "../src/styles.css";
import "../src/mono.css";

const append = (series, value) => [...series.slice(-9), Math.round(value)];

function Dashboard({ active }) {
  const [activity, setActivity] = useState(null);
  const storage = activity?.storage;
  const [info, setInfo] = useState(null);
  const [cpu, setCpu] = useState([]);
  const [network, setNetwork] = useState(null);
  const [latency, setLatency] = useState([]);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let busy = false;
    let readingActivity = false;
    async function updateActivity() {
      if (readingActivity) return;
      readingActivity = true;
      try {
        const sample = await invoke("system_activity");
        if (!stopped) setActivity(sample);
      } catch {
        if (!stopped) setActivity({});
      } finally {
        readingActivity = false;
      }
    }
    const invoke = window.__TAURI__?.core?.invoke;
    async function refresh() {
      if (stopped || document.hidden || busy) return;
      busy = true;
      void updateActivity();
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
  }, [active]);

  return (
    <main className="home-dashboard w-full h-full overflow-auto space-y-3.5 p-6 text-white">
      <header className="flex items-center justify-between">
        <h1 className="text-xl font-bold">Raul Otimização</h1>
        <span className="text-xs text-zinc-400">Dashboard · Prévia de leitura</span>
      </header>
      {error && <p role="alert">Não foi possível ler o sistema. Abra a prévia pelo Tauri.</p>}
      <DashboardCards {...info} compact unit="GiB"
        diskTotal={storage ? storage.total / 2 ** 30 : 0}
        diskFree={storage ? storage.free / 2 ** 30 : 0}
        diskUsedPercent={storage ? Math.round(100 * (1 - storage.free / storage.total)) : 0}
        diskUnavailable={activity !== null && !storage} ramGB={info ? (info.totalMem / 2 ** 30).toFixed(1) : ""}
        cpuHistory={cpu} pingHistory={latency} pingMs={network?.latencyMs} pingOffline={network?.offline} />
      <Hardware activity={activity} />
      <Diagnostic />
      <p className="text-xs text-zinc-400">
        Atualização a cada 3,5 segundos. A CPU precisa de duas leituras.
        O ping mede a conexão TCP com 1.1.1.1 na porta 53. Uma falha pode ser específica desse destino.
      </p>
      <Connection />
    </main>
  );
}

function App() {
  const { account, restore, refresh, logout, isLoading } = useSession();
  useEffect(() => { void restore(); }, [restore]);
  useEffect(() => {
    if (!account?.authenticated || account.guest) return;
    const id = setInterval(refresh, 60000);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(id);
      window.removeEventListener("focus", refresh);
    };
  }, [account?.authenticated, account?.guest, refresh]);
  useStandbyAutoRunner(account?.automatic === true, "automatic");
  if (!account && isLoading) return <div role="status" className="grid h-full place-items-center">Abrindo painel…</div>;
  if (!account) return <LoginScreen useSession={useSession} />;
  return <Panel account={account} logout={logout} />;
}

function Panel({ account, logout }) {
  const [tab, setTab] = useState("Dashboard");
  const [disksOpened, openDisks] = useState(false);
  function showDisks() { openDisks(true); setTab("Discos e SSD"); }
  const [servicesOpened, openServices] = useState(false);
  function showServices() { openServices(true); setTab("Serviços"); }
  const [opened, setOpened] = useState(false);
  const [visited, setVisited] = useState(false);
  return (
    <MemoryRouter>
      <div className="flex flex-col h-full text-white">
        <nav className="flex flex-wrap gap-2 px-6 pt-3" aria-label="Seções">
          {["Dashboard", "Otimizações", "Limpeza", "Memória RAM", "Serviços", "Discos e SSD"].map(name =>
            <button key={name} className={tab === name ? "btn-primary" : "btn-ghost"}
              aria-pressed={tab === name} onClick={() => {
                if (name === "Discos e SSD") openDisks(true);
                if (name === "Serviços") openServices(true);
                if (name === "Limpeza") setVisited(true);
                if (name === "Otimizações") setOpened(true);
                setTab(name);
              }}>{name}</button>)}
          <div className="ml-auto flex min-w-0 items-center gap-2 text-xs">
            <span className="truncate" title={account.name}>{account.name} · {account.localOnly ? "Modo local" : account.offline ? "Offline" : account.vip ? "VIP" : "Grátis"}</span>
            {!account.localOnly && <button className="btn-ghost" onClick={logout}>Sair</button>}
          </div>
        </nav>
        <div className="flex-1 min-h-0">
          <div hidden={tab !== "Dashboard"} className="h-full"><Dashboard active={tab === "Dashboard"} /></div>
          {opened && <div hidden={tab !== "Otimizações"} className="h-full overflow-auto p-6">
            <PageActiveContext.Provider value={tab === "Otimizações"}>
              <OptimizationHub onDisks={showDisks} onServices={showServices} nativePreview canBatch={account.vip === true} />
            </PageActiveContext.Provider>
          </div>}
          {disksOpened && <div hidden={tab !== "Discos e SSD"} className="h-full overflow-auto p-6">
            <DiskManagement canOptimize={account.vip === true} />
          </div>}
          {servicesOpened && <div hidden={tab !== "Serviços"} className="h-full overflow-auto p-6">
            <PageActiveContext.Provider value={tab === "Serviços"}>
              <ServicesPage canBatch={account.vip === true} />
            </PageActiveContext.Provider>
          </div>}
          {visited && <div hidden={tab !== "Limpeza"} className="h-full overflow-auto p-6">
            <Cleanup api={cleanupApi} />
          </div>}
          {tab === "Memória RAM" && <div className="h-full overflow-auto p-6"><Memory automaticAvailable={account.automatic === true} /></div>}
        </div>
        <ToastHost />
      </div>
    </MemoryRouter>
  );
}

window.api = memoryApi;
createRoot(document.getElementById("root")).render(<App />);
