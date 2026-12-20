import { panelRead, dropRead } from "../lib/panelReads.mjs";
import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import VirtualList from "../components/VirtualList.jsx";
import TabLoading from "../components/TabLoading.jsx";
import { useTabReady } from "../hooks/useTabReady.js";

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

function formatSize(kb) {
  const value = Number(kb) || 0;
  if (value <= 0) return "—";
  if (value < 1024) return `${value} KB`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} MB`;
  return `${(value / 1024 / 1024).toFixed(2)} GB`;
}

function formatDate(yyyymmdd) {
  if (!yyyymmdd || yyyymmdd.length !== 8) return "—";
  return `${yyyymmdd.slice(0, 4)}-${yyyymmdd.slice(4, 6)}-${yyyymmdd.slice(6, 8)}`;
}

export default function ProgramUninstaller() {
  const [apps, setApps] = useState([]);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState(null);
  const [search, setSearch] = useState("");
  const [uninstalling, setUninstalling] = useState({}); // { appId: "running" | "done" | "error" }
  const [message, setMessage] = useState(null);
  const isMountedRef = useRef(true);

  const scan = useCallback(async (force = false) => {
    if (!window.api?.invoke) return;
    setScanning(true);
    setError(null);
    try {
      const resp = await panelRead("uninstaller:scan", force ? { force: true } : undefined, force);
      if (!isMountedRef.current) return;
      const list = Array.isArray(resp) ? resp : resp?.items || resp?.data || [];
      setApps(list);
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

  const uninstall = async (app) => {
    if (!window.api) return;
    setUninstalling((prev) => ({ ...prev, [app.id]: "running" }));
    setMessage(null);
    try {
      const resp = await window.api.invoke("uninstaller:uninstall", app.id);
      dropRead("uninstaller:scan","apps:list","software:scan","debloater:scan");
      if (resp?.success === false || resp?.error) throw new Error(resp.error || "Falha na desinstalação");
      if (!isMountedRef.current) return;
      setUninstalling((prev) => ({ ...prev, [app.id]: "done" }));
      setMessage({ type: "success", text: `${app.name}: ${resp?.message || "Desinstalação iniciada"}` });
    } catch (e) {
      if (!isMountedRef.current) return;
      setUninstalling((prev) => ({ ...prev, [app.id]: "error" }));
      setMessage({ type: "error", text: `${app.name}: ${e?.message || "falhou"}` });
    }
  };

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    if (!q) return apps;
    return apps.filter((a) => `${a.name} ${a.publisher || ""}`.toLowerCase().includes(q));
  }, [apps, search]);

  const totalSize = useMemo(
    () => filtered.reduce((sum, a) => sum + Number(a.size || 0), 0),
    [filtered]
  );

  if (!tabReady || scanning) {
    return (
      <TabLoading
        fullHeight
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
          <p className="text-steel-400 text-sm">Programas instalados lidos do Registro do Windows</p>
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

      {/* Stats + search */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="flex gap-6">
          <div>
            <p className="text-[10px] text-steel-500 uppercase tracking-wider">Programas</p>
            <p className="text-lg font-bold text-white">{filtered.length}</p>
          </div>
          <div>
            <p className="text-[10px] text-steel-500 uppercase tracking-wider">Tamanho estimado</p>
            <p className="text-lg font-bold text-blue-400">{formatSize(totalSize)}</p>
          </div>
        </div>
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

      {/* List */}
      {filtered.length === 0 ? (
        <div className="card p-12 flex flex-col items-center justify-center gap-3">
          <Icon name="app" size={32} className="text-steel-600" />
          <p className="text-sm text-steel-400">{apps.length === 0 ? "Nenhum programa encontrado" : "Nenhum resultado para a busca"}</p>
        </div>
      ) : (
        <VirtualList
          items={filtered}
          estimateSize={74}
          itemGap={10}
          maxHeight="560px"
          getItemKey={(app, idx) => app.id || `${app.name}-${idx}`}
          renderItem={(app) => {
            const st = uninstalling[app.id];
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
                      {app.installDate && <><span className="mx-2 text-steel-600">•</span>Instalado em {formatDate(app.installDate)}</>}
                    </p>
                  </div>

                  <span className="text-xs text-steel-400 shrink-0 hidden sm:block">{formatSize(app.size)}</span>

                  <button
                    className={`btn text-xs py-1.5 px-3 shrink-0 ${st === "done" ? "btn-ghost text-emerald-400 border-emerald-500/40" : "btn-primary"}`}
                    onClick={() => uninstall(app)}
                    disabled={st === "running"}
                  >
                    {st === "running" ? (
                      <svg className="animate-spin h-3.5 w-3.5" viewBox="0 0 24 24" fill="none"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" /></svg>
                    ) : st === "done" ? (
                      <Icon name="check" size={14} />
                    ) : (
                      <><Icon name="trash" size={14} className="mr-1" />Desinstalar</>
                    )}
                  </button>
                </div>
              </div>
            );
          }}
        />
      )}
    </div>
  );
}