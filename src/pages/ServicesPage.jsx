import { panelRead, dropRead, peekPanelRead } from "../lib/panelReads.mjs";
import React, { useEffect, useState, useMemo, useRef, useCallback } from "react";
import { useLocation } from "react-router-dom";
import { usePageActive } from "../lib/pageActive.js";
import {
  Activity,
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Power,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sparkles,
  X
} from "lucide-react";
import TabLoading from "../components/TabLoading.jsx";
import VirtualList from "../components/VirtualList.jsx";

const RECO_LABELS = {
  disabled: "Desativado",
  manual: "Manual",
  automatic: "Automático",
  not_installed: "Não Instalado",
  unknown: "Desconhecido"
};

const STATES = [
  { key: "automatic", label: "Automático" },
  { key: "manual", label: "Manual" },
  { key: "disabled", label: "Desativado" }
];

function CycleButton({ id, state, disabled, isInstalled, onSetState }) {
  if (isInstalled === false || state === "not_installed") {
    return (
      <span className="text-[11px] text-slate-500 italic bg-ink-950/80 px-2.5 py-1 rounded-md border border-ink-800">
        Não presente no Windows
      </span>
    );
  }

  return (
    <div className="flex items-center gap-1 bg-[#0b0a12] border border-white/10 rounded-xl overflow-hidden p-1 shadow-inner">
      {STATES.map(({ key, label }) => {
        const isActive = key === state;
        return (
          <button
            key={key}
            type="button"
            disabled={disabled}
            onClick={() => onSetState(id, key)}
            className={
              "px-3 py-1.5 text-xs rounded-lg font-medium transition-all duration-150 disabled:opacity-50 disabled:cursor-not-allowed " +
              (isActive
                ? "bg-violet-600 text-white font-semibold"
                : "text-slate-400 hover:bg-white/[0.06] hover:text-white")
            }
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

export default function ServicesPage({ canBatch = true } = {}) {
  const pageActive = usePageActive();
  const cachedServices = peekPanelRead("services:list");
  const [services, setServices] = useState(() => (Array.isArray(cachedServices?.services) ? cachedServices.services : []));
  const [loading, setLoading] = useState(() => !Array.isArray(cachedServices?.services) || cachedServices.services.length === 0);
  const [isScanning, setIsScanning] = useState(false);
  const [busy, setBusy] = useState(null); // null | "bulk" | id_do_servico
  const [bulkProgress, setBulkProgress] = useState(null); // { current, total, serviceName }
  const [log, setLog] = useState("");
  const [error, setError] = useState(null);
  const location = useLocation();
  const [search, setSearch] = useState(() => {
    try { return new URLSearchParams(location.search).get("q") || ""; } catch { return ""; }
  });
  useEffect(() => {
    try {
      const q = new URLSearchParams(location.search).get("q");
      if (q !== null) setSearch(q);
    } catch (_) {}
  }, [location.search]);
  const [activeFilter, setActiveFilter] = useState("TODOS");
  const [lastScanTime, setLastScanTime] = useState(null);
  const [isAdmin, setIsAdmin] = useState(null);

  const scanPending = useRef(false);
  const logRef = useRef(null);

  // Auto-scroll do log
  useEffect(() => {
    if (logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight;
    }
  }, [log]);

  // Função principal de escaneamento em tempo real
  const scanServices = useCallback(async (isSilent = false, force = false) => {
    if (!window.api) { setLoading(false); setError("Leitura de serviços indisponível."); return; }
    if (scanPending.current) return;
    scanPending.current = true;
    setError(null);
    if (!isSilent) setIsScanning(true);

    try {
      const [adminRes, res] = await Promise.all([
        panelRead("system:isAdmin").catch(()=>null),
        panelRead("services:list", undefined, force)
      ]);
      setIsAdmin(adminRes?.isAdmin === true);
      if (res?.ok === false) {
        throw new Error(res.error || "Não foi possível escanear os serviços.");
      }

      const list = res?.services || [];
      const normalizedList = list.map((s) => ({
        ...s,
        _state: s.startupType || s.current || "unknown",
        isInstalled: s.isInstalled !== false && s.startupType !== "not_installed",
        isRunning: Boolean(s.isRunning || s.status === "Running")
      }));

      setServices(normalizedList);
      const timeStr = new Date().toLocaleTimeString();
      setLastScanTime(timeStr);

      if (!isSilent) {
        setLog((l) => `${l}${l ? "\n" : ""}[${timeStr}] [SCAN] Varredura em tempo real concluída (${normalizedList.length} serviços verificados).`);
      }
    } catch (err) {
      const msg = err && err.message ? err.message : String(err);
      setError("Falha ao escanear serviços: " + msg);
      setLog((l) => `${l}${l ? "\n" : ""}[SCAN ERRO] ${msg}`);
    } finally {
      scanPending.current = false;
      setIsScanning(false);
      setLoading(false);
    }
  }, []);

  // Lê ao abrir e ao voltar para a aba, sem interromper uma alteração em andamento.
  const openedRef = useRef(false);
  useEffect(() => {
    if (!pageActive || busy) return;
    scanServices(openedRef.current);
    openedRef.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageActive, scanServices]);

  // Alteração de estado de um serviço individual
  async function setState(id, next) {
    if (!window.api) return;
    setBusy(id);
    const timeStr = new Date().toLocaleTimeString();
    setLog((l) => `${l}${l ? "\n" : ""}[${timeStr}] [${id}] Solicitando alteração para ${RECO_LABELS[next] || next}...`);

    try {
      dropRead("services:list");
      const r = await window.api.invoke("services:set", { id, state: next });
      const statusText = r.ok ? "OK" : "FALHA";
      const detail = r.message ? ` - ${r.message}` : (r.error ? ` - erro: ${r.error}` : "");

      setLog((l) => `${l} [${statusText}${detail}]`);

      if (r.ok) {
        setServices((prev) =>
          prev.map((s) => (s.id.toLowerCase() === id.toLowerCase() ? { ...s, _state: next, startupType: next } : s))
        );
      } else {
        const errorMsg = r.code === 2
          ? "Requer privilégios de Administrador. Execute o painel como Administrador para alterar serviços."
          : (r.error || r.message || `Código de saída ${r.code}`);
        setError(`Não foi possível alterar ${id}: ${errorMsg}`);
      }
    } catch (err) {
      const msg = err && err.message ? err.message : String(err);
      setLog((l) => `${l} | erro inesperado: ${msg}`);
      setError(`Falha ao alterar serviço ${id}: ${msg}`);
    } finally {
      await scanServices(true, true);
      setBusy(null);
    }
  }

  // Aplicação em lote das recomendações
  async function applyAllRecommended() {
    if (!canBatch || !window.api || services.length === 0) return;
    setBusy("bulk");
    const startTime = new Date().toLocaleTimeString();
    setLog((l) => `${l}${l ? "\n" : ""}\n=== [${startTime}] Aplicando recomendações de serviços ===`);

    const pendingServices = services.filter((s) => {
      if (!s.isInstalled || s.startupType === "unknown" || s.startupType === "not_installed") return false;
      const current = s._state || s.startupType;
      return s.recommendation && current !== s.recommendation;
    });

    if (pendingServices.length === 0) {
      setLog((l) => `${l}\nTodos os serviços instalados já estão configurados com as recomendações ideais!`);
      setBusy(null);
      return;
    }

    let appliedCount = 0;
    let failedCount = 0;

    for (let i = 0; i < pendingServices.length; i++) {
      const s = pendingServices[i];
      setBulkProgress({ current: i + 1, total: pendingServices.length, serviceName: s.name || s.id });
      setLog((l) => `${l}\n[${i + 1}/${pendingServices.length}] ${s.id}: ${s._state || s.startupType} -> ${s.recommendation}...`);

      try {
        dropRead("services:list");
        const r = await window.api.invoke("services:set", { id: s.id, state: s.recommendation, batch: true });
        if (r.ok) {
          appliedCount++;
          setLog((l) => `${l} [OK] ${r.message || ""}`);
          setServices((prev) =>
            prev.map((item) =>
              item.id.toLowerCase() === s.id.toLowerCase()
                ? { ...item, _state: s.recommendation, startupType: s.recommendation }
                : item
            )
          );
        } else {
          failedCount++;
          const errDetail = r.code === 2 ? "Requer Administrador" : (r.error || r.message || `code ${r.code}`);
          setLog((l) => `${l} [FALHA: ${errDetail}]`);
        }
      } catch (err) {
        failedCount++;
        const msg = err && err.message ? err.message : String(err);
        setLog((l) => `${l} [ERRO: ${msg}]`);
      }
    }

    const endTime = new Date().toLocaleTimeString();
    setLog((l) => `${l}\n=== [${endTime}] Concluído. (${appliedCount} aplicados, ${failedCount} falhas) ===\n`);
    setBulkProgress(null);
    setBusy(null);

    // Re-escaneia em tempo real para sincronizar o estado real do Windows
    await scanServices(true,true);
  }

  // Estatísticas calculadas em tempo real
  const stats = useMemo(() => {
    const total = services.length;
    const disabled = services.filter((s) => s._state === "disabled").length;
    const manual = services.filter((s) => s._state === "manual").length;
    const automatic = services.filter((s) => s._state === "automatic").length;
    const notInstalled = services.filter((s) => !s.isInstalled || s._state === "not_installed").length;
    const running = services.filter((s) => s.isRunning).length;
    
    // Otimizados = serviços que já estão no estado recomendado OU não instalados (já dispensados)
    const optimized = services.filter((s) => {
      if (!s.isInstalled || s._state === "not_installed") return true;
      return s._state === s.recommendation;
    }).length;

    const pending = services.filter(s => s.isInstalled && s._state !== "unknown" && s._state !== s.recommendation).length;

    return { total, disabled, manual, automatic, notInstalled, running, optimized, pending };
  }, [services]);

  // Filtragem da lista
  const filteredServices = useMemo(() => {
    let list = services;

    // Filtro por categoria/estado
    if (activeFilter === "PENDENTES") {
      list = list.filter((s) => s.isInstalled && s._state !== "unknown" && s._state !== s.recommendation);
    } else if (activeFilter === "DESATIVADOS") {
      list = list.filter((s) => s._state === "disabled");
    } else if (activeFilter === "MANUAIS") {
      list = list.filter((s) => s._state === "manual");
    } else if (activeFilter === "AUTOMATICOS") {
      list = list.filter((s) => s._state === "automatic");
    } else if (activeFilter === "EXECUCAO") {
      list = list.filter((s) => s.isRunning);
    } else if (activeFilter === "NAO_INSTALADOS") {
      list = list.filter((s) => !s.isInstalled || s._state === "not_installed");
    }

    // Busca textual
    if (search.trim()) {
      const q = search.toLowerCase().trim();
      list = list.filter(
        (s) =>
          (s.name && s.name.toLowerCase().includes(q)) ||
          (s.id && s.id.toLowerCase().includes(q)) ||
          (s.description && s.description.toLowerCase().includes(q))
      );
    }

    return list;
  }, [services, search, activeFilter]);

  if (loading || isScanning) return <TabLoading title="Escaneando serviços do Windows" message="Consultando o estado e a inicialização de cada serviço…"/>;
  return (
    <div className="mx-auto max-w-[1500px] space-y-6 px-4 pb-20 pt-5 md:px-7 animate-fade-in">
      {/* Cabeçalho */}
      <header className="relative isolate overflow-hidden rounded-[26px] border border-violet-400/20 bg-[#100d1d] px-5 py-5 md:px-7">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="mb-2 inline-flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-violet-300">
              <Sliders size={13} /> Gerenciador de Inicialização
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-white md:text-3xl">Serviços do Windows</h1>
            <p className="mt-1.5 text-sm text-slate-400">
              Varredura e controle em tempo real dos serviços para diminuir o consumo de memória RAM e processos em segundo plano.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Status do Administrador */}
            {isAdmin === true ? (
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300">
                <ShieldCheck size={14} className="text-emerald-400" />
                Modo Administrador
              </span>
            ) : isAdmin === false ? (
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-300">
                <ShieldAlert size={14} className="text-amber-400" />
                Sem Permissão Elevada
              </span>
            ) : null}

            {/* Botão de Varredura em Tempo Real */}
            <button
              type="button"
              disabled={isScanning || busy !== null}
              onClick={() => scanServices(false,true)}
              className="panel-scan-action"
            >
              <RefreshCw size={17} />
              Escanear serviços
            </button>
          </div>
        </div>

        {/* Informações da última verificação */}
        {lastScanTime && (
          <div className="mt-3 flex items-center gap-2 text-[11px] text-slate-400">
            <Clock size={12} className="text-violet-400" />
            <span>Última sincronização com o Windows: <strong>{lastScanTime}</strong></span>
            <span className="text-slate-600">•</span>
            <span className="inline-flex items-center gap-1 text-emerald-400">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              Tempo real ativo
            </span>
          </div>
        )}
      </header>

      {/* Alerta de Administrador */}
      {isAdmin === false && (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4">
          <div className="flex items-start gap-3">
            <ShieldAlert size={20} className="text-amber-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <h4 className="text-sm font-semibold text-amber-200">Permissões de Administrador Necessárias</h4>
              <p className="text-xs text-amber-300/80 mt-1 leading-relaxed">
                O aplicativo está em execução sem privilégios elevados. Para desativar ou configurar serviços protegidos do Windows sem erro de &quot;Acesso Negado&quot;, feche o painel e inicie-o clicando com o botão direito no ícone e escolhendo <strong>&quot;Executar como administrador&quot;</strong>.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Alerta de Erro Geral */}
      {error && (
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <AlertCircle size={18} className="text-rose-400 shrink-0" />
              <span className="text-sm font-medium text-rose-200">{error}</span>
            </div>
            <button
              type="button"
              className="rounded-lg px-2 py-1 text-xs text-rose-300 hover:bg-rose-500/20 hover:text-white transition"
              onClick={() => setError(null)}
            >
              Fechar
            </button>
          </div>
        </div>
      )}

      {/* Cards de Métricas em Tempo Real */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded-2xl border border-white/[0.08] bg-[#100d1d] p-3.5">
          <div className="text-[11px] font-medium text-slate-400">Total Catalogado</div>
          <div className="mt-1 text-xl font-bold text-white">{stats.total}</div>
          <div className="mt-0.5 text-[10px] text-slate-500">Serviços analisados</div>
        </div>

        <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/5 p-3.5">
          <div className="text-[11px] font-medium text-emerald-300">Otimizados</div>
          <div className="mt-1 text-xl font-bold text-emerald-400">{stats.optimized}</div>
          <div className="mt-0.5 text-[10px] text-emerald-400/70">No padrão recomendado</div>
        </div>

        <div className="rounded-2xl border border-amber-500/20 bg-amber-500/5 p-3.5">
          <div className="text-[11px] font-medium text-amber-300">Pendentes</div>
          <div className="mt-1 text-xl font-bold text-amber-400">{stats.pending}</div>
          <div className="mt-0.5 text-[10px] text-amber-400/70">Podem ser otimizados</div>
        </div>

        <div className="rounded-2xl border border-white/[0.08] bg-[#100d1d] p-3.5">
          <div className="text-[11px] font-medium text-slate-400">Desativados</div>
          <div className="mt-1 text-xl font-bold text-slate-200">{stats.disabled}</div>
          <div className="mt-0.5 text-[10px] text-slate-500">Startup = Disabled</div>
        </div>

        <div className="rounded-2xl border border-sky-500/20 bg-sky-500/5 p-3.5">
          <div className="text-[11px] font-medium text-sky-300">Em Execução</div>
          <div className="mt-1 text-xl font-bold text-sky-400">{stats.running}</div>
          <div className="mt-0.5 text-[10px] text-sky-400/70">Ativos na memória</div>
        </div>

        <div className="rounded-2xl border border-white/[0.08] bg-[#100d1d] p-3.5">
          <div className="text-[11px] font-medium text-slate-400">Não Instalados</div>
          <div className="mt-1 text-xl font-bold text-slate-400">{stats.notInstalled}</div>
          <div className="mt-0.5 text-[10px] text-slate-500">Opcionais do Windows</div>
        </div>
      </div>

      {/* Card Ação Rápida / Otimização em Lote */}
      <div className="relative isolate overflow-hidden rounded-[24px] border border-violet-400/20 bg-[#100d1d] p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="flex items-start gap-4">
            <div className="h-12 w-12 rounded-2xl bg-violet-600/20 border border-violet-400/30 flex items-center justify-center text-violet-300 shrink-0">
              <Sparkles size={24} />
            </div>
            <div>
              <h3 className="text-base font-bold text-white md:text-lg">Aplicar Predefinições Recomendadas</h3>
              <p className="mt-1 text-sm text-slate-300 max-w-2xl leading-relaxed">
                Ajusta com segurança todos os serviços dispensáveis para <span className="text-violet-300 font-semibold">Manual</span> ou <span className="text-violet-300 font-semibold">Desativado</span>, liberando uso contínuo de CPU e memória RAM para jogos e programas pesados.
              </p>
              {stats.pending > 0 ? (
                <div className="mt-2 text-xs font-semibold text-amber-300">
                  {stats.pending} serviço(s) aguardando otimização.
                </div>
              ) : (
                <div className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
                  <CheckCircle2 size={13} /> Todos os serviços já estão em conformidade com as recomendações!
                </div>
              )}
            </div>
          </div>

          <div className="shrink-0 w-full sm:w-auto">
            <button
              type="button"
              disabled={!canBatch || isAdmin !== true || busy !== null || loading || isScanning || stats.pending === 0}
              onClick={applyAllRecommended}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2.5 rounded-xl bg-violet-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-violet-500 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {busy === "bulk" ? (
                <>
                  <RefreshCw size={16} className="animate-spin text-white" />
                  <span>
                    {bulkProgress
                      ? `Aplicando (${bulkProgress.current}/${bulkProgress.total}): ${bulkProgress.serviceName}`
                      : "Aplicando Otimizações..."}
                  </span>
                </>
              ) : (
                <>
                  <Check size={16} />
                  <span>{canBatch ? `Aplicar Todos Recomendados (${stats.pending})` : "Aplicar em lote · VIP"}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Filtros e Barra de Pesquisa */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
          {/* Barra de Pesquisa */}
          <div className="relative flex-1">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" />
            <input
              type="text"
              placeholder="Buscar serviço por nome, ID (ex: SysMain, WSearch) ou descrição..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-[#0c0a14] pl-10 pr-10 py-2.5 text-sm text-white placeholder-slate-500 transition focus:border-violet-500 focus:outline-none focus:ring-1 focus:ring-violet-500"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
              >
                <X size={15} />
              </button>
            )}
          </div>
        </div>

        {/* Abas de Filtro Rápido */}
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: "TODOS", label: "Todos", count: stats.total },
            { id: "PENDENTES", label: "Pendentes", count: stats.pending },
            { id: "DESATIVADOS", label: "Desativados", count: stats.disabled },
            { id: "MANUAIS", label: "Manuais", count: stats.manual },
            { id: "AUTOMATICOS", label: "Automáticos", count: stats.automatic },
            { id: "EXECUCAO", label: "Em Execução", count: stats.running },
            { id: "NAO_INSTALADOS", label: "Não Instalados", count: stats.notInstalled }
          ].map(({ id, label, count }) => {
            const active = activeFilter === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveFilter(id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? "border border-violet-400/30 bg-violet-600/20 text-violet-200"
                    : "border border-white/[0.06] bg-[#0f0d1a] text-slate-400 hover:border-white/15 hover:text-white"
                }`}
              >
                <span>{label}</span>
                <span className={`rounded-md px-1.5 py-0.2 text-[10px] font-semibold ${
                  active ? "bg-violet-600/40 text-violet-100" : "bg-white/[0.06] text-slate-400"
                }`}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Lista de Serviços */}
      <div className="rounded-2xl border border-white/[0.08] bg-[#0c0a15] p-4">
        {filteredServices.length === 0 ? (
          <div className="py-12 text-center text-slate-400 text-sm">
            Nenhum serviço encontrado com os filtros atuais.
          </div>
        ) : (
          <VirtualList
            items={filteredServices}
            estimateSize={96}
            itemGap={0}
            maxHeight="560px"
            className="divide-y divide-white/[0.06]"
            getItemKey={(s) => s.id}
            renderItem={(s) => {
              const cur = s._state || "unknown";
              const isItemBusy = busy === s.id;
              const isOptimized = !s.isInstalled || cur === s.recommendation;

              return (
                <div
                  className="group py-4 px-3 flex flex-col md:flex-row md:items-center justify-between gap-4 rounded-xl border-b border-white/[0.06] transition hover:bg-white/[0.02]"
                >
                  <div className="min-w-0 flex-1 pr-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-white group-hover:text-violet-200 transition">
                        {s.name || s.id}
                      </span>
                      <span className="rounded-md border border-white/10 bg-black/40 px-2 py-0.5 font-mono text-[11px] text-slate-400">
                        {s.id}
                      </span>

                      {cur === "disabled" ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
                          <Check size={10} /> Desativado
                        </span>
                      ) : cur === "manual" ? (
                        <span className="inline-flex items-center rounded-md border border-sky-500/20 bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold text-sky-400">
                          Manual
                        </span>
                      ) : cur === "automatic" ? (
                        <span className="inline-flex items-center rounded-md border border-amber-500/20 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-400">
                          Automático
                        </span>
                      ) : cur === "not_installed" ? (
                        <span className="inline-flex items-center rounded-md border border-slate-700 bg-slate-800/60 px-2 py-0.5 text-[10px] font-semibold text-slate-400">
                          Não Instalado
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] font-semibold text-slate-400">
                          {cur}
                        </span>
                      )}

                      {s.isInstalled && (
                        <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-400">
                          {s.isRunning ? (
                            <>
                              <span className="h-2 w-2 rounded-full bg-emerald-400" />
                              <span className="text-emerald-400 text-[10px] font-medium">Em execução</span>
                            </>
                          ) : (
                            <>
                              <span className="h-1.5 w-1.5 rounded-full bg-slate-600" />
                              <span className="text-slate-500 text-[10px]">Parado</span>
                            </>
                          )}
                        </span>
                      )}

                      {isOptimized ? (
                        <span className="text-[10px] font-semibold text-emerald-400/90 ml-1">
                          ✓ Otimizado
                        </span>
                      ) : (
                        <span className="text-[10px] font-semibold text-amber-400/90 ml-1">
                          ● Recomendado: {RECO_LABELS[s.recommendation] || s.recommendation}
                        </span>
                      )}
                    </div>

                    {s.description && (
                      <p className="mt-1.5 text-xs text-slate-400 leading-relaxed max-w-3xl">
                        {s.description}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-3 shrink-0 self-start md:self-center">
                    {isItemBusy && (
                      <RefreshCw size={15} className="animate-spin text-violet-400" />
                    )}
                    <CycleButton
                      id={s.id}
                      state={cur}
                      disabled={isAdmin !== true || cur === "unknown" || busy !== null || isScanning}
                      isInstalled={s.isInstalled}
                      onSetState={setState}
                    />
                  </div>
                </div>
              );
            }}
          />
        )}
      </div>

      {/* Log de Operações */}
      <div className="rounded-2xl border border-white/[0.08] bg-[#0a0912] p-4">
        <div className="flex items-center justify-between mb-2">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
            <Activity size={13} className="text-violet-400" />
            Log de Operações do Sistema
          </div>
          {log && (
            <button
              type="button"
              onClick={() => setLog("")}
              className="text-[11px] text-slate-500 hover:text-slate-300 transition"
            >
              Limpar log
            </button>
          )}
        </div>
        <pre
          ref={logRef}
          className="rounded-xl border border-white/[0.06] bg-[#06050b] p-3 text-[11px] text-slate-400 font-mono whitespace-pre-wrap max-h-[180px] overflow-auto select-text scrollbar-thin"
        >
          {log || "Nenhuma ação realizada nesta sessão."}
        </pre>
      </div>
    </div>
  );
}
