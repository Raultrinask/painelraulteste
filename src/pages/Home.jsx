import { usageLevel } from "../lib/usageLevel.mjs";
import { panelRead, dropRead } from "../lib/panelReads.mjs";
import { pushToast } from "../store/toastStore.js";
import GamerHub from "../features/performance/GamerHub.jsx";
import batchTweaks from "../electron/handlers/batchTweaks.json";
import Diagnostics from "../features/performance/Diagnostics.jsx";
import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import {
  Activity,
  BatteryCharging,
  Check,
  CheckCircle2,
  Clock,
  Compass,
  Cpu,
  Flame,
  Gamepad2,
  HardDrive,
  Layers,
  MemoryStick,
  Monitor,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wifi,
  Zap,
  ExternalLink,
  Globe,
} from "lucide-react";
import { useSystemStore } from "../store/systemStore";
import { CONFIG } from "../config/links.js";
import { TWEAKS_CATALOG } from "../config/tweaksCatalog.js";
import { openExternalUrl } from "../lib/openExternal.js";
import supremacyBanner from "../assets/supremacy-partner.webp";

// ============================================================================
// DEFINIÇÃO DAS 10 DIMENSÕES DO RADAR / SPIDER CHART (ORDEM EXATA DA REFERÊNCIA)
// ============================================================================
const RADAR_CATEGORIES = [
  { id: "jogos", label: "Jogos", tweaks: ["dxgi_flip_model", "disable_gamebar", "disable_gamebar_recording", "system_profile_games", "optimize_keyboard_response", "disable_sticky_keys"] },
  { id: "sistema", label: "Sistema", tweaks: ["enable_taskbar_end_task", "classic_context_menu", "disable_start_recommendations", "system_profile_responsiveness", "disable_transparency", "disable_animations", "visualfx_performance"] },
  { id: "privacidade", label: "Privacidade", tweaks: ["disable_telemetry", "disable_telemetry_tasks", "powershell_telemetry_optout", "disable_advertising_id", "disable_windows_ai", "disable_office_telemetry"] },
  { id: "rede", label: "Rede", tweaks: ["disable_nic_interrupt_moderation", "disable_nic_eee", "disable_wu_p2p"] },
  { id: "bloatware", label: "Bloatware", tweaks: ["disable_wpbt", "disable_suggested_content", "disable_bing_websearch", "disable_lockscreen_ads"] },
  { id: "hardware", label: "Hardware", tweaks: ["disable_hpet", "disable_usb_selective_suspend"] },
  { id: "inicializacao", label: "Inicialização", tweaks: ["disable_sysmain", "disable_wsearch"] },
  { id: "armazenamento", label: "Armazenamento", tweaks: ["disable_reserved_storage"] },
  { id: "memoria", label: "Memória", tweaks: ["disable_sysmain", "system_profile_responsiveness"] },
  { id: "seguranca", label: "Segurança", tweaks: ["detailed_bsod", "disable_cross_device_sync"] },
];

const TWEAK_ICONS_HOME = {
  dxgi_flip_model: Zap,
  disable_nagle: Wifi,
  disable_nic_interrupt_moderation: Activity,
  disable_nic_eee: Zap,
  system_profile_responsiveness: Flame,
  system_profile_games: Gamepad2,
  disable_gamebar: Gamepad2,
  disable_gamebar_recording: Monitor,
  disable_fse: Monitor,
  disable_mpo: Cpu,
  disable_hpet: Clock,
  optimize_keyboard_response: Zap,
  disable_sticky_keys: Check,
  disable_reserved_storage: HardDrive,
  disable_telemetry: ShieldAlert,
  disable_telemetry_tasks: ShieldAlert,
  powershell_telemetry_optout: ShieldCheck,
  detailed_bsod: ShieldCheck,
  classic_context_menu: Zap,
  enable_taskbar_end_task: Zap,
  disable_windows_ai: ShieldCheck,
  disable_start_recommendations: Zap,
  disable_wpbt: ShieldCheck,
  disable_wu_p2p: Wifi,
  disable_advertising_id: ShieldCheck,
  disable_suggested_content: ShieldCheck,
  disable_bing_websearch: Zap,
  disable_lockscreen_ads: ShieldCheck,
  disable_transparency: Layers,
  disable_animations: Zap,
  visualfx_performance: Zap,
  disable_office_telemetry: ShieldCheck,
  disable_sysmain: HardDrive,
  disable_wsearch: HardDrive,
  disable_usb_selective_suspend: BatteryCharging,
  disable_cross_device_sync: ShieldCheck,
};

// Metadados dos tweaks para a Matriz Interativa de Otimizações (derivado do catálogo único)
const TWEAK_META = Object.fromEntries(
  TWEAKS_CATALOG.map((item) => [
    item.id,
    {
      title: item.title,
      category: item.homeCategory || item.category,
      manualOnly: item.manualOnly === true,
      impact: item.impact,
      impactDesc: item.impactDesc,
      icon: TWEAK_ICONS_HOME[item.id] || Zap,
    },
  ])
);

export default function Home() {
  const navigate = useNavigate();

  // Otimizações do Zustand com seletor atômico
  const statusesMap = useSystemStore((state) => state.optimizations.statuses);
  const loadOptimizations = useSystemStore((state) => state.loadOptimizations);

  // Estados dos recursos do sistema (Metadados estáticos do computador)
  const cachedDash = useSystemStore.getState().getCachedResource("home:dashboard");
  const [sys, setSys] = useState(() => cachedDash?.sysRes || useSystemStore.getState().systemInfo || null);
  const [disks, setDisks] = useState(() => (Array.isArray(cachedDash?.diskRes) ? cachedDash.diskRes : []));
  const [hardware, setHardware] = useState(() => cachedDash?.hwRes || null);
  const [tempMb, setTempMb] = useState(() => cachedDash?.scanRes?.tempSizeMb ?? null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isOptimizingAll, setIsOptimizingAll] = useState(false);
  const [actionMessage, setActionMessage] = useState(null);
  const isMountedRef = useRef(true);
  const msgTimerRef = useRef(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (msgTimerRef.current) clearTimeout(msgTimerRef.current);
    };
  }, []);

  const scheduleActionClear = useCallback((ms) => {
    if (msgTimerRef.current) clearTimeout(msgTimerRef.current);
    msgTimerRef.current = setTimeout(() => {
      if (isMountedRef.current) setActionMessage(null);
    }, ms);
  }, []);

  const handleNavigateOpt = useCallback((tweak) => {
    if (!tweak?.id) return navigate("/otimizacao");
    if (tweak.id === "disable_reserved_storage") return navigate("/discos");
    if (tweak.id === "disable_sysmain") return navigate("/servicos?q=SysMain");
    if (tweak.id === "disable_wsearch") return navigate("/servicos?q=WSearch");
    navigate(`/otimizacao?q=${encodeURIComponent(tweak.title)}`);
  }, [navigate]);

  // 1. Carregamento completo dos metadados estáticos do hardware e disco
  const loadDashboardData = useCallback(async (force = false) => {
    if (!window.api?.invoke) return;
    if (isMountedRef.current) setIsRefreshing(true);

    try {
      const store = useSystemStore.getState();
      const updateDashboard = async () => {
        const data = await store.preloadDashboard(force);
        if (!isMountedRef.current || !data) return;
        const { sysRes, diskRes, hwRes, scanRes } = data;
        if (sysRes) setSys(sysRes);
        if (Array.isArray(diskRes)) setDisks(diskRes);
        if (hwRes) setHardware(hwRes);
        if (scanRes?.tempSizeMb != null) setTempMb(scanRes.tempSizeMb);
      };
      await Promise.all([updateDashboard(), loadOptimizations(force)]);
    } catch (e) {
      console.error("[Dashboard Load Error]", e);
    } finally {
      if (isMountedRef.current) setIsRefreshing(false);
    }
  }, [loadOptimizations]);

  useEffect(() => { void loadDashboardData(false); }, [loadDashboardData]);

  // Lista ordenada de tweaks e status baseados em dados reais (sem simulação)
  const tweakList = useMemo(() => {
    const statuses = statusesMap || {};
    const hasChecks = Object.keys(statuses).length > 0;

    return Object.keys(TWEAK_META).map((id) => {
      const isApplied = hasChecks && statuses[id]?.status === "applied";
      return {
        id,
        ...TWEAK_META[id],
        applied: isApplied,
      };
    });
  }, [statusesMap]);

  // Pontuação Geral de Desempenho (0 a 100) baseada exclusivamente no estado real verificado
  const appliedCount = useMemo(() => tweakList.filter((t) => t.applied).length, [tweakList]);
  const totalTweaks = tweakList.length;
  const hasRealChecks = tweakList.some(t=>["applied","not-applied"].includes(statusesMap[t.id]?.status));
  const score = useMemo(() => {
    if (totalTweaks === 0 || !hasRealChecks) return 0;
    return Math.round((appliedCount / totalTweaks) * 100);
  }, [appliedCount, totalTweaks, hasRealChecks]);

  const scoreStatus = useMemo(() => {
    if (!hasRealChecks) return { label: "Analisando...", desc: "Verificando o status real das otimizações no registro do Windows.", color: "text-steel-400" };
    return {label:"Preferências ativas",desc:"Este percentual mostra ajustes detectados. Ativar mais opções não garante mais FPS.",color:"text-violet-300"};
  }, [score, hasRealChecks]);

  // Cálculos das 10 dimensões do Radar / Spider Chart
  const radarData = useMemo(() => {
    const statuses = statusesMap || {};
    const hasChecks = Object.keys(statuses).length > 0;

    const scores = RADAR_CATEGORIES.map((cat) => {
      if (!cat.tweaks.length) return { ...cat, score: 0, applied: 0, total: 0 };
      const appliedInCat = cat.tweaks.filter((id) => statuses[id]?.status === "applied").length;
      const catScore = hasChecks ? Math.round((appliedInCat / cat.tweaks.length) * 100) : 0;
      return {
        ...cat,
        applied: appliedInCat,
        total: cat.tweaks.length,
        score: catScore,
      };
    });

    const minScore = Math.min(...scores.map((s) => s.score));
    const maxScore = Math.max(...scores.map((s) => s.score));
    const all100 = scores.every((s) => s.score >= 100);
    const allEqual = minScore === maxScore;

    let weakest = scores[0];
    scores.forEach((s) => {
      if (s.score < weakest.score) weakest = s;
    });

    // Badge inteligente, preciso e profissional
    let badge = null;
    if (all100 || minScore >= 95) {
      badge = {
        type: "perfect",
        label: "Ajustes ativos",
        dotColor: "bg-emerald-400",
        textColor: "text-emerald-400",
        bgColor: "bg-emerald-500/10",
        borderColor: "border-emerald-500/25",
        pulse: false,
      };
    } else if (allEqual) {
      if (minScore >= 80) {
        badge = {
          type: "success",
          label: `Equilibrado: ${minScore}%`,
          dotColor: "bg-emerald-400",
          textColor: "text-emerald-400",
          bgColor: "bg-emerald-500/10",
          borderColor: "border-emerald-500/25",
          pulse: false,
        };
      } else {
        badge = {
          type: "warning",
          label: `Equilibrado: ${minScore}%`,
          dotColor: "bg-amber-400",
          textColor: "text-amber-400",
          bgColor: "bg-amber-500/10",
          borderColor: "border-amber-500/25",
          pulse: false,
        };
      }
    } else if (weakest.score >= 85) {
      badge = {
        type: "success",
        label: `Excelente: Mínimo ${weakest.label} (${weakest.score}%)`,
        dotColor: "bg-emerald-400",
        textColor: "text-emerald-400",
        bgColor: "bg-emerald-500/10",
        borderColor: "border-emerald-500/25",
        pulse: false,
      };
    } else if (weakest.score >= 60) {
      badge = {
        type: "warning",
        label: `Atenção: ${weakest.label} (${weakest.score}%)`,
        dotColor: "bg-amber-400",
        textColor: "text-amber-400",
        bgColor: "bg-amber-500/10",
        borderColor: "border-amber-500/25",
        pulse: false,
      };
    } else {
      badge = {
        type: "danger",
        label: `Ponto fraco: ${weakest.label} (${weakest.score}%)`,
        dotColor: "bg-rose-400",
        textColor: "text-rose-400",
        bgColor: "bg-rose-500/10",
        borderColor: "border-rose-500/25",
        pulse: false,
      };
    }

    return { scores, weakest, badge };
  }, [statusesMap]);

  // Dados do hardware detectado (dinâmico do computador em uso)
  const cpuName = hardware?.cpu || sys?.model || "Detectando CPU...";
  const ramGB = sys?.totalMem
    ? (sys.totalMem / 1024 / 1024 / 1024).toFixed(1)
    : hardware?.totalRamGB
    ? String(hardware.totalRamGB)
    : "";
  const gpuName = hardware?.gpu || "Detectando GPU...";

  // Métricas do disco principal (C:)
  const primaryDisk = useMemo(() => {
    if (!Array.isArray(disks) || disks.length === 0) return null;
    return (
      disks.find((d) => {
        const id = String(d.DeviceID || "").toUpperCase();
        return id.startsWith("C:") || id === "C";
      }) || disks[0]
    );
  }, [disks]);

  const diskTotal = Number(primaryDisk?.SizeGB) || 0;
  const diskFree = Number(primaryDisk?.FreeGB) || 0;
  const diskUsedGB = Math.max(0, diskTotal - diskFree);
  const diskUsedPercent = diskTotal > 0 ? Math.round((diskUsedGB / diskTotal) * 100) : 0;

  // Ação rápida: Liberar Memória Standby
  const handleQuickMemory = async () => {
    if (!window.api?.invoke) return;
    try {
      setActionMessage({ type: "info", text: "Liberando memória standby..." });
      const res = await window.api.invoke("memory:standbylist", "run");
      dropRead("memory:usage", "memory:standbylist");
      if (!isMountedRef.current) return;
      if (res?.ok) {
        setActionMessage({ type: "success", text: "Memória standby liberada com sucesso!" });
        pushToast({ type: "success", title: "Memória liberada", message: "Standby List limpa com sucesso." });
      } else {
        setActionMessage({
          type: "error",
          text: res?.error || res?.message || "Não foi possível liberar a memória standby agora.",
        });
        pushToast({ type: "error", title: "Falha ao liberar memória", message: res?.error || res?.message || "Tente executar como administrador." });
      }
      scheduleActionClear(3500);
      loadDashboardData(true);
    } catch (e) {
      if (!isMountedRef.current) return;
      setActionMessage({ type: "error", text: String(e?.message || e) });
      scheduleActionClear(3500);
    }
  };

  // Ação rápida: Otimizar tudo o que está pendente
  const handleOptimizeAll = async () => {
    if (!window.api?.invoke) return;
    const pending = tweakList
      .filter(t => !t.applied && batchTweaks.includes(t.id) && statusesMap[t.id]?.status === "not-applied" && !statusesMap[t.id]?.canRestore && statusesMap[t.id]?.backup !== "invalid" && t.compatible !== false)
      .map((t) => t.id);
    if (!pending.length) {
      setActionMessage({ type: "success", text: "Não há ajustes básicos pendentes com estado confirmado." });
      scheduleActionClear(3000);
      return;
    }

    setIsOptimizingAll(true);
    setActionMessage({ type: "info", text: `Aplicando ${pending.length} otimizações pendentes...` });

    try {
      const res = await window.api.invoke("opt:apply", { ids: pending, action: "apply", batch: true });
      if (!isMountedRef.current) return;
      if (res?.ok) {
        setActionMessage({ type: "success", text: `${pending.length} otimizações aplicadas com sucesso!` });
        pushToast({ type: "success", title: "Ajustes básicos aplicados", message: `${pending.length} otimizações confirmadas.` });
      } else {
        setActionMessage({
          type: "error",
          text: res?.error || res?.message || "Algumas otimizações exigem privilégio ou falharam.",
        });
        pushToast({ type: "warning", title: "Atenção", message: res?.error || res?.message || "Algumas otimizações não puderam ser aplicadas." });
      }
      loadDashboardData(true);
    } catch (e) {
      if (isMountedRef.current) {
        setActionMessage({ type: "error", text: String(e?.message || e) });
      }
    } finally {
      if (isMountedRef.current) setIsOptimizingAll(false);
      scheduleActionClear(4000);
    }
  };

  // Links oficiais do patrocinador Supremacy
  const handleOpenSupremacyDiscord = () => {
    openExternalUrl(CONFIG?.SUPREMACY?.DISCORD || "https://discord.gg/VPS2ERa2w");
  };

  const handleOpenSupremacySite = () => {
    openExternalUrl(CONFIG?.SUPREMACY?.WEBSITE || "https://supremacyhub.site/");
  };

  return (
    <div className="home-dashboard w-full min-w-0 space-y-3.5 text-[#F5F5F7] select-none pb-2">
      {/* ====================================================================
          CABEÇALHO DA PÁGINA
          ==================================================================== */}
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-semibold text-[var(--text-primary)] tracking-tight leading-tight">Central gamer</h1>
          <p className="text-xs text-[var(--text-secondary)] mt-1">Monitore o desempenho do PC e compare suas partidas.
          </p>
        </div>

        {actionMessage && (
          <div
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-2 border shadow-lg animate-fade-in ${
              actionMessage.type === "success"
                ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
                : actionMessage.type === "error"
                ? "bg-rose-500/15 border-rose-500/30 text-rose-300"
                : "bg-[#7A6CEB]/15 border-[#7A6CEB]/30 text-[#8B7CFF]"
            }`}
          >
            <Sparkles size={13} />
            <span>{actionMessage.text}</span>
          </div>
        )}
      </header>
      <GamerHub />
      <LiveMetricsSection
        initialSys={sys}
        ramGB={ramGB}
        diskTotal={diskTotal}
        diskFree={diskFree}
        diskUsedPercent={diskUsedPercent}
      />
      <Diagnostics />

      {/* ====================================================================
          SEÇÃO 1: OS DOIS CARDS PRINCIPAIS (66% Pontuação vs 34% Perfil Radar)
          ==================================================================== */}
      <section className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.92fr)_minmax(0,1.08fr)] gap-3.5 items-stretch">
        {/* ==================================================================
            CARD 1: PONTUAÇÃO DE DESEMPENHO (66% de largura, barras ascendentes)
            ================================================================== */}
        <div className="rounded-2xl bg-[#0e0f14] border border-[#1c1e26] p-4.5 sm:p-5 flex flex-col justify-between shadow-xl shadow-black/40 relative overflow-hidden min-h-[255px]">
          {/* Topo do Card */}
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2 text-white font-bold text-xs sm:text-sm">
              <Activity size={16} className="text-[#8B7CFF]" />
              <span>Ajustes do Windows</span>
            </div>

            <button
              type="button"
              onClick={() => loadDashboardData(true)}
              disabled={isRefreshing}
              className="text-[11px] text-[#A1A1B2] hover:text-white flex items-center gap-1.5 transition-colors cursor-pointer py-1 px-2 rounded-lg hover:bg-[#181820]"
            >
              <RotateCcw size={12} className={isRefreshing ? "animate-spin text-[#8B7CFF]" : ""} />
              <span>Analisar de novo</span>
            </button>
          </div>

          {/* Área Central: Score Numérico à esquerda + Gráfico de Barras à direita */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center my-auto py-1">
            {/* Bloco Numérico */}
            <div className="md:col-span-4 flex flex-col justify-center">
              <div className="flex items-baseline gap-1">
                <span className="text-5xl font-semibold text-[var(--text-primary)] tracking-tight leading-none">
                  {hasRealChecks ? score : "—"}
                </span>
                <span className="text-lg font-bold text-[#696979]">%</span>
              </div>

              <span className={`text-sm font-bold mt-1.5 ${scoreStatus.color}`}>
                {scoreStatus.label}
              </span>

              <p className="text-[11px] text-[#A1A1B2] mt-0.5 leading-relaxed max-w-[210px]">
                {scoreStatus.desc}
              </p>

              <span className="mt-2 text-[10.5px] font-semibold text-[#8B7CFF] bg-[#7A6CEB]/12 border border-[#7A6CEB]/25 rounded-full px-2.5 py-0.5 w-fit">
                {hasRealChecks ? appliedCount+" de "+totalTweaks+" ativas" : "Consultando ajustes…"}
              </span>
            </div>

            {/* Gráfico de Barras Ascendentes (Staircase) */}
            <TweakStaircase
              tweakList={tweakList}
              totalTweaks={totalTweaks}
              onNavigate={handleNavigateOpt}
            />
          </div>

          {/* Rodapé do Card: Especificações em 2 Linhas + Botão Otimizar Tudo */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 mt-2 border-t border-[#1c1e26]">
            {/* Especificações de Hardware em 2 Linhas elegantes */}
            <div className="flex flex-col gap-0.5 text-[11px] text-[#A1A1B2]">
              <div className="flex flex-wrap items-center gap-x-3.5 gap-y-0.5">
                <span className="flex items-center gap-1.5">
                  <Cpu size={13} className="text-[#8B7CFF] shrink-0" />
                  <span className="truncate max-w-[220px] font-medium">{cpuName}</span>
                </span>
                <span className="flex items-center gap-1.5">
                  <MemoryStick size={13} className="text-[var(--text-secondary)] shrink-0" />
                  <span className="font-medium">{ramGB ? `${ramGB} GB de RAM` : "Memória RAM"}</span>
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <Monitor size={13} className="text-[#38bdf8] shrink-0" />
                <span className="truncate max-w-[240px] font-medium">{gpuName}</span>
              </div>
            </div>

            {/* Botão Otimizar Tudo */}
            <button
              type="button"
              onClick={handleOptimizeAll}
              disabled={isOptimizingAll || !hasRealChecks || isRefreshing}
              className="shrink-0 px-5 py-2 rounded-2xl bg-gradient-to-r from-[#2563eb] to-[#7A6CEB] hover:from-[#1d4ed8] hover:to-[#6d5dfc] text-white font-bold text-xs shadow-lg shadow-purple-950/50 flex items-center justify-center gap-2 transition-all hover:scale-[1.02] active:scale-[0.98] cursor-pointer"
            >
              <Zap size={14} className={isOptimizingAll ? "animate-spin" : "fill-white/20"} />
              <span>{isOptimizingAll ? "Otimizando..." : "Aplicar ajustes básicos"}</span>
            </button>
          </div>
        </div>

        {/* ==================================================================
            CARD 2: PERFIL DA PONTUAÇÃO (34% de largura, Decágono Spider Chart)
            ================================================================== */}
        <div className="rounded-2xl bg-[#0e0f14] border border-[#1c1e26] p-4.5 sm:p-5 flex flex-col justify-between shadow-xl shadow-black/40 relative overflow-hidden min-h-[255px]">
          {/* Header do Card */}
          <div className="flex items-center justify-between mb-1">
            <div className="flex items-center gap-2 text-white font-bold text-xs sm:text-sm">
              <Compass size={16} className="text-[#8B7CFF]" />
              <span>Perfil de ajustes</span>
            </div>

            {radarData.badge && (
              <div
                className={`flex items-center gap-1.5 text-[10.5px] font-semibold ${radarData.badge.textColor} ${radarData.badge.bgColor} border ${radarData.badge.borderColor} px-2.5 py-0.5 rounded-full transition-all`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${radarData.badge.dotColor} ${
                    radarData.badge.pulse ? "animate-pulse" : ""
                  }`}
                />
                <span>{radarData.badge.label}</span>
              </div>
            )}
          </div>

          {/* Gráfico Radar Decagonal Responsivo e Centralizado */}
          <div className="my-auto py-0.5 flex items-center justify-center w-full">
            <RadarChart scores={radarData.scores} />
          </div>

          {/* Legenda Auxiliar */}
          <div className="text-center text-[10px] text-[#696979] pt-1.5 border-t border-[#1c1e26]">
            Balanço dinâmico calculado com base nos {totalTweaks} módulos do sistema.
          </div>
        </div>
      </section>

      {/* ====================================================================
          SEÇÃO DE PATROCÍNIO: PROPAGANDA SUPREMACY (EXCLUSIVA NA DASHBOARD)
          ==================================================================== */}
      <section className="space-y-1.5">
        <div
          className="group relative overflow-hidden rounded-2xl border border-[#1f212c] bg-[#0e0f14] hover:border-[#7A6CEB]/60 transition-all duration-300 shadow-xl shadow-black/40 hover:shadow-[0_0_30px_rgba(122,108,235,0.22)]"
        >
          {/* Lado Direito: Arte Original da Supremacy Nítida em Alta Definição */}
          <div className="absolute right-0 top-0 bottom-0 w-full sm:w-[68%] md:w-[62%] lg:w-[58%] overflow-hidden pointer-events-none">
            <img
              src={supremacyBanner}
              alt="Supremacy - Patrocinador Oficial"
              className="w-full h-full object-cover object-[center_32%] transition-transform duration-700 ease-out group-hover:scale-105"
            />
            {/* Gradientes para fusão impecável com o fundo da dashboard */}
            <div className="supremacy-fade absolute inset-0" />
            <div className="supremacy-fade-sm absolute inset-0 sm:hidden" />
          </div>

          {/* Lado Esquerdo: Conteúdo, Identidade, Descrição e Botões de Ação */}
          <div className="relative z-10 p-4 sm:p-5 flex flex-col justify-between min-h-[145px] max-w-xl space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#7A6CEB]/20 text-[#A69BF3] border border-[#7A6CEB]/40 shadow-[0_0_12px_rgba(122,108,235,0.25)]">
                <Sparkles size={11} className="text-amber-400" />
                PATROCINADOR OFICIAL
              </span>
              <span className="text-[9.5px] font-mono uppercase tracking-widest text-[#696979] px-2 py-0.5 rounded bg-[#13141c] border border-[#1f212c]">
                PUBLICIDADE
              </span>
              <button
                type="button"
                onClick={handleOpenSupremacySite}
                className="text-[10px] font-medium text-[#7A6CEB]/80 hover:text-[#8B7CFF] transition-colors underline-offset-2 flex items-center gap-1 cursor-pointer"
              >
                <Globe size={10} />
                supremacyhub.site
              </button>
            </div>

            <div>
              <h3 className="text-base sm:text-lg font-black text-white group-hover:text-purple-200 transition-colors tracking-tight leading-tight">
                Conheça a Supremacy
              </h3>
              <p className="text-[11px] sm:text-xs text-[#A1A1B2] mt-1 leading-relaxed">
                Patrocinadora oficial do <strong className="text-white font-semibold">Raul Otimização</strong>. Infraestrutura de alto desempenho, bots avançados e benefícios exclusivos para membros da comunidade.
              </p>
            </div>

            {/* Ações: Discord + Website Oficial */}
            <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
              {/* Botão Discord */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleOpenSupremacyDiscord();
                }}
                className="px-3.5 py-2 sm:px-4 sm:py-2 rounded-xl bg-gradient-to-r from-[#5B4EB5] to-[#7A6CEB] hover:from-[#6d5dfc] hover:to-[#8B7CFF] text-white font-bold text-xs flex items-center gap-2 shadow-lg shadow-purple-950/60 transition-all duration-200 hover:scale-105 active:scale-95 cursor-pointer whitespace-nowrap"
              >
                <span>Discord Oficial</span>
                <ExternalLink size={13} className="transition-transform group-hover:translate-x-0.5" />
              </button>

              {/* Botão Site Oficial */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleOpenSupremacySite();
                }}
                className="px-3.5 py-2 sm:px-4 sm:py-2 rounded-xl bg-[#14151e]/90 hover:bg-[#1c1e2b] text-white font-bold text-xs flex items-center gap-2 border border-[#2c2d3d] hover:border-[#7A6CEB]/60 transition-all duration-200 hover:scale-105 active:scale-95 cursor-pointer whitespace-nowrap shadow-md"
              >
                <Globe size={13} className="text-[#8B7CFF]" />
                <span>Acessar Site</span>
                <ExternalLink size={12} className="text-[#A1A1B2]" />
              </button>

              {/* Tags de Destaque */}
              <div className="hidden lg:flex items-center gap-1.5 text-[10px] text-[#8B7CFF] font-medium ml-1">
                <span className="px-2 py-0.5 rounded-md bg-[#14151e]/90 border border-[#232533]">⚡ Baixa Latência</span>
                <span className="px-2 py-0.5 rounded-md bg-[#14151e]/90 border border-[#232533]">🛡️ Anti-DDoS</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ====================================================================
          SEÇÃO 2: AÇÕES RÁPIDAS (3 Cards Horizontais com Ícones e Ações Reais)
          ==================================================================== */}
      <section className="space-y-2">
        <h2 className="text-[10px] font-bold uppercase tracking-wider text-[#696979]">
          AÇÕES RÁPIDAS
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          {/* Card 1: Liberar Memória */}
          <div
            role="button"
            tabIndex={0}
            onClick={handleQuickMemory}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                handleQuickMemory();
              }
            }}
            className="group rounded-2xl bg-[#0e0f14] border border-[#1c1e26] hover:border-[#7A6CEB]/40 hover:bg-[#12131b] p-3.5 flex items-center gap-3.5 transition-all duration-200 cursor-pointer shadow-lg shadow-black/20"
          >
            <div className="w-10 h-10 rounded-xl bg-[#15161f] border border-[#232533] flex items-center justify-center text-[#8B7CFF] group-hover:scale-105 transition-transform shrink-0">
              <MemoryStick size={18} />
            </div>
            <div className="min-w-0">
              <h3 className="text-xs sm:text-sm font-bold text-white group-hover:text-[#8B7CFF] transition-colors leading-tight">
                Liberar Memória
              </h3>
              <p className="text-[11px] text-[#A1A1B2] mt-0.5 truncate leading-tight">
                Libera memória sem fechar nada
              </p>
            </div>
          </div>

          {/* Card 2: Limpeza */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => navigate("/limpeza")}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                navigate("/limpeza");
              }
            }}
            className="group rounded-2xl bg-[#0e0f14] border border-[#1c1e26] hover:border-[#7A6CEB]/40 hover:bg-[#12131b] p-3.5 flex items-center gap-3.5 transition-all duration-200 cursor-pointer shadow-lg shadow-black/20"
          >
            <div className="w-10 h-10 rounded-xl bg-[#15161f] border border-[#232533] flex items-center justify-center text-[#8B7CFF] group-hover:scale-105 transition-transform shrink-0">
              <Trash2 size={18} />
            </div>
            <div className="min-w-0">
              <h3 className="text-xs sm:text-sm font-bold text-white group-hover:text-[#8B7CFF] transition-colors leading-tight">
                Limpeza
              </h3>
              <p className="text-[11px] text-[#A1A1B2] mt-0.5 truncate leading-tight">
                {tempMb != null
                  ? `${tempMb >= 1024 ? (tempMb / 1024).toFixed(1) + " GB" : tempMb + " MB"} recuperáveis`
                  : "Análise recomendada"}
              </p>
            </div>
          </div>

          {/* Card 3: Otimizar Rede */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => navigate("/network-cleanup")}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                navigate("/network-cleanup");
              }
            }}
            className="group rounded-2xl bg-[#0e0f14] border border-[#1c1e26] hover:border-[#7A6CEB]/40 hover:bg-[#12131b] p-3.5 flex items-center gap-3.5 transition-all duration-200 cursor-pointer shadow-lg shadow-black/20"
          >
            <div className="w-10 h-10 rounded-xl bg-[#15161f] border border-[#232533] flex items-center justify-center text-[#8B7CFF] group-hover:scale-105 transition-transform shrink-0">
              <Wifi size={18} />
            </div>
            <div className="min-w-0">
              <h3 className="text-xs sm:text-sm font-bold text-white group-hover:text-[#8B7CFF] transition-colors leading-tight">
                Otimizar rede
              </h3>
              <p className="text-[11px] text-[#A1A1B2] mt-0.5 truncate leading-tight">
                Troca o DNS. Tweaks de baixa latência.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ====================================================================
          SEÇÃO 3: AO VIVO (4 Cards com Gráficos e Status em Tempo Real)
          ==================================================================== */}
    </div>
  );
}

// ============================================================================
// COMPONENTE RADAR / SPIDER CHART COM TEIA DECAGONAL E LABELS 100% VISÍVEIS
// ============================================================================
const RadarChart = React.memo(function RadarChart({ scores = [] }) {
  const vbWidth = 320;
  const vbHeight = 210;
  const cx = vbWidth / 2;
  const cy = vbHeight / 2;
  const radius = 64;
  const numPoints = 10;

  // 4 Anéis decagonais concêntricos
  const rings = [0.25, 0.5, 0.75, 1.0];

  // Gera coordenadas para cada vértice do decágono
  const getCoordinates = (index, value = 1) => {
    const angle = -Math.PI / 2 + (index * 2 * Math.PI) / numPoints;
    const r = radius * value;
    return {
      x: cx + r * Math.cos(angle),
      y: cy + r * Math.sin(angle),
    };
  };

  // Caminho do polígono de dados preenchido
  const polygonPoints = scores
    .map((s, i) => {
      const normalized = Math.max(0.18, Math.min(1.0, (s.score ?? 0) / 100));
      const pt = getCoordinates(i, normalized);
      return `${pt.x},${pt.y}`;
    })
    .join(" ");

  return (
    <svg
      viewBox={`0 0 ${vbWidth} ${vbHeight}`}
      className="w-full max-w-[320px] h-auto overflow-visible select-none"
    >
      {/* Anéis da Teia Decagonal (10 lados) */}
      {rings.map((ringFactor) => {
        const ringPoints = Array.from({ length: numPoints })
          .map((_, i) => {
            const pt = getCoordinates(i, ringFactor);
            return `${pt.x},${pt.y}`;
          })
          .join(" ");
        return (
          <polygon
            key={ringFactor}
            points={ringPoints}
            fill="none"
            stroke="var(--border-color)"
            strokeWidth="1"
          />
        );
      })}

      {/* Linhas Radiais (10 eixos partindo do centro) */}
      {Array.from({ length: numPoints }).map((_, i) => {
        const pt = getCoordinates(i, 1.0);
        return (
          <line
            key={i}
            x1={cx}
            y1={cy}
            x2={pt.x}
            y2={pt.y}
            stroke="var(--border-color)"
            strokeWidth="1"
          />
        );
      })}

      {/* Polígono de Dados com Preenchimento Gradiente e Borda Roxa */}
      <polygon
        points={polygonPoints}
        fillOpacity="0.14"
        strokeWidth="2"
        strokeLinejoin="round"
        className="sem-accent-fill sem-accent-stroke transition-all duration-700 ease-out"
      />

      {/* Vértices: Círculo Branco com Borda Roxa Sólida (Zero Glow Tacky / Estilo Nativo e Humano) */}
      {scores.map((s, i) => {
        const normalized = Math.max(0.18, Math.min(1.0, (s.score ?? 0) / 100));
        const pt = getCoordinates(i, normalized);
        return (
          <g key={s.id} className="cursor-pointer">
            <title>{`${s.label}: ${s.score}% (${s.applied || 0}/${s.total || 0} otimizações)`}</title>
            <circle cx={pt.x} cy={pt.y} r="2.5" fill="#FFFFFF" stroke="var(--text-primary)" strokeWidth="1.5" />
          </g>
        );
      })}

      {/* Rótulos das Categorias com Alinhamento Inteligente Anti-Corte */}
      {scores.map((s, i) => {
        const angle = -Math.PI / 2 + (i * 2 * Math.PI) / numPoints;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const labelDist = radius + 15;

        const lx = cx + labelDist * cos;
        const ly = cy + labelDist * sin;

        let anchor = "middle";
        if (cos > 0.25) anchor = "start";
        else if (cos < -0.25) anchor = "end";

        return (
          <text
            key={s.id}
            x={lx}
            y={ly}
            textAnchor={anchor}
            dominantBaseline="central"
            className="text-[9.5px] fill-[#A1A1B2] font-semibold hover:fill-white transition-colors cursor-pointer"
          >
            <title>{`${s.label}: ${s.score}% (${s.applied || 0}/${s.total || 0} otimizações)`}</title>
            {s.label}
          </text>
        );
      })}
    </svg>
  );
});

// ============================================================================
// CURVA SPARKLINE SUAVE COM INTERPOLAÇÃO CÚBICA BEZIER
// ============================================================================
const SparklineCurve = React.memo(function SparklineCurve({ data = [], strokeColor = "#38bdf8" }) {
  if (!data.length) return null;

  const width = 180;
  const height = 24;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;

  const points = data.map((val, idx) => {
    const x = data.length === 1 ? width / 2 : (idx / (data.length - 1)) * width;
    const y = height - ((val - min) / range) * (height - 6) - 3;
    return { x, y };
  });

  if (points.length === 1) {
    return (
      <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} className="overflow-visible">
        <line x1={0} y1={points[0].y} x2={width} y2={points[0].y} stroke={strokeColor} strokeWidth="2" strokeLinecap="round" opacity="0.45" />
        <circle cx={points[0].x} cy={points[0].y} r="3" className="sem-accent-fill" />
      </svg>
    );
  }

  // Gera o caminho cúbico suavizado (Spline Bezier)
  let pathD = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i++) {
    const curr = points[i];
    const next = points[i + 1];
    const cpX = (curr.x + next.x) / 2;
    pathD += ` C ${cpX} ${curr.y}, ${cpX} ${next.y}, ${next.x} ${next.y}`;
  }

  return (
    <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} className="overflow-visible">
      <path
        d={pathD}
        className="sem-accent-stroke"
        fill="none"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
});

// ============================================================================
// COMPONENTE ESCADA DE BARRAS DE OTIMIZAÇÃO (ISOLADO COM REACT.MEMO)
// ============================================================================
const TweakStaircase = React.memo(function TweakStaircase({ tweakList = [], totalTweaks = 36, onNavigate }) {
  const [hoveredTweak, setHoveredTweak] = useState(null);
  const [tooltipPos, setTooltipPos] = useState({ x: 0, y: 0 });

  return (
    <div className="md:col-span-8 flex flex-col justify-end relative pt-1">
      <div data-staircase-bars="true" className="h-24 flex items-end justify-between gap-1 px-1 relative">
        {tweakList.map((tweak, idx) => {
          const heightPercent = 20 + Math.round((idx / (totalTweaks - 1 || 1)) * 78);
          const isHovered = hoveredTweak?.id === tweak.id;

          return (
            <div
              key={tweak.id}
              onMouseEnter={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const halfW = 148;
                const pad = 12;
                const clampedX = Math.min(Math.max(halfW + pad, rect.left + rect.width / 2), window.innerWidth - halfW - pad);
                const clampedY = Math.max(120, rect.top);
                setHoveredTweak(tweak);
                setTooltipPos({ x: clampedX, y: clampedY });
              }}
              onMouseLeave={() => setHoveredTweak(null)}
              onClick={() => onNavigate(tweak)}
              style={{ height: `${heightPercent}%` }}
              className={`flex-1 rounded-t-sm transition-colors duration-75 cursor-pointer ${
                tweak.applied
                  ? isHovered
                    ? "bg-[var(--text-primary)]"
                    : "sem-dot-ok"
                  : isHovered
                  ? "bg-[var(--text-muted)]"
                  : "bg-[var(--border-color)]"
              }`}
            />
          );
        })}
      </div>

      {/* Marcadores do Eixo X proporcionais ao total real de otimizações */}
      <div className="relative w-full h-3.5 text-[9.5px] font-mono text-[#696979] border-t border-[#1c1e26] pt-0.5 mt-1.5">
        <span className="absolute left-0">0</span>
        <span className="absolute left-[33%] -translate-x-1/2">{Math.round(totalTweaks / 3)}</span>
        <span className="absolute left-[66%] -translate-x-1/2">{Math.round((totalTweaks * 2) / 3)}</span>
        <span className="absolute right-0">{totalTweaks}</span>
      </div>

      {/* Tooltip flutuante em Portal para escapar do contain:layout de .main-content */}
      {hoveredTweak && typeof document !== "undefined" && createPortal(
        <div
          data-staircase-tooltip="true"
          style={{
            left: tooltipPos.x,
            top: tooltipPos.y - 10,
            transform: "translate(-50%, -100%)",
          }}
          className="fixed z-[9999] pointer-events-none w-72 p-3.5 rounded-2xl bg-[var(--card-background)] border border-[var(--border-color)] shadow-2xl space-y-2"
        >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[9px] font-bold uppercase tracking-wider text-[var(--text-secondary)] bg-[var(--surface-secondary)] border border-[var(--border-color)] px-2 py-0.5 rounded-md">
                {hoveredTweak.category} · {hoveredTweak.impact.toUpperCase()}
              </span>

              <span
                style={{ color: hoveredTweak.applied ? "var(--sem-ok)" : "var(--sem-warn)" }}
                className="text-[10px] font-bold flex items-center gap-1 shrink-0"
              >
                {hoveredTweak.applied ? <CheckCircle2 size={12} /> : null}
                <span>{hoveredTweak.applied ? "Otimizado" : "Pendente"}</span>
              </span>
            </div>

            <div className="text-xs font-bold text-[var(--text-primary)] leading-snug">
              {hoveredTweak.title}
            </div>

            <div className="text-[11px] text-[var(--text-secondary)] leading-snug">
              {hoveredTweak.impactDesc}
            </div>

            <div className="text-[9px] text-[var(--text-muted)] pt-1 border-t border-[var(--border-color)] flex items-center justify-between">
              <span>Clique para gerenciar</span>
              <span>Raul Otimização</span>
            </div>
          </div>,
        document.body
      )}
    </div>
  );
});

// ============================================================================
// COMPONENTE SEÇÃO AO VIVO (ISOLADO COM REACT.MEMO PARA ZERO OVERHEAD)
// ============================================================================
const LiveMetricsSection = React.memo(function LiveMetricsSection({
  initialSys,
  ramGB = "",
  diskTotal = 0,
  diskFree = 0,
  diskUsedPercent = 0,
}) {
  const [liveSys, setLiveSys] = useState(initialSys || null);
  const [cpuHistory, setCpuHistory] = useState([]);
  const [pingMs, setPingMs] = useState(null);
  const [pingOffline, setPingOffline] = useState(false);
  const [pingHistory, setPingHistory] = useState([]);
  const inFlightRef = React.useRef(false);

  useEffect(() => {
    if (initialSys) setLiveSys((prev) => prev || initialSys);
  }, [initialSys]);

  // Monitoramento contínuo LEVE com trava de sobreposição e pausa em segundo plano
  useEffect(() => {
    if (!window.api) return;
    let mounted = true;

    const pollLiveMetrics = async () => {
      if (inFlightRef.current || document.documentElement.hasAttribute("data-economy") || (typeof document !== "undefined" && document.hidden)) return;
      inFlightRef.current = true;
      try {
        const [sysRes, pingRes] = await Promise.allSettled([
          panelRead("system:info"),
          window.api.invoke("system:ping"),
        ]);
        if (!mounted) return;

        if (sysRes.status === "fulfilled" && sysRes.value) {
          setLiveSys(sysRes.value);
          if (sysRes.value.cpuLoad != null) {
            const load = Math.round(sysRes.value.cpuLoad);
            setCpuHistory((prev) => [...prev.slice(-9), load]);
          }
        }

        if (pingRes.status === "fulfilled") {
          const pv = pingRes.value;
          if (typeof pv === "number") {
            setPingOffline(false);
            setPingMs(pv);
            setPingHistory((prev) => [...prev.slice(-9), pv]);
          } else if (pv && pv.ok && typeof pv.latencyMs === "number") {
            setPingOffline(false);
            setPingMs(pv.latencyMs);
            setPingHistory((prev) => [...prev.slice(-9), pv.latencyMs]);
          } else {
            setPingOffline(true);
            setPingMs(null);
          }
        }
      } catch (_) {
      } finally {
        inFlightRef.current = false;
      }
    };

    const handleVisibility = () => {
      if (typeof document !== "undefined" && !document.hidden) {
        pollLiveMetrics();
      }
    };

    pollLiveMetrics();
    const interval = setInterval(pollLiveMetrics, 3500);
    window.addEventListener("panel-visibility", handleVisibility);
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibility);
    }
    return () => {
      mounted = false;
      clearInterval(interval);
      window.removeEventListener("panel-visibility", handleVisibility);
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibility);
      }
    };
  }, []);

  const totalMem = liveSys?.totalMem || initialSys?.totalMem;
  const freeMem = liveSys?.freeMem != null ? liveSys.freeMem : initialSys?.freeMem;
  const memoryLoad = liveSys?.memoryLoad != null ? liveSys.memoryLoad : initialSys?.memoryLoad;
  const cpuLoad = liveSys?.cpuLoad != null ? liveSys.cpuLoad : initialSys?.cpuLoad;

  return (
    <section className="space-y-2">
      <h2 className="text-[10px] font-bold uppercase tracking-wider text-[#696979]">
        AO VIVO
      </h2>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        {/* Card 1: CPU */}
        <div className="rounded-2xl bg-[#0e0f14] border border-[#1c1e26] p-3.5 flex flex-col justify-between h-[116px]">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded-lg bg-sky-500/10 border border-sky-500/25 flex items-center justify-center text-[#38bdf8]">
                <Cpu size={14} />
              </div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#A1A1B2]">CPU</span>
            </div>
            <span className="text-2xl font-black text-white font-mono">
              {cpuLoad == null ? "--" : Math.round(cpuLoad)}%
            </span>
          </div>

          {/* Sparkline Curva Suave da CPU */}
          <div className="space-y-0.5 mt-auto">
            <div className="h-6 w-full flex items-end">
              <SparklineCurve data={cpuHistory} strokeColor="#38bdf8" />
            </div>
            <div className="text-[9.5px] font-mono text-[#696979]">
              {cpuHistory.length > 0 ? `${Math.min(...cpuHistory)} - ${Math.max(...cpuHistory)}%` : "Monitorando..."}
            </div>
          </div>
        </div>

        {/* Card 2: MEMÓRIA */}
        <div className="rounded-2xl bg-[#0e0f14] border border-[#1c1e26] p-3.5 flex flex-col justify-between h-[116px]">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded-lg bg-[var(--surface-secondary)] border border-[var(--border-color)] flex items-center justify-center text-[var(--text-primary)]">
                <Activity size={14} />
              </div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#A1A1B2]">MEMÓRIA</span>
            </div>
            <span className="text-2xl font-black text-white font-mono">
              {memoryLoad == null ? "--" : Math.round(memoryLoad)}%
            </span>
          </div>

          {/* Barra de Progresso Gradiente */}
          <div className="space-y-0.5 mt-auto">
            <div className="h-1.5 w-full bg-[#1b1c24] rounded-full overflow-hidden">
              <div
                className="usage-bar h-full rounded-full transition-all duration-500"
                data-level={usageLevel(memoryLoad)}
                style={{ width: `${memoryLoad ?? 0}%` }}
              />
            </div>
            <div className="text-[9.5px] font-mono text-[#696979]">
              {totalMem
                ? `${((totalMem - (freeMem || 0)) / 1024 / 1024 / 1024).toFixed(1)} GB / ${ramGB} GB`
                : "Lendo..."}
            </div>
          </div>
        </div>

        {/* Card 3: DISCO */}
        <div className="rounded-2xl bg-[#0e0f14] border border-[#1c1e26] p-3.5 flex flex-col justify-between h-[116px]">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded-lg bg-teal-500/10 border border-teal-500/25 flex items-center justify-center text-teal-400">
                <HardDrive size={14} />
              </div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#A1A1B2]">DISCO</span>
            </div>
            <span className="text-2xl font-black text-white font-mono">
              {diskTotal > 0 ? `${diskUsedPercent}%` : "--"}
            </span>
          </div>

          {/* Barra de Progresso do Disco */}
          <div className="space-y-0.5 mt-auto">
            <div className="h-1.5 w-full bg-[#1b1c24] rounded-full overflow-hidden">
              <div
                className="usage-bar h-full rounded-full transition-all duration-500"
                data-level={usageLevel(diskUsedPercent)}
                style={{ width: `${diskUsedPercent}%` }}
              />
            </div>
            <div className="text-[9.5px] font-mono text-[#696979]">
              {diskTotal > 0 ? `${diskFree.toFixed(1)} GB livres de ${diskTotal.toFixed(1)} GB` : "Lendo disco..."}
            </div>
          </div>
        </div>

        {/* Card 4: PING */}
        <div className="rounded-2xl bg-[#0e0f14] border border-[#1c1e26] p-3.5 flex flex-col justify-between h-[116px]">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded-lg bg-violet-500/10 border border-violet-500/25 flex items-center justify-center text-[#8B7CFF]">
                <Wifi size={14} />
              </div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#A1A1B2]">PING</span>
            </div>
            <span className="text-2xl font-black text-white font-mono">
              {pingOffline ? "Offline" : pingMs != null ? pingMs : "--"}{" "}
              {!pingOffline && <span className="text-sm text-[#696979] font-sans font-bold">ms</span>}
            </span>
          </div>

          {/* Sparkline Curva Suave de Latência */}
          <div className="space-y-0.5 mt-auto">
            <div className="h-6 w-full flex items-end">
              <SparklineCurve data={pingHistory} strokeColor="#8B7CFF" />
            </div>
            <div className="text-[9.5px] font-mono text-[#696979]">
              0 - {Math.max(...pingHistory, 10)} ms
            </div>
          </div>
        </div>
      </div>
    </section>
  );
});
