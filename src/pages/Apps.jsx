import { panelRead, peekPanelRead } from "../lib/panelReads.mjs";
import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { usePageActive } from "../lib/pageActive.js";
import {
  AppWindow,
  CheckCircle2,
  AlertCircle,
  Trash2,
  Shield,
  Search,
  Sliders,
  RotateCcw,
  Zap,
  RefreshCw,
  Sparkles,
  Check,
  X,
  Send,
  MessageSquare,
  Flame,
  Radio,
  Gamepad2,
  Layers,
  Settings2,
  ExternalLink,
  ChevronRight
} from "lucide-react";
import TabLoading from "../components/TabLoading.jsx";
import { useEscapeKey } from "../hooks/useEscapeKey.js";

// Ícones dedicados e estilizados para cada aplicativo
function AppIcon({ id, className = "w-5 h-5" }) {
  switch (id) {
    case "ea":
      return (
        <div className="flex items-center justify-center font-black tracking-tighter text-white font-mono text-xs">
          EA
        </div>
      );
    case "nvidia":
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className="text-[#76b900] w-5 h-5">
          <path d="M8.9 7.37c-.37.38-.6.9-.6 1.48s.23 1.1.6 1.48c.38.37.9.6 1.48.6s1.1-.23 1.48-.6c.37-.38.6-.9.6-1.48s-.23-1.1-.6-1.48c-.38-.37-.9-.6-1.48-.6s-1.1.23-1.48.6zm-5.12 7.7c-.55.57-.9 1.34-.9 2.2 0 .86.35 1.63.9 2.2.57.55 1.34.9 2.2.9.86 0 1.63-.35 2.2-.9.55-.57.9-1.34.9-2.2 0-.86-.35-1.63-.9-2.2-.57-.55-1.34-.9-2.2-.9-.86 0-1.63.35-2.2.9zm13.1-9.98c-1.3-1.27-3.08-2.07-5.06-2.07-1.98 0-3.76.8-5.06 2.07C5.46 6.35 4.66 8.13 4.66 10.11c0 1.98.8 3.76 2.07 5.06 1.3 1.27 3.08 2.07 5.06 2.07 1.98 0 3.76-.8 5.06-2.07 1.27-1.3 2.07-3.08 2.07-5.06 0-1.98-.8-3.76-2.07-5.06zm-5.06 12.06c-2.45 0-4.66-1-6.27-2.61-1.61-1.61-2.61-3.82-2.61-6.27 0-2.45 1-4.66 2.61-6.27C7.16.39 9.37-.61 11.82-.61c2.45 0 4.66 1 6.27 2.61 1.61 1.61 2.61 3.82 2.61 6.27 0 2.45-1 4.66-2.61 6.27-1.61 1.61-3.82 2.61-6.27 2.61z" />
        </svg>
      );
    case "discord":
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className="text-[#5865F2] w-5 h-5">
          <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994.021-.041.001-.09-.041-.106a13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.929 1.793 8.18 1.793 12.061 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.894.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
        </svg>
      );
    case "whatsapp":
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className="text-[#25D366] w-5 h-5">
          <path d="M12.031 2C6.495 2 2 6.495 2 12.031a10 10 0 0 0 1.375 5.062L2 22l5.062-1.375A10.025 10.025 0 0 0 12.031 22C17.567 22 22 17.567 22 12.031S17.567 2 12.031 2zm5.782 14.281c-.24.675-1.391 1.293-1.922 1.352-.531.058-1.228.083-3.531-.828-2.946-1.164-4.84-4.14-4.987-4.336-.146-.197-1.196-1.593-1.196-3.042s.758-2.157 1.028-2.453c.27-.296.592-.37.79-.37.198 0 .395.003.567.012.181.01.424-.069.664.507.248.592.84 2.052.914 2.203.074.15.123.327.024.524-.098.197-.148.32-.296.493-.148.173-.312.387-.446.52-.148.148-.302.308-.13.604.173.296.768 1.267 1.649 2.052 1.134 1.01 2.09 1.323 2.386 1.471.296.148.469.123.642-.074.173-.197.74-.863.937-1.16.197-.296.395-.246.666-.148.271.098 1.726.814 2.022.962.296.148.493.222.567.345.074.123.074.715-.166 1.39z" />
        </svg>
      );
    case "chrome":
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className="text-[#4285F4] w-5 h-5">
          <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 3.6c2.05 0 3.87.97 5.05 2.47L12 16.15 6.95 8.07A6.376 6.376 0 0 1 12 5.6zm-6.4 6.4c0-1.42.47-2.73 1.27-3.79l4.5 7.8A6.388 6.388 0 0 1 5.6 12zm6.4 6.4c-1.43 0-2.74-.47-3.8-1.28l4.49-7.79 4.39 7.6A6.37 6.37 0 0 1 12 18.4zm6.4-6.4c0 1.41-.47 2.72-1.27 3.77L12.63 7.97c.56-.24 1.17-.37 1.8-.37 2.21 0 4 1.79 4 4.4z" />
        </svg>
      );
    case "edge":
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className="text-[#0078D7] w-5 h-5">
          <path d="M0 11.233c0 4.195 2.49 7.828 6.136 9.53a8.948 8.948 0 0 1-.418-2.748c0-4.887 3.86-8.795 8.68-8.795.534 0 1.05.051 1.55.147C15.01 4.093 9.475.297 3.015 3.003 1.135 3.79.004 7.218 0 11.233zm14.12 7.025c-.29-.026-.583-.04-.882-.04-2.88 0-5.32 1.768-6.32 4.298A11.968 11.968 0 0 0 12.006 24c6.627 0 12-5.373 12-12 0-.317-.016-.63-.04-.942-1.472 4.295-5.59 7.37-9.846 7.2zm9.84-9.356c-.035-.39-.1-.77-.193-1.144C22.45 3.125 18.067 0 12.873 0c-4.49 0-8.36 2.37-10.45 5.923 2.112-.663 4.444-.886 6.88-.236 4.75 1.266 7.96 5.485 7.96 10.395 0 .227-.008.452-.023.676 3.83-.87 6.643-4.185 6.72-8.09z" />
        </svg>
      );
    case "brave":
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className="text-[#FB542B] w-5 h-5">
          <path d="M12 1L2 5v6c0 5.55 3.84 10.74 9 12 1.02-.25 2-.64 2.89-1.16-.48-.68-.89-1.46-1.19-2.31C9.4 18.77 7 15.65 7 12V7.3l5-2 5 2V12c0 .91-.14 1.78-.4 2.6.82.51 1.54 1.16 2.13 1.9.82-1.99 1.27-4.19 1.27-6.5V5l-10-4z" />
        </svg>
      );
    case "steam":
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className="text-[#66c0f4] w-5 h-5">
          <path d="M12 2C6.477 2 2 6.477 2 12c0 4.237 2.636 7.855 6.356 9.312l2.766-4.043a3.5 3.5 0 0 1-.122-1.269c0-1.933 1.567-3.5 3.5-3.5.344 0 .673.05 1 .142V8.5a4.5 4.5 0 1 1 4.5 4.5h-1.642l-3.327 3.327c.01.12.019.24.019.363 0 2.485-2.015 4.5-4.5 4.5a4.48 4.48 0 0 1-2.932-1.085C8.75 21.848 10.323 22 12 22c5.523 0 10-4.477 10-10S17.523 2 12 2z" />
        </svg>
      );
    case "epic":
      return (
        <div className="flex items-center justify-center font-black tracking-tighter text-white font-sans text-[11px] border border-white/20 rounded px-1">
          EPIC
        </div>
      );
    case "spotify":
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className="text-[#1ED760] w-5 h-5">
          <path d="M12 2C6.477 2 2 6.477 2 12s4.477 10 10 10 10-4.477 10-10S17.523 2 12 2zm4.586 14.424a.627.627 0 0 1-.861.208c-2.357-1.44-5.323-1.766-8.817-.968a.627.627 0 1 1-.28-1.222c3.824-.874 7.106-.502 9.75 1.12.31.19.407.59.208.862zm1.224-2.724a.784.784 0 0 1-1.08.258c-2.697-1.658-6.81-2.14-9.999-1.171a.785.785 0 1 1-.462-1.5c3.642-1.106 8.19-.57 11.283 1.333a.784.784 0 0 1 .258 1.08zm.105-2.835C14.692 8.948 9.38 8.77 6.305 9.704a.94.94 0 1 1-.552-1.796c3.53-1.072 9.404-.863 13.15 1.36a.941.941 0 0 1-.988 1.603z" />
        </svg>
      );
    case "riot":
      return <Flame className="text-rose-400 w-5 h-5" />;
    case "obs":
      return <Radio className="text-indigo-400 w-5 h-5" />;
    case "roblox":
      return <Gamepad2 className="text-sky-400 w-5 h-5" />;
    case "battlenet":
      return <Layers className="text-blue-400 w-5 h-5" />;
    case "telegram":
      return <Send className="text-sky-400 w-5 h-5" />;
    case "ubisoft":
      return <MessageSquare className="text-blue-500 w-5 h-5" />;
    default:
      return <AppWindow className="text-[#8B7CFF] w-5 h-5" />;
  }
}

export default function Apps() {
  const pageActive = usePageActive();
  const cachedApps = peekPanelRead("apps:list");
  const [data, setData] = useState(() => (cachedApps?.ok ? cachedApps : null));
  const [loading, setLoading] = useState(() => !cachedApps?.ok);
  const [filter, setFilter] = useState("installed"); // 'installed' | 'pending' | 'all'
  const [search, setSearch] = useState("");
  const [processingId, setProcessingId] = useState("");
  const [message, setMessage] = useState(null);
  const [detailsModalApp, setDetailsModalApp] = useState(null);
  const isMountedRef = useRef(true);

  // Carregamento de dados com suporte a force refresh
  const loadApps = useCallback(async (force = false, quiet = false) => {
    if (!quiet) setLoading(force || !peekPanelRead("apps:list")?.ok);
    try {
      if (window.api && typeof window.api.invoke === "function") {
        const res = await panelRead("apps:list", { force }, force);
        if (!res?.ok) throw Error(res?.error || "Falha ao consultar aplicativos.");
        if (isMountedRef.current && res && res.ok) {
          setData(res);
          setDetailsModalApp((prev) => {
            if (!prev) return null;
            return res.apps.find((a) => a.id === prev.id) || prev;
          });
        }
      }
    } catch (err) {
      if (isMountedRef.current) setMessage({type:"error",text:err.message});
    } finally {
      if (isMountedRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    loadApps(false);
    return () => {
      isMountedRef.current = false;
    };
  }, [loadApps]);

  useEscapeKey(Boolean(detailsModalApp), () => setDetailsModalApp(null));

  // Otimização Completa de um app
  const handleOptimize = async (appId) => {
    if (!window.api || processingId) return;
    setProcessingId(appId);
    setMessage(null);
    try {
      const res = await window.api.invoke("apps:optimize", { appId });
      if (res && res.ok) {
        setMessage({ type: "success", text: res.message || "Aplicativo otimizado com sucesso!" });
        await loadApps(true, true);
      } else {
        throw new Error(res?.error || "Falha ao otimizar aplicativo.");
      }
    } catch (e) {
      setMessage({ type: "error", text: e?.message || "Erro ao processar." });
      await loadApps(true, true);
    } finally {
      setProcessingId("");
    }
  };

  // Reversão Completa de um app
  const handleRevert = async (appId) => {
    if (!window.api || processingId) return;
    setProcessingId(appId);
    setMessage(null);
    try {
      const res = await window.api.invoke("apps:revert", { appId });
      if (res && res.ok) {
        setMessage({ type: "success", text: res.message || "Ajustes revertidos com sucesso!" });
        await loadApps(true, true);
      } else {
        throw new Error(res?.error || "Falha ao reverter ajustes.");
      }
    } catch (e) {
      setMessage({ type: "error", text: e?.message || "Erro ao reverter." });
      await loadApps(true, true);
    } finally {
      setProcessingId("");
    }
  };

  // Toggle Granular de um ajuste individual
  const handleToggleTweak = async (appId, tweakId, currentActive) => {
    if (!window.api || processingId) return;
    setProcessingId(`${appId}_${tweakId}`);
    setMessage(null);
    try {
      const res = await window.api.invoke("apps:toggleTweak", {
        appId,
        tweakId,
        enable: !currentActive
      });
      if (res && res.ok) {
        await loadApps(true, true);
      } else {
        throw new Error(res?.error || "Falha ao alterar ajuste.");
      }
    } catch (e) {
      setMessage({ type: "error", text: e?.message || "Erro ao alternar ajuste." });
      await loadApps(true, true);
    } finally {
      setProcessingId("");
    }
  };

  // Limpeza de cache de um aplicativo
  const handleCleanCache = async (appId, appName) => {
    if (!window.api || processingId) return;
    setProcessingId(`clean_${appId}`);
    setMessage(null);
    try {
      const res = await window.api.invoke("apps:cleanCache", { appId });
      if (res && res.ok) {
        setMessage({
          type: "success",
          text: `Cache de ${appName} limpo com sucesso! ${res.formatted} liberados.`
        });
        await loadApps(true, true);
      } else {
        throw new Error(res?.error || "Falha ao limpar cache.");
      }
    } catch (e) {
      setMessage({ type: "error", text: e?.message || "Erro ao limpar cache." });
    } finally {
      setProcessingId("");
    }
  };

  // Limpeza de todo o cache de uma vez
  const handleCleanAllCache = async () => {
    if (!window.api || processingId) return;
    setProcessingId("clean_all");
    setMessage(null);
    try {
      const res = await window.api.invoke("apps:cleanCache", { appId: "all" });
      if (res && res.ok) {
        setMessage({
          type: "success",
          text: `Limpeza geral concluída: ${res.formatted} liberados no total!`
        });
        await loadApps(true, true);
      } else {
        throw new Error(res?.error || "Falha na limpeza geral.");
      }
    } catch (e) {
      setMessage({ type: "error", text: e?.message || "Erro ao limpar cache de todos os apps." });
    } finally {
      setProcessingId("");
    }
  };

  // Filtragem estrita dos apps
  const filteredApps = useMemo(() => {
    if (!data?.apps) return [];
    let list = data.apps;

    if (filter === "installed") {
      list = list.filter((a) => a.installed);
    } else if (filter === "pending") {
      list = list.filter((a) => a.installed && a.pending);
    }

    if (search.trim()) {
      const q = search.toLowerCase().trim();
      list = list.filter(
        (a) =>
          a.name.toLowerCase().includes(q) ||
          a.description.toLowerCase().includes(q) ||
          a.id.toLowerCase().includes(q) ||
          (a.category && a.category.toLowerCase().includes(q)) ||
          (a.featureTags && a.featureTags.some((tag) => tag.toLowerCase().includes(q)))
      );
    }

    return list;
  }, [data, filter, search]);

  const stats = data?.stats || {
    installed: 0,
    optimized: 0,
    pending: 0,
    totalApps: 0,
    cacheFormatted: "0 B"
  };

  const notice = message && (
    <div
      role="status"
      className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 text-xs shadow-md animate-fade-in ${
        message.type === "success"
          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
          : "border-rose-500/30 bg-rose-500/10 text-rose-300"
      }`}
    >
      <div className="flex items-center gap-2">
        {message.type === "success"
          ? <CheckCircle2 size={15} className="text-emerald-400 shrink-0" />
          : <AlertCircle size={15} className="text-rose-400 shrink-0" />}
        <span>{message.text}</span>
      </div>
      <button aria-label="Fechar aviso" onClick={() => setMessage(null)} className="hover:text-white text-steel-400">
        <X size={14} />
      </button>
    </div>
  );

  if (loading) {
    return <TabLoading heading="Apps" title="Verificando Aplicativos" message="Medindo cache em disco e rotinas de inicialização..." />;
  }

  return (
    <div className="apps-page w-full min-w-0 space-y-4 text-[#F5F5F7] select-none pb-28 animate-fade-in">
      {/* ====================================================================
          CABEÇALHO DA PÁGINA
          ==================================================================== */}
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-[26px] font-black text-white tracking-tight leading-tight">Apps</h1>
          <p className="text-xs text-[#A1A1B2] mt-0.5 leading-snug">
            Ajustes feitos para cada programa, com mais controle sobre o que roda no seu PC.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {/* Botão Limpar Todo o Cache */}
          {stats.installed > 0 && (
            <button
              type="button"
              onClick={handleCleanAllCache}
              disabled={Boolean(processingId)}
              className="px-3 py-1.5 rounded-xl border border-[#232533] bg-[#0e0f14] hover:bg-[#14151e] hover:border-rose-500/40 text-xs font-semibold text-[#A1A1B2] hover:text-white flex items-center gap-1.5 transition-all cursor-pointer shadow-sm disabled:opacity-40"
              title="Limpar arquivos de cache de todos os aplicativos instalados de uma só vez"
            >
              <Trash2 size={13} className={processingId === "clean_all" ? "animate-spin text-rose-400" : "text-rose-400"} />
              <span>Limpar Todos os Caches</span>
            </button>
          )}

          {/* Atualizar */}
          <button
            type="button"
            onClick={() => loadApps(true)}
            disabled={loading}
            className="panel-scan-action"
            title="Atualizar leituras de cache e status"
          >
            <RefreshCw size={17}/> Atualizar aplicativos
          </button>
        </div>
      </header>

      {/* ====================================================================
          HERO CARD: "Seus apps, bem ajustados" COM AS 4 MÉTRICAS HORIZONTAIS
          ==================================================================== */}
      <section className="rounded-2xl bg-[#0e0f14] border border-[#1c1e26] p-5 shadow-xl shadow-black/40 relative overflow-hidden space-y-4">
        {/* Título & Descrição do Card */}
        <div className="flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-[#1c1a2e] border border-[#7A6CEB]/30 flex items-center justify-center text-[#8B7CFF] shrink-0 shadow-inner">
            <AppWindow size={20} />
          </div>
          <div>
            <h2 className="text-base font-bold text-white tracking-tight">Seus apps, bem ajustados</h2>
            <p className="text-xs text-[#A1A1B2] mt-0.5 leading-relaxed">
              Configurações, inicialização e cache em um só lugar. Escolha um app para começar.
            </p>
          </div>
        </div>

        {/* 4 Métricas Horizontais com Ícones & Valores Grandes */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 pt-1">
          {/* 1. Instalados */}
          <div className="flex items-center gap-3 p-3 rounded-xl bg-[#13141c] border border-[#1f212c]">
            <div className="w-8 h-8 rounded-lg bg-white/[0.04] border border-white/[0.06] flex items-center justify-center text-[#A1A1B2] shrink-0">
              <AppWindow size={16} />
            </div>
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#696979]">INSTALADOS</div>
              <div className="text-xl font-black text-white font-mono mt-0.5">{stats.installed}</div>
            </div>
          </div>

          {/* 2. Otimizados */}
          <div className="flex items-center gap-3 p-3 rounded-xl bg-[#13141c] border border-[#1f212c]">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400 shrink-0">
              <CheckCircle2 size={16} />
            </div>
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#696979]">OTIMIZADOS</div>
              <div className="text-xl font-black text-white font-mono mt-0.5">{stats.optimized}</div>
            </div>
          </div>

          {/* 3. Com Ajustes Pendentes */}
          <div className="flex items-center gap-3 p-3 rounded-xl bg-[#13141c] border border-[#1f212c]">
            <div className="w-8 h-8 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400 shrink-0">
              <AlertCircle size={16} />
            </div>
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#696979]">COM AJUSTES PENDENTES</div>
              <div className="text-xl font-black text-white font-mono mt-0.5">{stats.pending}</div>
            </div>
          </div>

          {/* 4. Cache dos Apps */}
          <div className="flex items-center gap-3 p-3 rounded-xl bg-[#13141c] border border-[#1f212c]">
            <div className="w-8 h-8 rounded-lg bg-white/[0.04] border border-white/[0.06] flex items-center justify-center text-[#A1A1B2] shrink-0">
              <Trash2 size={16} />
            </div>
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#696979]">CACHE DOS APPS</div>
              <div className="text-xl font-black text-white font-mono mt-0.5">{stats.cacheFormatted}</div>
            </div>
          </div>
        </div>

        {/* Nota de Segurança no Rodapé do Hero Card */}
        <div className="flex items-center gap-2 text-[11px] text-[#A1A1B2] pt-2 border-t border-[#181922]">
          <Shield size={14} className="text-[#8B7CFF] shrink-0" />
          <span>Os ajustes podem ser revertidos pelo Histórico. A limpeza de cache é permanente e o cache volta com o uso.</span>
        </div>
      </section>

      {/* Com os detalhes abertos, o aviso aparece dentro da janela. */}
      {!detailsModalApp && notice}

      {/* ====================================================================
          SUBHEADER: SEUS APLICATIVOS + CONTADOR
          ==================================================================== */}
      <div className="flex items-center justify-between text-xs pt-1">
        <span className="text-[11px] font-bold uppercase tracking-wider text-[#696979]">SEUS APLICATIVOS</span>
        <span className="text-[11px] text-[#A1A1B2] font-medium">{stats.installed} instalados no sistema</span>
      </div>

      {/* ====================================================================
          BARRA DE FILTROS (PILLS) E CAMPO DE BUSCA
          ==================================================================== */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        {/* Pills de Filtro de Status */}
        <div className="flex items-center gap-1.5 bg-[#0e0f14] p-1 rounded-xl border border-[#1c1e26] w-fit flex-wrap">
          <button
            type="button"
            onClick={() => setFilter("installed")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              filter === "installed"
                ? "bg-[#1f212c] text-white shadow-sm"
                : "text-[#A1A1B2] hover:text-white"
            }`}
          >
            Instalados <span className="text-[11px] opacity-75">{stats.installed}</span>
          </button>

          <button
            type="button"
            onClick={() => setFilter("pending")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              filter === "pending"
                ? "bg-[#1f212c] text-white shadow-sm"
                : "text-[#A1A1B2] hover:text-white"
            }`}
          >
            Com ajustes pendentes <span className="text-[11px] opacity-75">{stats.pending}</span>
          </button>

          <button
            type="button"
            onClick={() => setFilter("all")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              filter === "all"
                ? "bg-[#1f212c] text-white shadow-sm"
                : "text-[#A1A1B2] hover:text-white"
            }`}
          >
            Todos <span className="text-[11px] opacity-75">{data?.apps?.length || 0}</span>
          </button>
        </div>

        {/* Campo de Busca com Lupa e Botão de Limpar */}
        <div className="relative w-full sm:w-64">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#696979]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar aplicativo..."
            className="w-full rounded-xl border border-[#1c1e26] bg-[#0e0f14] pl-9 pr-8 py-2 text-xs text-white placeholder-[#696979] focus:border-[#7A6CEB] focus:outline-none transition-colors"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#696979] hover:text-white cursor-pointer"
            >
              <X size={13} />
            </button>
          )}
        </div>
      </div>

      {/* ====================================================================
          GRID DE 2 COLUNAS DE CARDS DE APLICATIVOS (Organizado e Proporcional)
          ==================================================================== */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {filteredApps.map((app) => {
          const isBusy =
            processingId === app.id ||
            processingId === `clean_${app.id}` ||
            processingId.startsWith(`${app.id}_`);

          return (
            <div
              key={app.id}
              className={`rounded-2xl border p-4 flex flex-col justify-between transition-all duration-200 relative overflow-hidden group shadow-md shadow-black/20 ${
                !app.installed
                  ? "border-[#181922] bg-[#0b0c10]/60 opacity-60"
                  : app.optimized
                  ? "border-[#1c1e26] bg-[#0e0f14] hover:border-emerald-500/40"
                  : "border-[#1c1e26] bg-[#0e0f14] hover:border-[#7A6CEB]/40"
              }`}
            >
              {/* Topo do Card: Ícone + Título + Tag PRO/Categoria + Botão de Ajustes */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-[#14151e] border border-[#232533] flex items-center justify-center shrink-0 shadow-sm">
                      <AppIcon id={app.id} />
                    </div>

                    <div className="flex items-center gap-2 min-w-0 flex-wrap">
                      <h3 className="text-sm font-bold text-white tracking-tight truncate">{app.name}</h3>
                      {app.tag && (
                        <span className="text-[9.5px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 shrink-0">
                          👑 {app.tag}
                        </span>
                      )}
                      {app.category && !app.tag && (
                        <span className="text-[9.5px] font-medium text-[#696979] px-1.5 py-0.5 rounded bg-[#13141c] border border-[#1f212c] shrink-0">
                          {app.category}
                        </span>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => { setMessage(null); setDetailsModalApp(app); }}
                    className="p-1.5 rounded-lg text-[#696979] hover:text-white hover:bg-white/[0.05] transition-colors cursor-pointer shrink-0"
                    title="Ver ajustes granulares e detalhes técnicos"
                  >
                    <Sliders size={15} />
                  </button>
                </div>

                {/* Descrição Funcional */}
                <p className="text-xs text-[#A1A1B2] leading-relaxed line-clamp-2">
                  {app.description}
                </p>

                {/* Tags de Recursos Otimizados pelo App */}
                {app.featureTags && app.featureTags.length > 0 && (
                  <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                    {app.featureTags.map((tag) => (
                      <span
                        key={tag}
                        className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-[#13141c] border border-[#1f212c] text-[#A1A1B2]"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Rodapé do Card: Status Badge + Cache Size + Ações */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 mt-3 border-t border-[#181922]">
                {/* Lado Esquerdo: Badge de Status & Tamanho de Cache */}
                <div className="flex items-center gap-2.5 flex-wrap">
                  {app.installed ? (
                    app.optimized ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
                        <Check size={11} strokeWidth={3} />
                        <span>OTIMIZADO</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 border border-amber-500/30 text-amber-300">
                        <span>PENDENTE</span>
                      </span>
                    )
                  ) : (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-white/[0.05] text-[#696979]">
                      NÃO INSTALADO
                    </span>
                  )}

                  <span className="text-[11px] text-[#A1A1B2] font-medium">
                    {app.cacheFormatted}
                  </span>
                </div>

                {/* Lado Direito: Botões de Ação */}
                <div className="flex items-center gap-1.5 self-end sm:self-auto">
                  {app.installed && (
                    <>
                      {app.optimized ? app.canRevert && (
                        <button
                          type="button"
                          onClick={() => handleRevert(app.id)}
                          disabled={isBusy}
                          className="px-3 py-1.5 rounded-xl border border-[#232533] bg-[#14151e] hover:bg-[#1a1c28] hover:text-white text-xs font-semibold text-[#A1A1B2] flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-40"
                          title="Restaurar padrões originais"
                        >
                          <RotateCcw size={12} className={processingId === app.id ? "animate-spin" : ""} />
                          <span>Reverter</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleOptimize(app.id)}
                          disabled={isBusy}
                          className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-[#2563eb] to-[#7A6CEB] hover:from-[#1d4ed8] hover:to-[#6d5dfc] text-white text-xs font-bold flex items-center gap-1.5 transition-all shadow-md shadow-purple-950/40 cursor-pointer disabled:opacity-40"
                        >
                          <Zap size={12} className={processingId === app.id ? "animate-spin" : "fill-white/20"} />
                          <span>Otimizar</span>
                        </button>
                      )}

                      {/* Botão de Limpeza Rápida de Cache */}
                      <button
                        type="button"
                        onClick={() => handleCleanCache(app.id, app.name)}
                        disabled={isBusy || app.cacheBytes === 0}
                        className="p-1.5 rounded-xl border border-[#232533] bg-[#14151e] hover:bg-rose-500/15 hover:border-rose-500/30 hover:text-rose-300 text-[#696979] transition-all cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                        title="Limpar apenas os arquivos temporários deste aplicativo"
                      >
                        <Trash2 size={13} className={processingId === `clean_${app.id}` ? "animate-spin text-rose-300" : ""} />
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {filteredApps.length === 0 && (
        <div className="rounded-2xl border border-[#1c1e26] bg-[#0e0f14] p-12 text-center text-[#A1A1B2]">
          <AppWindow size={32} className="mx-auto mb-2 text-[#696979]" />
          <p className="text-sm font-semibold text-white">Nenhum aplicativo encontrado</p>
          <p className="text-xs text-[#696979] mt-1">Tente ajustar o termo de busca ou mude o filtro ativo.</p>
        </div>
      )}

      {/* ====================================================================
          MODAL DE AJUSTES GRANULARES E DETALHES TÉCNICOS DO APLICATIVO
          ==================================================================== */}
      {typeof document !== "undefined" &&
        pageActive &&
        detailsModalApp &&
        createPortal(
          <div
            className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/80 animate-fade-in"
            onClick={() => setDetailsModalApp(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={detailsModalApp.name}
              className="w-full max-w-xl max-h-[88vh] flex flex-col rounded-2xl bg-[#0e0f14] border border-[#232533] shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div className="flex items-center justify-between p-5 pb-4 border-b border-[#181922]">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#14151e] border border-[#232533] flex items-center justify-center shrink-0">
                    <AppIcon id={detailsModalApp.id} />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-bold text-white">{detailsModalApp.name}</h3>
                      {detailsModalApp.tag && (
                        <span className="text-[9.5px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300">
                          👑 {detailsModalApp.tag}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#A1A1B2]">Ajustes granulares, controle de processos e cache</p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setDetailsModalApp(null)}
                  aria-label="Fechar detalhes do aplicativo"
                  className="p-1.5 rounded-lg text-[#696979] hover:text-white hover:bg-white/[0.05] cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>

              {/* Modal Scrollable Body */}
              <div className="p-5 space-y-4 overflow-y-auto text-xs">
                {notice}
                {/* Resumo & Status */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="p-3 rounded-xl bg-[#13141c] border border-[#1f212c]">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#696979]">Status Atual</span>
                    <div className="flex items-center gap-1.5 mt-1">
                      {detailsModalApp.optimized ? (
                        <span className="text-emerald-400 font-bold flex items-center gap-1">
                          <Check size={12} strokeWidth={3} /> Otimizado
                        </span>
                      ) : (
                        <span className="text-amber-400 font-bold">Ajustes Pendentes</span>
                      )}
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-[#13141c] border border-[#1f212c]">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#696979]">Cache em Disco</span>
                    <div className="text-white font-mono font-bold mt-1">
                      {detailsModalApp.cacheFormatted}
                    </div>
                  </div>
                </div>

                {/* Descrição geral */}
                <div className="p-3 rounded-xl bg-[#13141c] border border-[#1f212c]">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#696979]">Sobre este aplicativo</span>
                  <p className="text-[#A1A1B2] mt-1 leading-relaxed">{detailsModalApp.description}</p>
                </div>

                {/* Lista de Ajustes Granulares */}
                <div className="space-y-2.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#696979] flex items-center gap-1.5">
                    <Settings2 size={13} className="text-[#8B7CFF]" />
                    <span>Ajustes Granulares de Sistema</span>
                  </div>

                  {detailsModalApp.tweaks && detailsModalApp.tweaks.map((tweak) => {
                    return (
                      <div
                        key={tweak.id}
                        className="p-3.5 rounded-xl bg-[#13141c] border border-[#1f212c] flex items-start justify-between gap-3"
                      >
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-white text-xs">{tweak.name}</span>
                            {tweak.reversible && (
                              <span className="text-[9px] font-semibold text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-1.5 py-0.2 rounded">
                                Reversível
                              </span>
                            )}
                          </div>

                          <p className="text-xs text-[#A1A1B2] leading-relaxed">
                            {tweak.locked ? "Este programa já não abre com o Windows. Não há nada para mudar aqui." : tweak.description}
                          </p>

                          <div className="flex items-center gap-2 text-[10px] text-[#696979] font-mono pt-0.5 truncate">
                            <span className="text-[#8B7CFF]">Impacto:</span>
                            <span className="text-[#A1A1B2] truncate">{tweak.impact}</span>
                          </div>

                          {tweak.technical && (
                            <p className="text-[10px] text-[#555666] font-mono truncate" title={tweak.technical}>
                              {tweak.technical}
                            </p>
                          )}
                        </div>

                        {/* Botão de Ação / Switch */}
                        <div className="shrink-0 pt-0.5">
                          {tweak.isAction ? (
                            <button
                              type="button"
                              onClick={() => handleCleanCache(detailsModalApp.id, detailsModalApp.name)}
                              disabled={Boolean(processingId) || detailsModalApp.cacheBytes === 0}
                              className="px-3 py-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                            >
                              <Trash2 size={12} />
                              <span>Limpar</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              role="switch"
                              aria-checked={Boolean(tweak.active)}
                              aria-label={tweak.name}
                              onClick={() => handleToggleTweak(detailsModalApp.id, tweak.id, tweak.active)}
                              disabled={Boolean(processingId) || tweak.locked}
                              className={`w-11 h-6 rounded-full p-0.5 transition-colors relative cursor-pointer disabled:cursor-default disabled:opacity-50 ${
                                tweak.active ? "bg-[#7A6CEB]" : "bg-[#232533]"
                              }`}
                            >
                              <div
                                className={`w-5 h-5 rounded-full bg-white transition-transform ${
                                  tweak.active ? "translate-x-5" : "translate-x-0"
                                }`}
                              />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Modal Footer */}
              <div className="flex items-center justify-between p-4 border-t border-[#181922] bg-[#0c0d12]">
                <div className="flex items-center gap-2">
                  {detailsModalApp.installed && (
                    <>
                      {detailsModalApp.optimized ? detailsModalApp.canRevert && (
                        <button
                          type="button"
                          onClick={() => handleRevert(detailsModalApp.id)}
                          disabled={Boolean(processingId)}
                          className="px-3.5 py-1.5 rounded-xl border border-[#232533] bg-[#14151e] hover:bg-[#1a1c28] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                        >
                          <RotateCcw size={12} />
                          <span>Reverter Todos</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleOptimize(detailsModalApp.id)}
                          disabled={Boolean(processingId)}
                          className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-[#2563eb] to-[#7A6CEB] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                        >
                          <Zap size={12} />
                          <span>Otimizar Todos</span>
                        </button>
                      )}
                    </>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setDetailsModalApp(null)}
                  className="px-4 py-1.5 rounded-xl bg-[#1f212c] hover:bg-[#282a38] text-white text-xs font-semibold cursor-pointer"
                >
                  Concluir
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
