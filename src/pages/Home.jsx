import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import batchTweaks from "../electron/handlers/batchTweaks.json";
import { CONFIG } from "../config/links.js";
import { TWEAKS_CATALOG } from "../config/tweaksCatalog.js";
import TweakTriangle from "../features/dashboard/TweakTriangle.jsx";
import { buildTasks, countableTweaks, firstName, headline, pendingBasics, undoneTweaks } from "../features/dashboard/dashboard.mjs";
import { useLiveMetrics } from "../features/dashboard/useLiveMetrics.js";
import { ignoredTweaks } from "../features/optimization/UpdateWatch.jsx";
import { useBoost } from "../features/performance/GameBoost.jsx";
import { openExternalUrl } from "../lib/openExternal.js";
import { dropRead } from "../lib/panelReads.mjs";
import { usageLevel } from "../lib/usageLevel.mjs";
import { useAuthStore } from "../store/authStore.js";
import { useSystemStore } from "../store/systemStore";
import { pushToast } from "../store/toastStore.js";
import "../features/dashboard/dashboard.css";

const TASK_ROUTES = {
  network: "/network-cleanup",
  disk: "/limpeza",
  temp: "/limpeza",
  tweaks: "/otimizacao",
  undone: "/otimizacao",
  game: "/games",
};

function tweakRoute(tweak) {
  if (tweak.id === "disable_reserved_storage") return "/discos";
  if (tweak.id === "disable_sysmain") return "/servicos?q=SysMain";
  if (tweak.id === "disable_wsearch") return "/servicos?q=WSearch";
  return `/otimizacao?q=${encodeURIComponent(tweak.title)}`;
}

function Metric({ label, value, unit = "%", level }) {
  return <div><dt>{label}</dt><dd data-level={level}>{value == null ? "--" : `${value}${unit}`}</dd></div>;
}

export default function Home() {
  const navigate = useNavigate();
  const name = useAuthStore(s => firstName(s.user));
  const statuses = useSystemStore(s => s.optimizations.statuses);
  const loadedTweaks = useSystemStore(s => s.optimizations.tweaks);
  const checkError = useSystemStore(s => s.optimizations.error);
  const loadOptimizations = useSystemStore(s => s.loadOptimizations);
  const [dash, setDash] = useState(() => useSystemStore.getState().getCachedResource("home:dashboard") || null);
  const [running, setRunning] = useState(null);
  const [boost] = useBoost();
  const mounted = useRef(true);

  const load = useCallback(async (force = false) => {
    if (!window.api?.invoke) return;
    const read = useSystemStore.getState().preloadDashboard(force)
      .then(data => { if (mounted.current && data) setDash(data); })
      .catch(error => console.error("[Dashboard]", error));
    await Promise.all([read, loadOptimizations(force)]);
  }, [loadOptimizations]);

  useEffect(() => {
    mounted.current = true;
    void load();
    return () => { mounted.current = false; };
  }, [load]);

  const live = useLiveMetrics(dash?.sysRes);

  const drive = useMemo(() => {
    const disks = Array.isArray(dash?.diskRes) ? dash.diskRes : [];
    const main = disks.find(d => String(d.DeviceID || "").toUpperCase().startsWith("C")) || disks[0];
    const total = Number(main?.SizeGB) || 0, free = Number(main?.FreeGB) || 0;
    return total ? { total, free, used: Math.round(((total - free) / total) * 100) } : { total: 0, free: 0, used: null };
  }, [dash]);

  // A lista do Windows diz o que este PC aceita; antes dela chegar, vale o catálogo.
  const tweaks = useMemo(() => {
    const compatible = new Map(loadedTweaks.map(t => [t.id, t.compatible]));
    return countableTweaks(TWEAKS_CATALOG.map(t => ({ ...t, compatible: compatible.get(t.id) })), statuses);
  }, [loadedTweaks, statuses]);
  const ready = tweaks.some(t => ["applied", "not-applied"].includes(statuses[t.id]?.status));
  const basics = useMemo(() => pendingBasics(tweaks, statuses, batchTweaks), [tweaks, statuses]);
  const pending = tweaks.filter(t => statuses[t.id]?.status === "not-applied").length;

  const tasks = buildTasks({
    disk: drive.used, diskFree: drive.free, diskTotal: drive.total,
    memory: live.memory, offline: live.offline, tempMb: dash?.scanRes?.tempSizeMb,
    pending, basics: basics.length, undone: undoneTweaks(tweaks, statuses, ignoredTweaks()).length, game: boost?.active?.join(", "),
  });

  async function run(id) {
    if (TASK_ROUTES[id]) return navigate(TASK_ROUTES[id]);
    if (running || !window.api?.invoke) return;
    setRunning(id);
    const memory = id === "memory";
    try {
      const res = memory
        ? await window.api.invoke("memory:standbylist", "run")
        : await window.api.invoke("opt:apply", { ids: basics, action: "apply", batch: true });
      if (memory) dropRead("memory:usage", "memory:standbylist");
      if (!res?.ok) throw new Error(res?.error || res?.message || "Tente abrir o painel como administrador.");
      pushToast({
        type: "success",
        title: memory ? "Memória liberada" : "Ajustes ligados",
        message: memory ? "A memória em espera foi esvaziada." : `${basics.length} confirmados no Windows.`,
      });
    } catch (error) {
      pushToast({ type: "error", title: memory ? "A memória não foi liberada" : "Nem todos os ajustes foram ligados", message: String(error?.message || error) });
    } finally {
      await load(true);
      if (mounted.current) setRunning(null);
    }
  }

  const openTweak = useCallback(tweak => navigate(tweakRoute(tweak)), [navigate]);
  const openAll = useCallback(() => navigate("/otimizacao"), [navigate]);
  const retry = useCallback(() => load(true), [load]);

  return (
    <div className="dash">
      <div className="dash-main">
        <section className="dash-say">
          <h1>{headline({ name, ready: Boolean(dash) && live.memory != null, disk: drive.used, memory: live.memory, offline: live.offline })}</h1>
          <ul>
            {tasks.map((task, i) => (
              <li key={task.id}>
                <div><strong>{task.title}</strong><span>{task.detail}</span></div>
                <button type="button" className={i === 0 ? "dash-go is-first" : "dash-go"} disabled={Boolean(running)}
                  aria-label={`${task.action}: ${task.title}`} onClick={() => run(task.id)}>
                  {running === task.id ? "Aguarde…" : task.action}
                </button>
              </li>
            ))}
          </ul>
        </section>
        <TweakTriangle tweaks={tweaks} ready={ready} error={checkError} onOpen={openTweak} onOpenAll={openAll} onRetry={retry} />
      </div>
      <footer className="dash-live">
        <dl>
          <Metric label="Processador" value={live.cpu} />
          <Metric label="Memória" value={live.memory} level={live.memory == null ? undefined : usageLevel(live.memory)} />
          <Metric label="Disco C:" value={drive.used} level={drive.used == null ? undefined : usageLevel(drive.used)} />
          <Metric label="Ping" value={live.offline ? "Offline" : live.ping} unit={live.offline ? "" : " ms"} />
        </dl>
        <button type="button" onClick={() => openExternalUrl(CONFIG?.SUPREMACY?.WEBSITE || "https://supremacyhub.site/")}>
          Patrocinador <b>Supremacy</b>
        </button>
      </footer>
    </div>
  );
}
