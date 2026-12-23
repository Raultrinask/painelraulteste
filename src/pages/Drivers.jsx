import { panelRead, peekPanelRead } from "../lib/panelReads.mjs";
import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  ExternalLink,
  HardDrive,
  Layers,
  Monitor,
  RefreshCw,
  Search,
  ShieldCheck,
  Volume2,
  Wifi,
  X
} from "lucide-react";
import TabLoading from "../components/TabLoading.jsx";
import VirtualList from "../components/VirtualList.jsx";

function getOfficialGpuPortal(name = "") {
  const lower = String(name).toLowerCase();
  if (lower.includes("nvidia") || lower.includes("geforce") || lower.includes("rtx") || lower.includes("gtx") || lower.includes("quadro")) {
    return { label: "Portal NVIDIA", url: "https://www.nvidia.com/pt-br/geforce/drivers/" };
  }
  if (lower.includes("amd") || lower.includes("radeon")) {
    return { label: "Portal AMD", url: "https://www.amd.com/pt/support" };
  }
  if (lower.includes("intel") || lower.includes("arc") || lower.includes("uhd") || lower.includes("iris")) {
    return { label: "Portal Intel", url: "https://www.intel.com.br/content/www/br/pt/download-center/home.html" };
  }
  return null;
}

const CATEGORY_META = {
  GPU: { icon: Monitor, label: "Placa de Vídeo", color: "text-emerald-400 bg-emerald-500/10 border-emerald-500/20" },
  Chipset: { icon: Cpu, label: "Chipset / Processador", color: "text-blue-400 bg-blue-500/10 border-blue-500/20" },
  LAN: { icon: Wifi, label: "Rede / Adaptadores", color: "text-cyan-400 bg-cyan-500/10 border-cyan-500/20" },
  Audio: { icon: Volume2, label: "Áudio e Som", color: "text-purple-400 bg-purple-500/10 border-purple-500/20" },
  Storage: { icon: HardDrive, label: "Controladores de Disco", color: "text-amber-400 bg-amber-500/10 border-amber-500/20" },
  Outros: { icon: Layers, label: "Outros Dispositivos", color: "text-slate-400 bg-slate-500/10 border-slate-500/20" }
};

export default function Drivers() {
  const cachedDrivers = peekPanelRead("drivers:scan");
  const initialDrivers = Array.isArray(cachedDrivers) ? cachedDrivers : cachedDrivers?.items || cachedDrivers?.drivers || cachedDrivers?.data || [];
  const [drivers, setDrivers] = useState(initialDrivers);
  const [scanning, setScanning] = useState(() => initialDrivers.length === 0);
  const [error, setError] = useState(null);
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");

  const scan = useCallback(async (force=false) => {
    if (!window.api) { setScanning(false); return; }
    setScanning(force || !peekPanelRead("drivers:scan"));
    setError(null);
    try {
      const resp = await panelRead("drivers:scan", undefined, force);
      const list = Array.isArray(resp) ? resp : resp?.items || resp?.drivers || resp?.data || [];
      setDrivers(list);
    } catch (e) {
      setError(e?.message || "Erro ao detectar drivers do sistema.");
    } finally {
      setScanning(false);
    }
  }, []);

  useEffect(() => {
    scan();
  }, [scan]);

  // Agrupamento por categoria (excluindo o metadado especial GPU-Info)
  const byCategory = useMemo(() => {
    const groups = {};
    drivers
      .filter((d) => d.category !== "GPU-Info")
      .forEach((d) => {
        const cat = d.category || "Outros";
        if (!groups[cat]) groups[cat] = [];
        groups[cat].push(d);
      });
    return groups;
  }, [drivers]);

  // Informações de todas as GPUs detectadas
  const gpuList = useMemo(
    () => drivers.filter((d) => d.category === "GPU-Info"),
    [drivers]
  );
  const gpuInfo = gpuList[0] || null;

  const regularDevices = useMemo(
    () => drivers.filter((d) => d.category !== "GPU-Info"),
    [drivers]
  );

  const problemCount = regularDevices.filter((d) => d.status === "Problema").length;
  const categories = Object.keys(CATEGORY_META).filter((c) => byCategory[c]?.length);

  // Filtragem combinada por categoria e busca textual
  const filteredDevicesByCategory = useMemo(() => {
    const targetCats = filter === "all" ? categories : [filter];
    const result = {};

    targetCats.forEach((cat) => {
      let items = byCategory[cat] || [];
      if (search.trim()) {
        const q = search.toLowerCase().trim();
        items = items.filter(
          (d) =>
            (d.name && d.name.toLowerCase().includes(q)) ||
            (d.driver && d.driver.toLowerCase().includes(q)) ||
            (d.version && d.version.toLowerCase().includes(q))
        );
      }
      if (items.length > 0) {
        result[cat] = items;
      }
    });

    return result;
  }, [byCategory, filter, categories, search]);

  const totalFilteredCount = Object.values(filteredDevicesByCategory).reduce(
    (acc, items) => acc + items.length,
    0
  );

  if(scanning) return <TabLoading heading="Drivers e Dispositivos" title="Detectando dispositivos" message="Consultando os drivers instalados no Windows…"/>;
  return (
    <div className="mx-auto max-w-[1500px] space-y-5 px-4 pb-20 pt-4 md:px-7 animate-fade-in">
      {/* Cabeçalho */}
      <header className="rounded-2xl border border-white/10 bg-[#0f0e17] p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="mb-1.5 inline-flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-violet-300">
              <Cpu size={13} /> Diagnóstico de Hardware
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-white md:text-3xl">Drivers e Dispositivos</h1>
            <p className="mt-1 text-sm text-slate-400">
              Mapeamento em tempo real dos controladores do sistema operacional via Plug and Play (PnP).
            </p>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => scan(true)}
              disabled={scanning}
              className="panel-scan-action"
            >
              <RefreshCw size={17}/> Detectar dispositivos
            </button>
          </div>
        </div>

        {/* Resumo Rápido em Métricas */}
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4 border-t border-white/[0.07] pt-4">
          <div className="rounded-xl border border-white/[0.06] bg-[#090810] p-3">
            <div className="text-[11px] font-medium text-slate-400">Total Detectado</div>
            <div className="mt-0.5 text-lg font-bold text-white">{regularDevices.length} dispositivos</div>
          </div>
          <div className="rounded-xl border border-white/[0.06] bg-[#090810] p-3">
            <div className="text-[11px] font-medium text-slate-400">GPU em Operação</div>
            <div className="mt-0.5 text-lg font-bold text-emerald-400 truncate">
              {gpuInfo ? gpuInfo.name : "Integrada / Padrão"}
            </div>
          </div>
          <div className="rounded-xl border border-white/[0.06] bg-[#090810] p-3">
            <div className="text-[11px] font-medium text-slate-400">Condição Geral</div>
            <div className="mt-0.5 text-lg font-bold text-slate-200">
              {problemCount === 0 ? (
                <span className="text-emerald-400 flex items-center gap-1.5">
                  <CheckCircle2 size={16} /> Sem Alertas
                </span>
              ) : (
                <span className="text-amber-400 flex items-center gap-1.5">
                  <AlertTriangle size={16} /> {problemCount} com Alerta
                </span>
              )}
            </div>
          </div>
          <div className="rounded-xl border border-white/[0.06] bg-[#090810] p-3">
            <div className="text-[11px] font-medium text-slate-400">Grupos de Hardware</div>
            <div className="mt-0.5 text-lg font-bold text-slate-300">{categories.length} categorias</div>
          </div>
        </div>
      </header>

      {/* Alerta de Erro */}
      {error && (
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <AlertTriangle size={18} className="text-rose-400 shrink-0" />
              <span className="text-sm font-medium text-rose-200">{error}</span>
            </div>
            <button
              type="button"
              className="rounded-lg px-2 py-1 text-xs text-rose-300 hover:text-white transition"
              onClick={() => setError(null)}
            >
              Fechar
            </button>
          </div>
        </div>
      )}

      {/* Cards Destaque: Todas as GPUs Detectadas */}
      {gpuList.length > 0 && (
        <div className={gpuList.length > 1 ? "grid gap-4 lg:grid-cols-2" : "space-y-4"}>
          {gpuList.map((gpu, gpuIdx) => {
            const portal = getOfficialGpuPortal(gpu.name);
            return (
              <div
                key={`${gpu.name || "gpu"}-${gpuIdx}`}
                className="rounded-2xl border border-emerald-500/25 bg-gradient-to-r from-emerald-500/[0.06] to-[#0d0c15] p-5 shadow-sm"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-4 min-w-0">
                    <div className="h-12 w-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0 shadow-inner">
                      <Monitor size={24} />
                    </div>
                    <div className="min-w-0">
                      <div className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-400">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                        {gpuIdx === 0 ? "Placa de Vídeo Principal" : `Adaptador Gráfico #${gpuIdx + 1}`}
                      </div>
                      <h2 className="text-lg font-bold text-white mt-0.5 truncate" title={gpu.name}>{gpu.name}</h2>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-300">
                        <span className="rounded-md border border-white/10 bg-black/40 px-2 py-0.5 font-mono text-[11px] text-slate-300">
                          {gpu.driver || "Driver GPU"}
                        </span>
                        <span>•</span>
                        <span className="font-medium text-emerald-300">Versão: {gpu.version || "N/D"}</span>
                        {gpu.date && (
                          <>
                            <span>•</span>
                            <span className="text-slate-400">Data: {String(gpu.date).split("T")[0]}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="shrink-0 flex flex-wrap items-center gap-2 self-start sm:self-center">
                    <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300">
                      <ShieldCheck size={14} className="text-emerald-400" />
                      Ativo
                    </span>
                    {portal && (
                      <button
                        type="button"
                        onClick={() => window.api?.openExternal?.(portal.url)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/[0.09] transition"
                        title={`Abrir site oficial: ${portal.url}`}
                      >
                        <ExternalLink size={13} />
                        {portal.label}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Barra de Pesquisa e Filtros */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
          <div className="relative flex-1">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" />
            <input
              type="text"
              placeholder="Pesquisar dispositivo por nome, fabricante ou versão (ex: NVIDIA, Realtek, AMD)..."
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

        {/* Abas de Categorias */}
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setFilter("all")}
            className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              filter === "all"
                ? "border border-violet-500/40 bg-violet-600/25 text-white shadow-sm"
                : "border border-white/[0.07] bg-[#0f0e18] text-slate-400 hover:border-white/15 hover:text-white"
            }`}
          >
            <Layers size={13} className={filter === "all" ? "text-violet-300" : "text-slate-500"} />
            <span>Todos</span>
            <span className="rounded-md bg-white/[0.08] px-1.5 py-0.2 text-[10px] font-mono">
              {regularDevices.length}
            </span>
          </button>

          {categories.map((cat) => {
            const meta = CATEGORY_META[cat] || { icon: Cpu, label: cat };
            const Icon = meta.icon;
            const count = byCategory[cat]?.length || 0;
            const active = filter === cat;

            return (
              <button
                key={cat}
                type="button"
                onClick={() => setFilter(cat)}
                className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  active
                    ? "border border-violet-500/40 bg-violet-600/25 text-white shadow-sm"
                    : "border border-white/[0.07] bg-[#0f0e18] text-slate-400 hover:border-white/15 hover:text-white"
                }`}
              >
                <Icon size={13} className={active ? "text-violet-300" : "text-slate-500"} />
                <span>{meta.label}</span>
                <span className="rounded-md bg-white/[0.08] px-1.5 py-0.2 text-[10px] font-mono">
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Lista de Dispositivos por Categoria */}
      {totalFilteredCount === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-[#0f0e18] p-12 text-center">
          <Cpu size={32} className="mx-auto text-slate-600 mb-3" />
          <p className="text-sm font-semibold text-slate-300">Nenhum dispositivo encontrado</p>
          <p className="text-xs text-slate-500 mt-1">Verifique o termo pesquisado ou alterne a categoria.</p>
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              className="mt-3 text-xs text-violet-400 hover:underline"
            >
              Limpar busca
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          {Object.entries(filteredDevicesByCategory).map(([cat, items]) => {
            const meta = CATEGORY_META[cat] || { icon: Cpu, label: cat, color: "text-slate-400 bg-slate-500/10 border-slate-500/20" };
            const Icon = meta.icon;

            return (
              <section key={cat} className="space-y-2.5">
                <div className="flex items-center gap-2.5 px-1">
                  <div className={`p-1.5 rounded-lg border ${meta.color}`}>
                    <Icon size={14} />
                  </div>
                  <h3 className="text-xs font-bold text-slate-200 uppercase tracking-wider">{meta.label}</h3>
                  <span className="text-[11px] text-slate-500 font-mono">({items.length})</span>
                </div>

                <div className="rounded-2xl border border-white/[0.08] bg-[#0c0a15] overflow-hidden shadow-sm">
                  <VirtualList
                    items={items}
                    estimateSize={74}
                    itemGap={0}
                    maxHeight="460px"
                    getItemKey={(d, idx) => `${cat}-${d.name || ""}-${idx}`}
                    renderItem={(d) => {
                      const isProblem = d.status === "Problema";
                      const isMicrosoft = d.driver && String(d.driver).toLowerCase().includes("microsoft");
                      const dateStr = d.date ? String(d.date).split("T")[0] : null;

                      return (
                        <div className="p-3.5 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/[0.06] hover:bg-white/[0.02] transition">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-semibold text-white tracking-tight">
                                {d.name}
                              </span>
                              {d.driver && (
                                <span className="rounded-md border border-white/10 bg-black/40 px-2 py-0.5 text-[11px] text-slate-300 font-mono">
                                  {d.driver}
                                </span>
                              )}
                            </div>

                            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                              {d.version && (
                                <span>Versão: <strong className="text-slate-300 font-mono">{d.version}</strong></span>
                              )}
                              {dateStr && (
                                <>
                                  <span className="text-slate-600">•</span>
                                  <span>Data: {dateStr}</span>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="shrink-0 self-start sm:self-center">
                            {isProblem ? (
                              <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-300">
                                <AlertTriangle size={13} className="text-amber-400" />
                                Problema no Driver
                              </span>
                            ) : isMicrosoft ? (
                              <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/40 px-2.5 py-1 text-xs font-medium text-slate-300">
                                <span className="h-1.5 w-1.5 rounded-full bg-slate-400" />
                                Driver Padrão
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-300">
                                <CheckCircle2 size={13} className="text-emerald-400" />
                                OK (Fabricante)
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    }}
                  />
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
