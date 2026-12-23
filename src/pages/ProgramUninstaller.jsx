import { panelRead, dropRead, peekPanelRead } from "../lib/panelReads.mjs";
import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import VirtualList from "../components/VirtualList.jsx";
import TabLoading from "../components/TabLoading.jsx";
import { useTabReady } from "../hooks/useTabReady.js";
import DiskPicker from "../features/uninstaller/DiskPicker.jsx";
import DiskUsage from "../features/uninstaller/DiskUsage.jsx";
import RecentRemovals from "../features/uninstaller/RecentRemovals.jsx";
import UninstallFlow from "../features/uninstaller/UninstallFlow.jsx";
import { driveCounts, formatInstallDate, formatKb, NO_DRIVE, visiblePrograms } from "../lib/uninstallerView.mjs";

function Icon({ name, size = 18 }) {
  const common = { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true };
  if (name === "refresh") return <svg {...common}><path d="M20 11a8.1 8.1 0 0 0-14.8-4L3 9" /><path d="M3 4v5h5" /><path d="M4 13a8.1 8.1 0 0 0 14.8 4L21 15" /><path d="M21 20v-5h-5" /></svg>;
  if (name === "trash") return <svg {...common}><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6v14H5V6" /><path d="M10 11v5" /><path d="M14 11v5" /></svg>;
  if (name === "check") return <svg {...common}><path d="m5 12 4 4L19 6" /></svg>;
  if (name === "x") return <svg {...common}><path d="M18 6 6 18" /><path d="m6 6 12 12" /></svg>;
  if (name === "search") return <svg {...common}><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>;
  if (name === "app") return <svg {...common}><rect x="3" y="3" width="18" height="18" rx="3" /><path d="M3 9h18" /><path d="M9 21V9" /></svg>;
  return null;
}

export default function ProgramUninstaller() {
  const [apps, setApps] = useState([]);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState(null);
  const [search, setSearch] = useState("");
  const [disks, setDisks] = useState([]);
  const [drive, setDrive] = useState("all");
  const [view, setView] = useState("programs"); // "programs" | "usage"
  const [sort, setSort] = useState("name");
  const [target, setTarget] = useState(null);
  const [removals, setRemovals] = useState(0);
  const [message, setMessage] = useState(null);
  const isMountedRef = useRef(true);

  const scan = useCallback(async (force = false, quiet = false) => {
    if (!window.api?.invoke) return;
    const apply = (resp) => setApps(Array.isArray(resp) ? resp : resp?.items || resp?.data || []);
    const known = force ? null : peekPanelRead("uninstaller:scan");
    if (known) apply(known);
    else if (!quiet) setScanning(true);
    setError(null);
    // Os discos chegam por conta própria: a lista de programas nunca espera por eles.
    panelRead("disk:list", force ? { force: true } : undefined, force)
      .then((list) => { if (isMountedRef.current && Array.isArray(list)) setDisks(list); })
      .catch(() => {});
    try {
      const resp = await panelRead("uninstaller:scan", force ? { force: true } : undefined, force);
      if (isMountedRef.current) apply(resp);
    } catch (e) {
      if (isMountedRef.current) setError(e?.message || "Erro ao listar programas");
    } finally {
      if (isMountedRef.current) setScanning(false);
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const { ready: tabReady } = useTabReady("uninstaller", () => scan(false), {
    isReady: apps.length > 0,
  });

  // A lista some por baixo da janela só depois que o Windows confirma a mudança.
  const refresh = useCallback(() => {
    dropRead("uninstaller:scan", "apps:list", "software:scan", "debloater:scan", "disk:list");
    setRemovals((value) => value + 1);
    scan(true, true);
  }, [scan]);

  const closeFlow = useCallback(() => setTarget(null), []);

  const counts = useMemo(() => driveCounts(apps), [apps]);
  const filtered = useMemo(() => visiblePrograms(apps, { drive, search, sort }), [apps, drive, search, sort]);
  const canSeeUsage = drive !== "all" && drive !== NO_DRIVE;
  const showUsage = canSeeUsage && view === "usage";

  const totalSize = useMemo(
    () => filtered.reduce((sum, a) => sum + Number(a.size || 0), 0),
    [filtered]
  );

  if (!tabReady || scanning) {
    return (
      <TabLoading
        fullHeight
        heading="Desinstalador de Programas"
        title="Carregando Desinstalador"
        message="Listando programas instalados e resíduos…"
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Desinstalador de Programas</h1>
          <p className="text-steel-400 text-sm">Escolha um disco, veja o que tem nele e remova o programa junto com as sobras</p>
        </div>
        <button className="panel-scan-action" onClick={() => scan(true)} disabled={scanning}>
          <Icon name="refresh" size={17}/> Atualizar lista
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 flex items-start gap-3">
          <Icon name="x" size={16} className="text-rose-400 mt-0.5 shrink-0" />
          <div className="flex-1">
            <p className="text-sm font-medium text-rose-300">Falha ao listar programas</p>
            <p className="text-xs text-rose-400/80 mt-0.5 break-words">{error}</p>
          </div>
          <button onClick={() => setError(null)} className="text-rose-400 hover:text-rose-300 text-xs shrink-0">Fechar</button>
        </div>
      )}

      {message && (
        <div className={`rounded-xl border px-4 py-3 flex items-center gap-3 ${message.type === "success" ? "border-emerald-500/30 bg-emerald-500/10" : "border-rose-500/30 bg-rose-500/10"}`}>
          <Icon name={message.type === "success" ? "check" : "x"} size={16} className={message.type === "success" ? "text-emerald-400" : "text-rose-400"} />
          <p className={`text-sm ${message.type === "success" ? "text-emerald-300" : "text-rose-300"}`}>{message.text}</p>
          <button onClick={() => setMessage(null)} className="ml-auto text-steel-400 hover:text-white text-xs">Fechar</button>
        </div>
      )}

      <DiskPicker disks={disks} counts={counts} total={apps.length} value={drive} onChange={setDrive} />

      {canSeeUsage && (
        <div className="flex gap-2" role="group" aria-label="O que mostrar do disco">
          {[["programs", `Programas em ${drive}`], ["usage", "O que ocupa espaço"]].map(([id, label]) => (
            <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}
              className={`rounded-lg border px-3 py-1.5 text-xs transition-colors ${view === id ? "border-white/60 bg-white/5 text-white" : "border-ink-800 text-steel-400 hover:border-ink-700"}`}>
              {label}
            </button>
          ))}
        </div>
      )}

      {showUsage ? <DiskUsage drive={drive} /> : <>
      {/* Stats + search */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="flex gap-6">
          <div>
            <p className="text-[10px] text-steel-500 uppercase tracking-wider">Programas</p>
            <p className="text-lg font-bold text-white">{filtered.length}</p>
          </div>
          <div>
            <p className="text-[10px] text-steel-500 uppercase tracking-wider">Tamanho estimado</p>
            <p className="text-lg font-bold text-blue-400">{formatKb(totalSize)}</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
        <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Ordenar programas" className="bg-ink-900/60 border border-ink-800 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none">
          <option value="name">Nome</option>
          <option value="size">Maiores primeiro</option>
          <option value="date">Mais recentes primeiro</option>
        </select>
        <div className="relative inline-block w-56">
          <div className="absolute inset-y-0 left-3 flex items-center pointer-events-none">
            <Icon name="search" size={14} className="text-steel-500" />
          </div>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar programa…"
            className="bg-ink-900/60 border border-ink-800 rounded-lg pl-9 pr-3 py-1.5 text-xs text-white placeholder-steel-500 focus:outline-none focus:border-blue-500/50 transition-colors w-full"
          />
        </div>
        </div>
      </div>

      {/* List */}
      {filtered.length === 0 ? (
        <div className="card p-12 flex flex-col items-center justify-center gap-3">
          <Icon name="app" size={32} className="text-steel-600" />
          <p className="text-sm text-steel-400">{apps.length === 0 ? "Nenhum programa encontrado" : "Nenhum programa neste disco com essa busca"}</p>
        </div>
      ) : (
        <VirtualList
          items={filtered}
          estimateSize={74}
          itemGap={10}
          maxHeight="560px"
          getItemKey={(app, idx) => app.key || `${app.name}-${idx}`}
          renderItem={(app) => {
            return (
              <div className="card p-4 border-ink-800 hover:border-ink-700 transition-all duration-200">
                <div className="flex items-center gap-4">
                  <div className="p-2 rounded-lg bg-ink-800 text-steel-400 shrink-0">
                    <Icon name="app" size={16} />
                  </div>

                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-white truncate">{app.name}</p>
                    <p className="text-xs text-steel-500 truncate mt-0.5">
                      {app.version && <span>v{app.version}</span>}
                      {app.publisher && <span className="mx-2 text-steel-600">•</span>}
                      {app.publisher}
                      {formatInstallDate(app.installDate) && <><span className="mx-2 text-steel-600">•</span>Instalado em {formatInstallDate(app.installDate)}</>}
                    </p>
                  </div>

                  <span className="text-xs text-steel-400 shrink-0 hidden sm:block">{formatKb(app.size)}</span>

                  <button type="button" className="btn btn-primary text-xs py-1.5 px-3 shrink-0" onClick={() => setTarget(app)}>
                    <Icon name="trash" size={14} />Desinstalar
                  </button>
                </div>
              </div>
            );
          }}
        />
      )}
      </>}

      <RecentRemovals version={removals} onMessage={setMessage} />
      {target && <UninstallFlow program={target} onClose={closeFlow} onChanged={refresh} />}
    </div>
  );
}
