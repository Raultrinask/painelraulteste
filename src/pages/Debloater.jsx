import { panelRead, dropRead, peekPanelRead } from "../lib/panelReads.mjs";
import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import TabLoading from "../components/TabLoading.jsx";
import VirtualList from "../components/VirtualList.jsx";
import ConfirmDialog from "../components/ConfirmDialog.jsx";

function Icon({ name, size = 18 }) {
  const common = { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true };
  if (name === "refresh") return <svg {...common}><path d="M20 11a8.1 8.1 0 0 0-14.8-4L3 9" /><path d="M3 4v5h5" /><path d="M4 13a8.1 8.1 0 0 0 14.8 4L21 15" /><path d="M21 20v-5h-5" /></svg>;
  if (name === "trash") return <svg {...common}><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6v14H5V6" /><path d="M10 11v5" /><path d="M14 11v5" /></svg>;
  if (name === "check") return <svg {...common}><path d="m5 12 4 4L19 6" /></svg>;
  if (name === "x") return <svg {...common}><path d="M18 6 6 18" /><path d="m6 6 12 12" /></svg>;
  if (name === "search") return <svg {...common}><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>;
  if (name === "box") return <svg {...common}><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z" /><path d="m4 7.5 8 4.5 8-4.5" /><path d="M12 12v9" /></svg>;
  return null;
}

const STATUS_STYLE = {
  "Recomendado": { chip: "border-rose-500/40 text-rose-400 bg-rose-500/10", label: "Recomendado remover" },
  "Opcional": { chip: "border-amber-500/40 text-amber-400 bg-amber-500/10", label: "Opcional" },
  "Não recomendado": { chip: "border-ink-700 text-steel-500 bg-ink-800/50", label: "Manter" },
};

export default function Debloater() {
  const [apps, setApps] = useState([]);
  const [scanning, setScanning] = useState(true);
  const [error, setError] = useState(null);
  const [selected, setSelected] = useState(new Set());
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [removing, setRemoving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState(null);
  const isMountedRef = useRef(true);
  const activeScan = useRef(false);

  const scan = useCallback(async (force=true) => {
    if (activeScan.current) return;
    if (!window.api) {
      setScanning(false);
      setError("Leitura de aplicativos indisponível.");
      return;
    }
    activeScan.current = true;
    const known = force ? null : peekPanelRead("debloater:scan");
    setScanning(!known);
    setError(null);
    setSelected(new Set());
    const apply = (resp) => {
      if (resp?.ok === false) throw Error(resp.error || "Não foi possível listar os aplicativos.");
      const raw = Array.isArray(resp) ? resp : resp?.items || resp?.data || [];
      // Deduplica por nome (pacotes x64/x86/arm aparecem múltiplas vezes
      // no Get-AppxPackage com o mesmo Name) e adiciona índice único.
      const seen = new Set();
      const list = [];
      raw.forEach((app, idx) => {
        const name = app.name || app.id;
        if (seen.has(name)) return;
        seen.add(name);
        list.push({ ...app, id: app.id || name, _key: `${name}-${idx}` });
      });
      setApps(list);
    };
    try {
      if (known) apply(known);
      const resp = await panelRead("debloater:scan", undefined, force);
      if (isMountedRef.current) apply(resp);
    } catch (e) {
      if (isMountedRef.current) setError(e?.message || "Erro ao escanear aplicativos");
    } finally {
      activeScan.current = false;
      if (isMountedRef.current) setScanning(false);
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    scan(false);
    return () => {
      isMountedRef.current = false;
    };
  }, [scan]);

  const removeSelected = async () => {
    if (!window.api || selected.size === 0) return;
    setConfirming(false);
    setRemoving(true);
    setMessage(null);
    try {
      const resp = await window.api.invoke("debloater:remove", [...selected]);
      dropRead("debloater:scan","uninstaller:scan","apps:list","software:scan");
      if (!isMountedRef.current) return;
      if (resp?.success === false || resp?.error) throw new Error(resp.error || "Falha na remoção");
      setMessage({ type: "success", text: `${resp?.removed ?? selected.size} aplicativo(s) processados para remoção.` });
      setSelected(new Set());
      setTimeout(() => {
        if (isMountedRef.current) scan();
      }, 500);
    } catch (e) {
      if (isMountedRef.current) setMessage({ type: "error", text: e?.message || "Falha na remoção" });
    } finally {
      if (isMountedRef.current) setRemoving(false);
    }
  };

  const toggle = (id) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllRecommended = () => {
    const recIds = apps.filter((a) => a.status === "Recomendado").map((a) => a.id);
    setSelected(new Set(recIds));
  };

  const clearSelection = () => {
    setSelected(new Set());
  };

  const categories = useMemo(() => {
    const counts = {};
    apps.forEach((a) => {
      const cat = a.status || "Não recomendado";
      counts[cat] = (counts[cat] || 0) + 1;
    });
    return counts;
  }, [apps]);

  const filtered = useMemo(() => {
    let list = apps;
    if (filter !== "all") list = list.filter((a) => (a.status || "Não recomendado") === filter);
    const q = search.toLowerCase().trim();
    if (q) list = list.filter((a) => `${a.name} ${a.publisher || ""}`.toLowerCase().includes(q));
    return list;
  }, [apps, filter, search]);

  const recommendedCount = categories["Recomendado"] || 0;

  if (scanning) return <TabLoading heading="Debloater" title="Preparando Debloater" message="Analisando os aplicativos instalados…"/>;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Debloater</h1>
          <p className="text-steel-400 text-sm">Somente aplicativos não essenciais. Selecione um ou vários itens para remoção segura.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {recommendedCount > 0 && (
            <button
              className="btn btn-ghost text-xs flex items-center gap-1.5 text-rose-400 border border-rose-500/20 hover:border-rose-500/40"
              onClick={selectAllRecommended}
            >
              <Icon name="check" size={14} />
              Selecionar Recomendados ({recommendedCount})
            </button>
          )}
          {selected.size > 0 && (
            <button
              className="btn btn-ghost text-xs text-steel-400 hover:text-white"
              onClick={clearSelection}
            >
              Limpar seleção
            </button>
          )}
          <button type="button" className="panel-scan-action" onClick={() => scan(true)} disabled={removing}>
            <Icon name="refresh" size={17}/> Escanear aplicativos
          </button>
          <button className="btn btn-primary text-xs flex items-center gap-2" onClick={() => setConfirming(true)} disabled={selected.size === 0 || removing}>
            {removing ? (
              <svg className="animate-spin h-3.5 w-3.5" viewBox="0 0 24 24" fill="none"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" /></svg>
            ) : (
              <Icon name="trash" size={14} />
            )}
            Remover selecionados ({selected.size})
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 flex items-start gap-3">
          <Icon name="x" size={16} className="text-rose-400 mt-0.5 shrink-0" />
          <div className="flex-1">
            <p className="text-sm font-medium text-rose-300">Falha no scan</p>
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

      {/* Filters */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="flex gap-2 flex-wrap">
          <button
            className={`text-xs px-3 py-1.5 rounded-lg border transition-colors ${filter === "all" ? "border-blue-500/50 bg-blue-500/10 text-blue-400" : "border-ink-800 text-steel-400 hover:border-ink-700"}`}
            onClick={() => setFilter("all")}
          >
            Recomendados e opcionais ({apps.length})
          </button>
          {Object.entries(categories).map(([cat, count]) => (
            <button
              key={cat}
              className={`text-xs px-3 py-1.5 rounded-lg border transition-colors ${filter === cat ? "border-blue-500/50 bg-blue-500/10 text-blue-400" : "border-ink-800 text-steel-400 hover:border-ink-700"}`}
              onClick={() => setFilter(cat)}
            >
              {STATUS_STYLE[cat]?.label || cat} ({count})
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3">
          <div className="relative w-48">
            <div className="absolute inset-y-0 left-3 flex items-center pointer-events-none">
              <Icon name="search" size={14} className="text-steel-500" />
            </div>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar…"
              className="bg-ink-900/60 border border-ink-800 rounded-lg pl-9 pr-3 py-1.5 text-xs text-white placeholder-steel-500 focus:outline-none focus:border-blue-500/50 transition-colors w-full"
            />
          </div>
        </div>
      </div>

      {/* List */}
      {filtered.length === 0 ? (
        <div className="card p-12 flex flex-col items-center justify-center gap-3">
          <Icon name="box" size={32} className="text-steel-600" />
          <p className="text-sm text-steel-400">{apps.length === 0 ? "Nenhum aplicativo encontrado" : "Nenhum resultado para o filtro atual"}</p>
        </div>
      ) : (
        <VirtualList
          items={filtered}
          estimateSize={72}
          itemGap={10}
          maxHeight="540px"
          getItemKey={(app, idx) => app._key || `${app.id}-${idx}`}
          renderItem={(app) => {
            const isSelected = selected.has(app.id);
            const style = STATUS_STYLE[app.status] || STATUS_STYLE["Não recomendado"];
            return (
              <div
                className={`card p-4 cursor-pointer transition-all duration-200 ${isSelected ? "border-blue-500/40 bg-blue-500/5" : "border-ink-800 hover:border-ink-700"}`}
                onClick={() => toggle(app.id)}
              >
                <div className="flex items-center gap-4">
                  <button
                    className={`w-5 h-5 rounded border flex items-center justify-center shrink-0 transition-colors ${isSelected ? "bg-blue-500 border-blue-500" : "border-ink-700"}`}
                    aria-pressed={isSelected}
                    onClick={(e) => { e.stopPropagation(); toggle(app.id); }}
                  >
                    {isSelected && <Icon name="check" size={12} className="text-white" />}
                  </button>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-medium text-white truncate">{app.name}</p>
                      <span className={`text-[10px] px-1.5 py-0.5 rounded border shrink-0 ${style.chip}`}>
                        {style.label}
                      </span>
                    </div>
                    <p className="text-xs text-steel-500 truncate mt-0.5">
                      {app.publisher || "Desconhecido"}
                      {app.version && <span className="ml-2">v{app.version}</span>}
                      {app.impact && <span className="ml-2 text-steel-600">Impacto: {app.impact}</span>}
                    </p>
                  </div>
                </div>
              </div>
            );
          }}
        />
      )}

      <ConfirmDialog
        open={confirming}
        variant="danger"
        title={`Remover ${selected.size} ${selected.size === 1 ? "aplicativo" : "aplicativos"}?`}
        message={apps.filter((app) => selected.has(app.id)).map((app) => app.name).join("\n")}
        confirmLabel="Remover"
        onConfirm={removeSelected}
        onCancel={() => setConfirming(false)}
      />

      {/* Summary */}
      <div className="card p-4 flex items-center justify-between">
        <div className="flex items-center gap-6">
          <div>
            <p className="text-[10px] text-steel-500 uppercase tracking-wider">Total encontrados</p>
            <p className="text-lg font-bold text-white">{apps.length}</p>
          </div>
          <div>
            <p className="text-[10px] text-steel-500 uppercase tracking-wider">Recomendados remover</p>
            <p className="text-lg font-bold text-rose-400">{recommendedCount}</p>
          </div>
          <div>
            <p className="text-[10px] text-steel-500 uppercase tracking-wider">Selecionados</p>
            <p className="text-lg font-bold text-blue-400">{selected.size}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
