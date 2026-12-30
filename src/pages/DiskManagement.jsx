import { panelRead, dropRead, peekPanelRead } from "../lib/panelReads.mjs";
import React, { useState, useEffect, useCallback, useRef } from "react";
import { HardDrive, RefreshCw, Zap, ShieldCheck, Activity, AlertTriangle, Sparkles } from "lucide-react";
import { usageLevel, DISK_LABEL } from "../lib/usageLevel.mjs";
import { withKinds } from "../lib/diskKinds.mjs";
import TabLoading from "../components/TabLoading.jsx";
import { useTabReady } from "../hooks/useTabReady.js";
import { useSystemStore } from "../store/systemStore";

function StatusBadge({ status }) {
  const styles = {
    applied: "bg-emerald-500/10 text-emerald-400 border-emerald-500/30",
    not_applied: "bg-steel-500/10 text-steel-400 border-steel-500/30",
    unknown: "bg-steel-500/10 text-steel-400 border-steel-500/30",
    running: "bg-amber-500/10 text-amber-400 border-amber-500/30 animate-pulse",
  };
  const labels = {
    applied: "Otimizado",
    not_applied: "Pendente",
    unknown: "Pendente",
    running: "Otimizando...",
  };
  return (
    <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full border shrink-0 whitespace-nowrap ${styles[status] || styles.not_applied}`}>
      {labels[status] || "Pendente"}
    </span>
  );
}

export default function DiskManagement() {
  const cachedDisks = peekPanelRead("disk:list");
  const initialDisks = Array.isArray(cachedDisks) ? cachedDisks : cachedDisks?.drives || cachedDisks?.data || [];
  const [drives, setDrives] = useState(initialDisks);
  const [kinds, setKinds] = useState(() => peekPanelRead("disk:kinds")?.drives || null);
  const [readingKinds, setReadingKinds] = useState(true);
  const [loadingDrives, setLoadingDrives] = useState(false);
  const [selectedDisk, setSelectedDisk] = useState(null);
  const [systemStatuses, setSystemStatuses] = useState({});
  const [checkingStatuses, setCheckingStatuses] = useState(true);
  const [hardwareRunning, setHardwareRunning] = useState("");
  const [message, setMessage] = useState(null);
  const [isAdmin, setIsAdmin] = useState(null);
  const [reservedStorage, setReservedStorage] = useState({ enabled: null, error: "", loading: false });
  const drivesTimerRef = useRef(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (drivesTimerRef.current) clearTimeout(drivesTimerRef.current);
    };
  }, []);

  const syncReserve = useCallback(res => {
    const enabled = res?.ok && typeof res.enabled === "boolean" ? res.enabled : null;
    const error = enabled === null ? res?.error || "Reserva do Windows indisponível." : "";
    useSystemStore.getState().updateSingleTweakStatus("disable_reserved_storage",
      enabled === null ? "unknown" : enabled ? "not-applied" : "applied", error);
    if (isMountedRef.current) setReservedStorage({ enabled, error, loading: false });
  }, []);

  const loadReservedStorage = useCallback(async (force=true) => {
    if (!window.api?.invoke) return;
    try { syncReserve(await panelRead("disk:reservedStorageStatus",undefined,force)); }
    catch (error) { syncReserve({ error: error.message }); }
  }, [syncReserve]);

  const toggleReservedStorage = async () => {
    if (!window.api?.invoke || reservedStorage.loading || hardwareRunning || checkingStatuses) return;
    if (reservedStorage.enabled === null) return loadReservedStorage();
    setReservedStorage((prev) => ({ ...prev, loading: true }));
    setMessage(null);
    try {
      const targetState = !Boolean(reservedStorage.enabled);
      const res = await window.api.invoke("disk:setReservedStorage", { enable: targetState });
      dropRead("disk:reservedStorageStatus", "optimization:hardwareStatus");
      if (!res?.ok || res.enabled !== targetState) throw new Error(res?.error || "O Windows não confirmou a mudança.");
      syncReserve(res);
      if (isMountedRef.current) setMessage({ type: "success", text: res.message });
      if (drivesTimerRef.current) clearTimeout(drivesTimerRef.current);
      drivesTimerRef.current = setTimeout(() => {
        if (isMountedRef.current) loadDrives(true);
      }, 1000);
    } catch (e) {
      if (isMountedRef.current) {
        setMessage({ type: "error", text: e?.message || "Erro ao alterar armazenamento reservado." });
        await loadReservedStorage();
      }
    }
  };

  const refreshStatuses = useCallback(async (force=true) => {
    if (!window.api?.invoke) return;
    if (isMountedRef.current) setCheckingStatuses(true);
    try {
      const [hardwareResult] = await Promise.all([panelRead("optimization:hardwareStatus",undefined,force),loadReservedStorage(force)]);
      if (!isMountedRef.current) return;
      const statuses = {};
      if (hardwareResult?.sataStatus) {
        const norm = hardwareResult.sataStatus === "not-applied" ? "not_applied" : hardwareResult.sataStatus;
        statuses.sata = { id: "sata", status: norm, message: hardwareResult.sataMessage };
      } else {
        statuses.sata = { id: "sata", status: hardwareResult?.sataApplied ? "applied" : "not_applied" };
      }
      setSystemStatuses(statuses);
    } catch (e) {
      console.error("Erro ao atualizar status do disco:", e);
    } finally {
      if (isMountedRef.current) setCheckingStatuses(false);
    }
  }, [loadReservedStorage]);

  const loadKinds = useCallback(async (force = false) => {
    if (!window.api?.invoke) return;
    if (isMountedRef.current) setReadingKinds(true);
    const res = await panelRead("disk:kinds", undefined, force).catch(() => null);
    if (!isMountedRef.current) return;
    setKinds(res?.ok ? res.drives : null);
    setReadingKinds(false);
  }, []);

  const loadDrives = useCallback(async (force = false) => {
    if (!window.api?.invoke) return;
    // O tipo chega por conta própria: a lista nunca espera por ele.
    loadKinds(force);
    if (isMountedRef.current) setLoadingDrives(true);
    try {
      const resp = await panelRead("disk:list", force ? { force: true } : undefined,force);
      if (!isMountedRef.current) return;
      const list = Array.isArray(resp) ? resp : resp?.drives || resp?.data || [];
      setDrives(list);
      if (list.length > 0) {
        const preferred = list.find((d) => d.defaultRoute) || list[0];
        setSelectedDisk(preferred.DeviceID);
      }
    } catch (_) {
      if (isMountedRef.current) setDrives([]);
    } finally {
      if (isMountedRef.current) setLoadingDrives(false);
    }
  }, [loadKinds]);

  const { ready: tabReady } = useTabReady("disks", async () => {
    await Promise.allSettled([
      loadDrives(false),
      refreshStatuses(false),
      window.api?.invoke
        ? panelRead("system:isAdmin").then((r) => {
            if (isMountedRef.current) setIsAdmin(Boolean(r?.isAdmin));
          }).catch(() => {
            if (isMountedRef.current) setIsAdmin(false);
          })
        : Promise.resolve(),
    ]);
  }, { skipIfWarm: false });

  const runOptimization = async (id) => {
    if (!window.api) return;
    setHardwareRunning(id);
    setMessage(null);
    try {
      let action;
      let payload = null;
      const targetDrive = selectedDisk ? selectedDisk.slice(0, 2).toUpperCase() : "C:";

      if (id === "sata") {
        action = "run-sata-optimization";
      } else if (id === "chkdsk") {
        action = "system:repair";
        payload = { tool: "chkdsk", drive: targetDrive };
      } else if (id === "defrag") {
        action = "system:repair";
        payload = { tool: "defrag", drive: targetDrive };
      } else {
        throw new Error("Ação de disco desconhecida.");
      }

      const result = await window.api.invoke(action, payload);
      dropRead("optimization:hardwareStatus", "disk:list", "disk:reservedStorageStatus");
      await refreshStatuses();
      if (!result?.ok) throw new Error(result?.error || "A operação falhou.");
      setMessage({ type: "success", text: result.message || `${result.tool || "Otimização"} executada com sucesso!` });
    } catch (e) {
      setMessage({ type: "error", text: e?.message || "Erro ao aplicar otimização." });
    } finally {
      setHardwareRunning("");
    }
  };

  const units = withKinds(drives, kinds);

  if (!tabReady) {
    return (
      <TabLoading
        fullHeight
        title="Verificando Discos e SSD"
        message="Consultando TRIM, unidades e Reserved Storage…"
      />
    );
  }

  return (
    <div className="space-y-6 pb-10">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Gerenciador de Discos</h1>
          <p className="text-steel-400 text-sm">Otimização de hardware, sistema de arquivos e saúde do armazenamento</p>
        </div>
        <button 
          className="btn btn-ghost text-xs flex items-center gap-2" 
          onClick={() => { loadDrives(true); refreshStatuses(); }}
          disabled={loadingDrives}
        >
          <RefreshCw size={14} className={loadingDrives ? "animate-spin" : ""} />
          Atualizar Discos
        </button>
      </header>

      {isAdmin === false && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 flex items-start gap-3">
          <AlertTriangle size={16} className="text-amber-400 mt-0.5 shrink-0" />
          <p className="text-xs text-amber-300">A maioria das otimizações de disco requer privilégios de Administrador.</p>
        </div>
      )}

      <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Coluna de Unidades */}
        <div className="lg:col-span-1 space-y-3">
          <h2 className="text-xs font-semibold text-steel-500 uppercase tracking-wider px-1">Unidades Detectadas</h2>
          {loadingDrives ? (
            <div className="space-y-3">
              {[1, 2, 3].map(i => <div key={i} className="h-24 rounded-xl bg-ink-900/50 animate-pulse" />)}
            </div>
          ) : units.length === 0 ? (
            <p className="text-xs text-steel-500 italic px-1">Nenhuma unidade encontrada</p>
          ) : (
            units.map((d, idx) => {
              const total = Number(d.SizeGB) || 0;
              const free = Number(d.FreeGB) || 0;
              const usedPct = total > 0 ? Math.round(((total - free) / total) * 100) : 0;
              const level = usageLevel(usedPct);
              return (
                <div
                  key={d.DeviceID || idx}
                  onClick={() => setSelectedDisk(d.DeviceID)}
                  className={`p-4 rounded-xl border cursor-pointer transition-all animate-fade-in ${
                    selectedDisk === d.DeviceID ? "border-blue-500/50 bg-blue-500/10" : "border-ink-800 bg-ink-900/40 hover:border-ink-700"
                  }`}
                >
                  <div className="flex justify-between items-center mb-2">
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="text-sm font-bold text-white">{d.DeviceID}</span>
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md border border-ink-700 bg-ink-800 text-white whitespace-nowrap">
                        {d.kind?.label || (readingKinds ? "Lendo tipo…" : "Não identificado")}
                      </span>
                    </span>
                    <span className="text-[10px] text-steel-500 truncate ml-2">{d.VolumeName || "Local"}</span>
                  </div>
                  {d.kind && (d.kind.model || d.kind.disk != null || d.kind.note) && (
                    <div className="text-[11px] text-steel-500 mb-2">
                      <p className="truncate" title={d.kind.model}>{[d.kind.disk != null && `Disco ${d.kind.disk}`, d.kind.model].filter(Boolean).join(" · ")}</p>
                      {d.kind.note && <p>{d.kind.note}</p>}
                    </div>
                  )}
                  <div className="h-2 rounded-full bg-ink-800 overflow-hidden">
                    <div
                      className="usage-bar h-full rounded-full transition-all duration-500"
                      data-level={level}
                      style={{ width: `${usedPct}%` }}
                    />
                  </div>
                  <div className="flex justify-between gap-2 text-[11px] mt-2">
                    <span className="text-steel-500">{free.toFixed(1)} GB livres de {total.toFixed(1)} GB</span>
                    {total > 0 && <span className="usage-text font-semibold whitespace-nowrap" data-level={level}>{DISK_LABEL[level]}{usedPct}% usado</span>}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Coluna de Ações e Otimizações */}
        <div className="lg:col-span-2 space-y-6">
          <div className="card p-6 space-y-6">
            <div className="flex items-center justify-between border-b border-ink-800 pb-4">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-blue-500/10 text-blue-400">
                  <Zap size={20} />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-white">Otimizações de Hardware</h2>
                  <p className="text-xs text-steel-400">Ajustes de baixo nível para discos e integridade de armazenamento</p>
                </div>
              </div>
              {selectedDisk && (
                <div className="hidden sm:flex items-center gap-1.5 text-xs text-steel-400 bg-ink-900/60 px-2.5 py-1 rounded-md border border-ink-800">
                  <span>Alvo:</span>
                  <span className="font-bold text-blue-400">{selectedDisk}</span>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              {/* Card 1: SATA / NTFS / TRIM */}
              <div className="flex flex-col p-4 rounded-xl border border-ink-800 bg-ink-950/50 hover:border-ink-700/80 transition-colors overflow-hidden">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="w-8 h-8 rounded-lg bg-[var(--surface-secondary)] border border-[var(--border-color)] flex items-center justify-center text-[var(--text-primary)] shrink-0">
                    <ShieldCheck size={18} />
                  </div>
                  <StatusBadge status={hardwareRunning === "sata" ? "running" : (systemStatuses.sata?.status || "unknown")} />
                </div>
                <div className="space-y-1.5 mb-4 flex-1">
                  <h3 className="text-sm font-semibold text-white tracking-tight break-words">
                    SATA / NTFS / TRIM
                  </h3>
                  <p className="text-xs text-steel-400 leading-relaxed break-words">
                    Otimiza a comunicação do disco, ativa o comando TRIM para SSDs e ajusta a alocação de clusters NTFS.
                  </p>
                </div>
                <button 
                  className="btn btn-primary w-full text-xs py-2 mt-auto flex items-center justify-center gap-1.5"
                  disabled={isAdmin === false || Boolean(hardwareRunning)}
                  onClick={() => runOptimization("sata")}
                >
                  {hardwareRunning === "sata" && <RefreshCw size={13} className="animate-spin" />}
                  <span>{hardwareRunning === "sata" ? "Otimizando..." : "Aplicar Otimização"}</span>
                </button>
              </div>

              {/* Card 2: Desfragmentação & Otimização */}
              <div className="flex flex-col p-4 rounded-xl border border-ink-800 bg-ink-950/50 hover:border-ink-700/80 transition-colors overflow-hidden">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="w-8 h-8 rounded-lg bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400 shrink-0">
                    <Activity size={18} />
                  </div>
                  <StatusBadge status={hardwareRunning === "defrag" ? "running" : "not_applied"} />
                </div>
                <div className="space-y-1.5 mb-4 flex-1">
                  <h3 className="text-sm font-semibold text-white tracking-tight break-words">
                    Desfragmentação & TRIM
                  </h3>
                  <p className="text-xs text-steel-400 leading-relaxed break-words">
                    Organiza os blocos no HDD e consolida dados via TRIM em SSDs para reduzir latência e tempo de acesso.
                  </p>
                </div>
                <button 
                  className="btn btn-primary w-full text-xs py-2 mt-auto flex items-center justify-center gap-1.5"
                  disabled={isAdmin === false || Boolean(hardwareRunning)}
                  onClick={() => runOptimization("defrag")}
                >
                  {hardwareRunning === "defrag" && <RefreshCw size={13} className="animate-spin" />}
                  <span>{hardwareRunning === "defrag" ? "Otimizando..." : `Otimizar ${selectedDisk || "Disco"}`}</span>
                </button>
              </div>

              {/* Card 3: CHKDSK — Verificação */}
              <div className="flex flex-col p-4 rounded-xl border border-ink-800 bg-ink-950/50 hover:border-ink-700/80 transition-colors overflow-hidden">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="w-8 h-8 rounded-lg bg-violet-500/10 border border-violet-500/20 flex items-center justify-center text-violet-400 shrink-0">
                    <HardDrive size={18} />
                  </div>
                  <StatusBadge status={hardwareRunning === "chkdsk" ? "running" : "not_applied"} />
                </div>
                <div className="space-y-1.5 mb-4 flex-1">
                  <h3 className="text-sm font-semibold text-white tracking-tight break-words">
                    CHKDSK — Verificação
                  </h3>
                  <p className="text-xs text-steel-400 leading-relaxed break-words">
                    Verifica integridade do sistema de arquivos e setores do disco. Corrige falhas que causam travamentos e BSODs.
                  </p>
                </div>
                <button 
                  className="btn btn-primary w-full text-xs py-2 mt-auto flex items-center justify-center gap-1.5"
                  disabled={isAdmin === false || Boolean(hardwareRunning)}
                  onClick={() => runOptimization("chkdsk")}
                >
                  {hardwareRunning === "chkdsk" && <RefreshCw size={13} className="animate-spin" />}
                  <span>{hardwareRunning === "chkdsk" ? "Agendando..." : `Executar CHKDSK (${selectedDisk || "C:"})`}</span>
                </button>
              </div>

              {/* Armazenamento reservado do Windows */}
              <div className="flex flex-col p-4 rounded-xl border border-ink-800 bg-ink-950/50 hover:border-ink-700/80 transition-colors overflow-hidden">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="w-8 h-8 rounded-lg bg-[var(--surface-secondary)] border border-[var(--border-color)] flex items-center justify-center text-[var(--text-primary)] shrink-0">
                    <Sparkles size={18} />
                  </div>
                  <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full border shrink-0 whitespace-nowrap ${
                    reservedStorage.enabled === null
                      ? "bg-steel-500/10 text-steel-400 border-steel-500/30"
                      : reservedStorage.enabled
                      ? "bg-amber-500/10 text-amber-400 border-amber-500/30"
                      : "bg-emerald-500/10 text-emerald-400 border-emerald-500/30"
                  }`}>
                    {reservedStorage.enabled === null ? "Sem leitura" : reservedStorage.enabled ? "Ativada" : "Desativada"}
                  </span>
                </div>
                <div className="space-y-1.5 mb-4 flex-1">
                  <h3 className="text-sm font-semibold text-white tracking-tight break-words">
                    Armazenamento Reservado
                  </h3>
                  <p className="text-xs text-steel-400 leading-relaxed break-words">
                    {reservedStorage.error || "O espaço reservado para atualizações varia. A desativação não garante liberação imediata."}
                  </p>
                </div>
                <button 
                  className={`btn w-full text-xs py-2 mt-auto flex items-center justify-center gap-1.5 ${reservedStorage.enabled !== false ? "btn-primary" : "btn-ghost border border-ink-700"}`}
                  disabled={isAdmin === false || reservedStorage.loading || checkingStatuses || Boolean(hardwareRunning)}
                  onClick={toggleReservedStorage}
                >
                  {reservedStorage.loading && <RefreshCw size={13} className="animate-spin" />}
                  <span>{reservedStorage.loading ? "Processando…" : reservedStorage.enabled === null ? "Consultar reserva" : reservedStorage.enabled ? "Desativar reserva" : "Restaurar reserva"}</span>
                </button>
              </div>
            </div>
          </div>

          {message && (
            <div className={`p-4 rounded-xl border flex items-center justify-between animate-fade-in ${message.type === "success" ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300" : "border-rose-500/30 bg-rose-500/10 text-rose-300"}`}>
              <span className="text-sm">{message.text}</span>
              <button onClick={() => setMessage(null)} className="text-xs hover:underline">Fechar</button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
