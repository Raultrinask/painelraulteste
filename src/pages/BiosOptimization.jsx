import { panelRead } from "../lib/panelReads.mjs";
import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Cpu,
  Download,
  ExternalLink,
  FileText,
  HardDrive,
  Info,
  Layers,
  MemoryStick,
  Monitor,
  Printer,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sparkles,
  Wifi,
  X,
  Zap,
} from "lucide-react";
import { BRANDING } from "../config/branding.js";
import TabLoading from "../components/TabLoading.jsx";
import { useTabReady } from "../hooks/useTabReady.js";
import { useEscapeKey } from "../hooks/useEscapeKey.js";

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Mapeamento de ícones específicos para cada item de verificação
const ITEM_ICONS = {
  ram_xmp: MemoryStick,
  dual_channel: Layers,
  ht_smt: Cpu,
  timer_hpet: Clock,
  gpu_pcie: Monitor,
  monitor_cable: Monitor,
  nvme_pcie: HardDrive,
  boot_mode: Activity,
  csm: Activity,
  secure_boot: ShieldCheck,
  tpm: ShieldCheck,
  virtualization: ShieldCheck,
};

// Ícones para cada categoria
const CATEGORY_ICONS = {
  memory: MemoryStick,
  cpu: Cpu,
  video_storage: HardDrive,
  firmware_security: ShieldCheck,
  info: Info,
};

export default function BiosOptimization() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selectedItem, setSelectedItem] = useState(null);
  const [isReportOpen, setIsReportOpen] = useState(false);

  useEscapeKey(Boolean(selectedItem), () => setSelectedItem(null));
  useEscapeKey(isReportOpen, () => setIsReportOpen(false));
  const isMountedRef = useRef(true);
  const revokeTimerRef = useRef(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (revokeTimerRef.current) clearTimeout(revokeTimerRef.current);
    };
  }, []);


  // Carrega diagnóstico real via IPC (com cache em memória para navegação instantânea)
  const loadDiagnostics = useCallback(async (force = false) => {
    if (isMountedRef.current) {
      setLoading(true);
      setError(null);
    }

    try {
      if (window.api && typeof window.api.invoke === "function") {
        const result = await panelRead("system:bios-diagnostics", { force }, force);
        if (!isMountedRef.current) return;
        if (result && (result.ok || result.summary || result.hardwareDetails)) {
          setData(result);
          if (result.error && !result.summary) {
            setError(result.error);
          }
        } else {
          setError(result?.error || "Não foi possível ler as informações de hardware.");
        }
      } else if (isMountedRef.current) {
        setError("API do Electron não disponível.");
      }
    } catch (err) {
      console.error("[BIOS Diagnostics] Erro ao carregar:", err);
      if (isMountedRef.current) setError(err?.message || "Erro inesperado ao consultar o diagnóstico.");
    } finally {
      if (isMountedRef.current) setLoading(false);
    }
  }, []);

  const { ready: tabReady } = useTabReady("bios", () => loadDiagnostics(false), {
    skipIfWarm: false,
    isReady: !loading && Boolean(data || error),
  });

  // Trava a rolagem do body quando qualquer modal estiver aberto
  useEffect(() => {
    if (selectedItem || isReportOpen) {
      const prevOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      return () => {
        document.body.style.overflow = prevOverflow;
      };
    }
  }, [selectedItem, isReportOpen]);

  // Atalho de teclado Esc para fechar qualquer modal
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        setSelectedItem(null);
        setIsReportOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Dados consolidados do resumo e pontuação real
  const summary = data?.summary || {};
  const header = data?.header || {};
  const score = data?.score || {
    confirmed: 0,
    total: 12,
    attention: 0,
    incompatible: 0,
    unverified: 0,
    error: 0,
    status: "LENDO",
    bannerTitle: "Verificando hardware e BIOS...",
    bannerText: "Aguarde enquanto as informações reais são lidas na máquina.",
  };
  const categories = data?.categories || [];

  // Exportar Relatório Completo em HTML
  const handleExportHtml = () => {
    if (!data) return;

    const htmlContent = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <title>Relatório de Diagnóstico de Hardware e BIOS — Raul Otimização</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background: #0c0d12; color: #f5f5f7; padding: 40px; margin: 0; line-height: 1.5; }
    .container { max-width: 900px; margin: 0 auto; background: #13141c; border: 1px solid #232533; border-radius: 16px; padding: 32px; box-shadow: 0 10px 30px rgba(0,0,0,0.5); }
    h1 { color: #ffffff; font-size: 26px; margin-top: 0; margin-bottom: 6px; }
    .subtitle { color: #a1a1b2; font-size: 13px; margin-bottom: 24px; }
    .hero { background: #0e0f14; border: 1px solid #1c1e26; border-radius: 12px; padding: 20px; margin-bottom: 24px; display: flex; justify-content: space-between; align-items: center; }
    .hero-title { font-size: 18px; font-weight: bold; color: #fff; margin-bottom: 8px; }
    .hero-specs { font-size: 12px; color: #a1a1b2; line-height: 1.8; }
    .score-box { text-align: right; }
    .score-number { font-size: 32px; font-weight: 900; color: #34d399; }
    .score-label { font-size: 11px; color: #a1a1b2; }
    .category-title { font-size: 12px; font-weight: bold; text-transform: uppercase; letter-spacing: 1px; color: #8b7cff; margin-top: 24px; margin-bottom: 8px; }
    table { width: 100%; border-collapse: collapse; background: #0e0f14; border-radius: 8px; overflow: hidden; margin-bottom: 16px; }
    th, td { padding: 12px 16px; text-align: left; border-bottom: 1px solid #1c1e26; font-size: 13px; }
    th { background: #171822; color: #a1a1b2; font-size: 11px; text-transform: uppercase; }
    .status-confirmed { background: rgba(16, 185, 129, 0.15); color: #34d399; font-weight: bold; padding: 2px 8px; border-radius: 12px; font-size: 11px; display: inline-block; border: 1px solid rgba(16, 185, 129, 0.3); }
    .status-attention { background: rgba(245, 158, 11, 0.15); color: #fbbf24; font-weight: bold; padding: 2px 8px; border-radius: 12px; font-size: 11px; display: inline-block; border: 1px solid rgba(245, 158, 11, 0.3); }
    .status-incompatible { background: rgba(244, 63, 94, 0.15); color: #fb7185; font-weight: bold; padding: 2px 8px; border-radius: 12px; font-size: 11px; display: inline-block; border: 1px solid rgba(244, 63, 94, 0.3); }
    .status-unverified { background: rgba(113, 113, 122, 0.2); color: #a1a1aa; font-weight: bold; padding: 2px 8px; border-radius: 12px; font-size: 11px; display: inline-block; border: 1px solid rgba(113, 113, 122, 0.3); }
    .footer { margin-top: 32px; font-size: 11px; color: #696979; text-align: center; border-top: 1px solid #232533; padding-top: 16px; }
    @media print { body { background: #fff; color: #000; padding: 0; } .container { border: none; box-shadow: none; padding: 0; } table, .hero { background: #fff; border: 1px solid #ccc; color: #000; } }
  </style>
</head>
<body>
  <div class="container">
    <h1>Raul Otimização — Diagnóstico de Hardware e BIOS</h1>
    <div class="subtitle">Análise coletada na máquina real em ${escapeHtml(data.collectedAt || new Date().toLocaleString("pt-BR"))} · Versão ${escapeHtml(BRANDING.version || "7.4.0")}</div>

    <div class="hero">
      <div>
        <div class="hero-title">${escapeHtml(summary.motherboard || "Placa-mãe não detectada")}</div>
        <div class="hero-specs">
          <strong>Processador:</strong> ${escapeHtml(summary.cpu || "Não detectado")}<br>
          <strong>Placa de Vídeo:</strong> ${escapeHtml(summary.gpu || "Não detectado")}<br>
          <strong>BIOS:</strong> ${escapeHtml(summary.biosVersion || "Não detectado")}${summary.biosDate ? `, ${escapeHtml(summary.biosDate)}` : ""}<br>
          <strong>Memória:</strong> ${summary.ramTotalGB ? `${escapeHtml(summary.ramTotalGB)} GB @ ${escapeHtml(summary.ramSpeedMTs || "Não detectado")} MT/s` : "Não detectado"}<br>
          <strong>Modo de Inicialização:</strong> ${escapeHtml(summary.bootMode || "Não detectado")}
        </div>
      </div>
      <div class="score-box">
        <div class="score-number">${escapeHtml(score.confirmed)}/${escapeHtml(score.total)}</div>
        <div class="score-label">${escapeHtml(score.status)}</div>
      </div>
    </div>

    ${categories
      .map(
        (cat) => `
      <div class="category-title">${escapeHtml(cat.label)}</div>
      <table>
        <thead>
          <tr>
            <th>Verificação</th>
            <th>Valor Detectado</th>
            <th>Fonte</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          ${(cat.items || [])
            .map(
              (item) => `
            <tr>
              <td>
                <strong>${escapeHtml(item.name)}</strong><br>
                <span style="font-size: 11px; color: #a1a1b2;">${escapeHtml(item.subtitle || "")}</span>
                ${item.reason ? `<br><span style="font-size: 10px; color: #f59e0b;">Motivo: ${escapeHtml(item.reason)}</span>` : ""}
              </td>
              <td><strong>${escapeHtml(item.value)}</strong></td>
              <td style="font-size: 11px; color: #a1a1b2;">${escapeHtml(item.source || "WMI/CIM")}</td>
              <td>
                <span class="${
                  item.status === "CONFIRMADO"
                    ? "status-confirmed"
                    : item.status === "ATENÇÃO"
                    ? "status-attention"
                    : item.status === "INCOMPATÍVEL"
                    ? "status-incompatible"
                    : "status-unverified"
                }">${escapeHtml(item.status || "N/D")}</span>
              </td>
            </tr>
          `
            )
            .join("")}
        </tbody>
      </table>
    `
      )
      .join("")}

    <div class="footer">
      Diagnóstico de Hardware e Firmware — Raul Otimização Performance System.<br>
      Relatório anônimo com dados reais do computador. Omite chaves e números de série por privacidade.
    </div>
  </div>
</body>
</html>`;

    const blob = new Blob([htmlContent], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `relatorio-hardware-bios-${new Date().toISOString().slice(0, 10)}.html`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    if (revokeTimerRef.current) clearTimeout(revokeTimerRef.current);
    revokeTimerRef.current = setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // Imprimir ou Salvar em PDF
  const handlePrintPdf = () => {
    window.print();
  };

  if (!tabReady) {
    return (
      <TabLoading
        fullHeight
        title="Diagnosticando Hardware e BIOS"
        message="Lendo UEFI, Secure Boot, TPM, CPU e memória…"
      />
    );
  }


  if (loading && !data) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center p-12 text-[#A1A1B2] space-y-4">
        <div className="w-10 h-10 rounded-2xl bg-[#7A6CEB]/10 border border-[#7A6CEB]/30 flex items-center justify-center text-[#8B7CFF] animate-spin">
          <RefreshCw size={20} />
        </div>
        <div className="text-center">
          <h2 className="text-base font-bold text-white">Lendo Hardware & BIOS...</h2>
          <p className="text-xs text-[#696979] mt-1 max-w-sm">
            Consultando SMBIOS, barramento PCIe, microcódigo e segurança de firmware deste computador.
          </p>
        </div>
      </div>
    );
  }

  if (!data && !loading) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center p-12 text-[#A1A1B2] space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
          <AlertTriangle size={24} />
        </div>
        <div className="text-center max-w-md">
          <h2 className="text-base font-bold text-white">Falha ao ler Hardware & BIOS</h2>
          <p className="text-xs text-[#A1A1B2] mt-1">
            {error || "Ocorreu um erro ao comunicar com os subsistemas de hardware do Windows."}
          </p>
          <button
            type="button"
            onClick={() => loadDiagnostics(true)}
            className="mt-4 px-4 py-2 bg-[#7A6CEB] hover:bg-[#6857d9] text-white text-xs font-bold rounded-xl transition-all shadow-lg shadow-[#7A6CEB]/25 cursor-pointer"
          >
            Tentar novamente
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="bios-module w-full min-w-0 space-y-4 text-[#F5F5F7] select-none pb-6">
      {/* ====================================================================
          CABEÇALHO DA PÁGINA COM AÇÕES
          ==================================================================== */}
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-[26px] font-black text-white tracking-tight leading-tight">
            Hardware e BIOS
          </h1>
          <p className="text-xs text-[#A1A1B2] mt-0.5 leading-snug">
            Diagnóstico real de hardware, microcódigo e firmware deste computador.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {/* Botão de Atualizar Leitura */}
          <button
            type="button"
            onClick={() => loadDiagnostics(true)}
            disabled={loading}
            className="px-3.5 py-2 rounded-xl bg-[#0e0f14] border border-[#1c1e26] hover:border-[#7A6CEB]/50 hover:bg-[#14151e] text-[#A1A1B2] hover:text-white text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer shadow-md disabled:opacity-50"
            title="Atualizar leituras do sistema"
          >
            <RefreshCw size={13} className={loading ? "animate-spin text-[#8B7CFF]" : ""} />
            <span>{loading ? "Lendo..." : "Atualizar"}</span>
          </button>

          {/* Botão Salvar Relatório */}
          <button
            type="button"
            onClick={() => setIsReportOpen(true)}
            className="px-4 py-2 rounded-xl bg-[#0e0f14] border border-[#232533] hover:border-[#7A6CEB]/60 hover:bg-[#151622] text-white text-xs font-bold flex items-center gap-2 transition-all shadow-lg shadow-black/40 cursor-pointer"
          >
            <FileText size={14} className="text-[#8B7CFF]" />
            <span>Salvar relatório</span>
          </button>
        </div>
      </header>

      {/* ====================================================================
          CARD HERO: RESUMO DO HARDWARE & PONTUAÇÃO HONESTA
          ==================================================================== */}
      <section className="rounded-2xl bg-[#0e0f14] border border-[#1c1e26] p-4.5 sm:p-5 shadow-xl shadow-black/40 relative overflow-hidden">
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1.1fr)] gap-5 items-center">
          {/* Lado Esquerdo: Placa-Mãe, CPU, Vídeo e BIOS */}
          <div className="space-y-3.5">
            <div>
              <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#696979]">
                <Layers size={13} className="text-[#8B7CFF]" />
                <span>PLACA - MÃE</span>
              </div>
              <div className="flex items-center gap-2 flex-wrap mt-0.5">
                <h2 className="text-base sm:text-lg md:text-xl font-black text-white tracking-tight">
                  {summary.motherboard || (loading ? "Identificando placa-mãe..." : "Não foi possível identificar o modelo da placa-mãe.")}
                </h2>
                {!header.boardIdentified && header.boardFailureReason && (
                  <span
                    className="text-[10px] font-semibold text-amber-300 bg-amber-500/10 border border-amber-500/25 px-2 py-0.5 rounded-md"
                    title={header.boardFailureReason}
                  >
                    SMBIOS Omitido
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5 text-xs text-[#A1A1B2] border-t border-[#181922] pt-3">
              <div className="flex items-baseline gap-2 truncate">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#696979] shrink-0">
                  PROCESSADOR
                </span>
                <span className="font-semibold text-white truncate" title={summary.cpu}>
                  {summary.cpu || (loading ? "Identificando CPU..." : "Não detectado")}
                </span>
              </div>

              <div className="flex items-baseline gap-2 truncate">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#696979] shrink-0">
                  VÍDEO
                </span>
                <span className="font-semibold text-white truncate" title={summary.gpu}>
                  {summary.gpu || (loading ? "Identificando GPU..." : "Não detectado")}
                </span>
              </div>

              <div className="flex items-baseline gap-2 truncate">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#696979] shrink-0">
                  BIOS
                </span>
                <span className="font-semibold text-white truncate">
                  {summary.biosVersion
                    ? `${summary.biosVersion}${summary.biosDate && summary.biosDate !== "N/D" ? `, ${summary.biosDate}` : ""}`
                    : (loading ? "Lendo versão..." : "Não detectado")}
                </span>
              </div>

              <div className="flex items-baseline gap-2 truncate">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#696979] shrink-0">
                  BOOT
                </span>
                <span className="font-semibold text-white truncate">
                  {summary.bootMode ? `${summary.bootMode} (64-bit)` : (loading ? "Verificando boot..." : "Não detectado")}
                </span>
              </div>
            </div>
          </div>

          {/* Lado Direito: Pontuação e Segmentos de Diagnóstico */}
          <div className="lg:border-l lg:border-[#181922] lg:pl-6 flex flex-col justify-between space-y-3">
            <div className="flex items-start justify-between">
              <div>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-3xl sm:text-4xl font-black text-white font-mono tracking-tight">
                    {score.confirmed}/{score.total}
                  </span>
                </div>
                <div className="text-[11px] text-[#A1A1B2] mt-0.5">
                  verificações confirmadas
                </div>
              </div>

              <span
                className={`px-3 py-1 rounded-lg text-[10.5px] font-black uppercase tracking-wider border shadow-sm ${
                  score.status === "TUDO OTIMIZADO"
                    ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-400"
                    : score.status === "ATENÇÃO"
                    ? "bg-amber-500/15 border-amber-500/30 text-amber-300"
                    : "bg-violet-500/15 border-violet-500/30 text-[#A78BFA]"
                }`}
              >
                {score.status}
              </span>
            </div>

            {/* Segmented Progress Bar */}
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center gap-1 w-full">
                {Array.from({ length: score.total || 12 }).map((_, idx) => {
                  const isConfirmed = idx < score.confirmed;
                  const isAttention = idx >= score.confirmed && idx < (score.confirmed + score.attention);
                  return (
                    <div
                      key={idx}
                      className={`h-2 flex-1 rounded-full transition-all duration-300 ${
                        isConfirmed
                          ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.35)]"
                          : isAttention
                          ? "bg-amber-400"
                          : "bg-[#232533]"
                      }`}
                    />
                  );
                })}
              </div>

              {/* Legenda Auxiliar */}
              <div className="flex items-center gap-3 text-[10.5px] text-[#696979] font-medium pt-0.5 flex-wrap">
                <span className="flex items-center gap-1.5 text-[#A1A1B2]">
                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                  Confirmadas {score.confirmed}
                </span>
                {score.attention > 0 && (
                  <span className="flex items-center gap-1.5 text-amber-300">
                    <span className="w-2 h-2 rounded-full bg-amber-400" />
                    Atenção {score.attention}
                  </span>
                )}
                {score.unverified > 0 && (
                  <span className="flex items-center gap-1.5 text-[#696979]">
                    <span className="w-2 h-2 rounded-full bg-[#404354]" />
                    Não verificáveis {score.unverified}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ====================================================================
          BANNER DE STATUS DA BIOS
          ==================================================================== */}
      <section
        className={`rounded-2xl border p-4 flex items-center gap-3.5 shadow-lg transition-all ${
          score.status === "TUDO OTIMIZADO"
            ? "bg-[#0b1411] border-emerald-500/30 text-emerald-100 shadow-emerald-950/15"
            : score.status === "ATENÇÃO"
            ? "bg-[#17130a] border-amber-500/30 text-amber-100 shadow-amber-950/15"
            : "bg-[#12111d] border-violet-500/25 text-violet-100 shadow-purple-950/15"
        }`}
      >
        <div
          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
            score.status === "TUDO OTIMIZADO"
              ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-400"
              : score.status === "ATENÇÃO"
              ? "bg-amber-500/15 border-amber-500/30 text-amber-400"
              : "bg-violet-500/15 border-violet-500/30 text-[#8B7CFF]"
          }`}
        >
          {score.status === "TUDO OTIMIZADO" ? (
            <CheckCircle2 size={18} />
          ) : score.status === "ATENÇÃO" ? (
            <AlertTriangle size={18} />
          ) : (
            <Info size={18} />
          )}
        </div>

        <div className="min-w-0">
          <h3 className="text-xs sm:text-sm font-bold text-white leading-tight">
            {score.bannerTitle}
          </h3>
          <p className="text-[11px] sm:text-xs text-[#A1A1B2] mt-0.5 leading-snug">
            {score.bannerText}
          </p>
        </div>
      </section>

      {/* ====================================================================
          CATEGORIAS DE DIAGNÓSTICO (TABELAS DE RESULTADOS)
          ==================================================================== */}
      <div className="space-y-4">
        {categories.map((cat) => {
          const CatIcon = CATEGORY_ICONS[cat.id] || Info;

          return (
            <section key={cat.id} className="space-y-1.5">
              {/* Título da Categoria com Ícone */}
              <div className="flex items-center gap-2 px-1 text-[10px] font-bold uppercase tracking-wider text-[#696979]">
                <CatIcon size={12} className="text-[#8B7CFF]" />
                <span>{cat.label}</span>
              </div>

              {/* Tabela de Itens em Card */}
              <div className="rounded-2xl bg-[#0e0f14] border border-[#1c1e26] divide-y divide-[#161720] overflow-hidden shadow-lg shadow-black/20">
                {(cat.items || []).map((item) => {
                  const ItemIcon = ITEM_ICONS[item.id] || Info;

                  return (
                    <div
                      key={item.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedItem({ ...item, categoryLabel: cat.label })}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setSelectedItem({ ...item, categoryLabel: cat.label });
                        }
                      }}
                      className="group flex flex-col sm:flex-row sm:items-center justify-between p-3.5 sm:px-4 sm:py-3.5 hover:bg-[#14151e]/80 transition-colors cursor-pointer gap-2"
                    >
                      {/* Lado Esquerdo: Ícone, Título e Subtítulo */}
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div className="w-8 h-8 rounded-xl bg-[#14151e] border border-[#232533] flex items-center justify-center text-[#8B7CFF] shrink-0 group-hover:scale-105 transition-transform">
                          <ItemIcon size={15} />
                        </div>

                        <div className="min-w-0">
                          <h4 className="text-xs sm:text-sm font-bold text-white group-hover:text-purple-200 transition-colors leading-tight truncate">
                            {item.name}
                          </h4>
                          {item.subtitle && (
                            <p className="text-[11px] text-[#A1A1B2] mt-0.5 leading-tight truncate">
                              {item.subtitle}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Lado Direito: Valor Reportado e Status Pill */}
                      <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pl-11 sm:pl-0">
                        <span className="text-xs sm:text-sm font-semibold text-white font-mono text-right truncate">
                          {item.value}
                        </span>

                        {item.status && (
                          <span
                            className={`px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider border shrink-0 ${
                              item.status === "CONFIRMADO"
                                ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-400"
                                : item.status === "ATENÇÃO"
                                ? "bg-amber-500/15 border-amber-500/30 text-amber-300"
                                : item.status === "INCOMPATÍVEL"
                                ? "bg-rose-500/15 border-rose-500/30 text-rose-300"
                                : item.status === "NÃO VERIFICÁVEL"
                                ? "bg-zinc-800/80 border-zinc-700/60 text-zinc-400"
                                : "bg-red-500/15 border-red-500/30 text-red-300"
                            }`}
                          >
                            {item.status}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      {/* ====================================================================
          MODAL INTERATIVO DE DETALHES DO ITEM (RENDERIZADO VIA PORTAL)
          ==================================================================== */}
      {typeof document !== "undefined" &&
        selectedItem &&
        createPortal(
          <div
            key={selectedItem.id}
            className="fixed inset-0 z-[9999] flex items-center justify-center p-4 sm:p-6 bg-black/80 modal-backdrop animate-fade-in"
            onClick={() => setSelectedItem(null)}
          >
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-label={selectedItem.name}
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-lg rounded-2xl bg-[#111219] border border-[#232533] shadow-2xl shadow-black/90 overflow-hidden flex flex-col max-h-[85vh] relative"
                >
                  {/* Header do Modal */}
                  <div className="p-4 sm:p-5 border-b border-[#1c1e26] flex items-center justify-between bg-[#14151e]/60 shrink-0">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#8B7CFF] bg-[#7A6CEB]/15 px-2.5 py-0.5 rounded-md border border-[#7A6CEB]/30 shrink-0">
                        {selectedItem.categoryLabel}
                      </span>
                      <h3 className="text-base font-bold text-white truncate">
                        {selectedItem.name}
                      </h3>
                    </div>

                    <button
                      type="button"
                      onClick={() => setSelectedItem(null)}
                      aria-label="Fechar detalhes do diagnóstico"
                      className="w-7 h-7 rounded-lg bg-[#1c1e28] hover:bg-[#282a3a] text-[#A1A1B2] hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                    >
                      <X size={15} />
                    </button>
                  </div>

                  {/* Corpo do Modal com Explicação Técnica e Confiabilidade */}
                  <div className="p-5 overflow-y-auto space-y-3.5 text-xs flex-1">
                    {/* Valor Lido e Status de Confiabilidade */}
                    <div className="p-3.5 rounded-xl bg-[#0e0f14] border border-[#1c1e26] space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#A1A1B2] font-medium">Valor detectado:</span>
                        <span className="font-mono font-bold text-white text-sm text-right">
                          {selectedItem.value}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#1a1b24] text-[11px]">
                        <span className="text-[#696979]">Confiabilidade da Leitura:</span>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${
                            selectedItem.status === "CONFIRMADO"
                              ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-400"
                              : selectedItem.status === "ATENÇÃO"
                              ? "bg-amber-500/15 border-amber-500/30 text-amber-300"
                              : selectedItem.status === "INCOMPATÍVEL"
                              ? "bg-rose-500/15 border-rose-500/30 text-rose-300"
                              : selectedItem.status === "NÃO VERIFICÁVEL"
                              ? "bg-zinc-800 border-zinc-700 text-zinc-400"
                              : "bg-red-500/15 border-red-500/30 text-red-300"
                          }`}
                        >
                          {selectedItem.status}
                        </span>
                      </div>
                    </div>

                    {/* Motivo de Limitação / Falha quando aplicável */}
                    {selectedItem.reason && (
                      <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 space-y-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1">
                          <AlertTriangle size={12} />
                          Limitação de Verificação
                        </span>
                        <p className="text-amber-200/90 leading-relaxed text-[11.5px]">
                          {selectedItem.reason}
                        </p>
                      </div>
                    )}

                    {/* 1. O que foi detectado */}
                    {selectedItem.details?.detected && (
                      <div className="space-y-1">
                        <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#8B7CFF]">
                          O que foi detectado
                        </span>
                        <p className="text-[#A1A1B2] leading-relaxed">
                          {selectedItem.details.detected}
                        </p>
                      </div>
                    )}

                    {/* 2. O que significa */}
                    {selectedItem.details?.meaning && (
                      <div className="space-y-1">
                        <span className="text-[10.5px] font-bold uppercase tracking-wider text-white">
                          O que significa
                        </span>
                        <p className="text-[#A1A1B2] leading-relaxed">
                          {selectedItem.details.meaning}
                        </p>
                      </div>
                    )}

                    {/* 3. Por que importa */}
                    {selectedItem.details?.whyItMatters && (
                      <div className="space-y-1">
                        <span className="text-[10.5px] font-bold uppercase tracking-wider text-emerald-400">
                          Por que importa
                        </span>
                        <p className="text-[#A1A1B2] leading-relaxed">
                          {selectedItem.details.whyItMatters}
                        </p>
                      </div>
                    )}

                    {/* 4. Impacto Potencial */}
                    {selectedItem.details?.potentialImpact && (
                      <div className="space-y-1">
                        <span className="text-[10.5px] font-bold uppercase tracking-wider text-amber-400">
                          Impacto potencial
                        </span>
                        <p className="text-[#A1A1B2] leading-relaxed">
                          {selectedItem.details.potentialImpact}
                        </p>
                      </div>
                    )}

                    {/* 5. Próximo Passo */}
                    {selectedItem.details?.nextStep && (
                      <div className="space-y-1 p-3 rounded-xl bg-[#141520] border border-[#23253a]">
                        <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#A69BF3] flex items-center gap-1.5">
                          <Sparkles size={11} className="text-amber-400" />
                          Próximo passo recomendado
                        </span>
                        <p className="text-white font-medium leading-relaxed mt-0.5">
                          {selectedItem.details.nextStep}
                        </p>
                      </div>
                    )}

                    {/* 6. Fonte da Informação */}
                    {(selectedItem.source || selectedItem.details?.howObtained) && (
                      <div className="pt-2 border-t border-[#1c1e26] text-[10px] text-[#696979] flex items-center justify-between">
                        <span>Fonte: {selectedItem.source || selectedItem.details.howObtained}</span>
                        <span>{data.collectedAt || "Raul Otimização"}</span>
                      </div>
                    )}
                  </div>

                  {/* Footer do Modal */}
                  <div className="p-3.5 border-t border-[#1c1e26] bg-[#14151e]/60 flex justify-end shrink-0">
                    <button
                      type="button"
                      onClick={() => setSelectedItem(null)}
                      className="px-4 py-1.5 rounded-xl bg-[#1f202e] hover:bg-[#2a2c3f] text-white text-xs font-semibold transition-colors cursor-pointer"
                    >
                      Entendi
                    </button>
                  </div>
                </div>
              </div>,
          document.body
        )}

      {/* ====================================================================
          MODAL DE RELATÓRIO E EXPORTAÇÃO (RENDERIZADO VIA PORTAL)
          ==================================================================== */}
      {typeof document !== "undefined" &&
        isReportOpen &&
        createPortal(
          <div
            key="bios-report-modal"
            className="fixed inset-0 z-[9999] flex items-center justify-center p-4 sm:p-6 bg-black/80 modal-backdrop animate-fade-in"
            onClick={() => setIsReportOpen(false)}
          >
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-label="Exportar Relatório do Diagnóstico"
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-xl rounded-2xl bg-[#111219] border border-[#232533] shadow-2xl shadow-black/90 overflow-hidden flex flex-col max-h-[85vh] relative"
                >
                  {/* Header do Modal */}
                  <div className="p-4 sm:p-5 border-b border-[#1c1e26] flex items-center justify-between bg-[#14151e]/60 shrink-0">
                    <div className="flex items-center gap-2">
                      <FileText size={16} className="text-[#8B7CFF]" />
                      <h3 className="text-base font-bold text-white">
                        Exportar Relatório do Diagnóstico
                      </h3>
                    </div>

                    <button
                      type="button"
                      onClick={() => setIsReportOpen(false)}
                      aria-label="Fechar relatório do diagnóstico"
                      className="w-7 h-7 rounded-lg bg-[#1c1e28] hover:bg-[#282a3a] text-[#A1A1B2] hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                    >
                      <X size={15} />
                    </button>
                  </div>

                  {/* Pré-visualização do Relatório */}
                  <div className="p-5 overflow-y-auto space-y-4 text-xs flex-1">
                    <div className="p-4 rounded-xl bg-[#0e0f14] border border-[#1c1e26] space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#8B7CFF]">
                          HARDWARE ANALISADO
                        </span>
                        <span className="text-[10px] font-mono text-[#696979]">
                          {data.collectedAt || new Date().toLocaleDateString("pt-BR")}
                        </span>
                      </div>

                      <div className="text-sm font-bold text-white">
                        {summary.motherboard || "Placa-mãe não detectada"}
                      </div>

                      <div className="text-[#A1A1B2] space-y-0.5 text-[11.5px]">
                        <div>• <strong>CPU:</strong> {summary.cpu || "Não detectado"}</div>
                        <div>• <strong>GPU:</strong> {summary.gpu || "Não detectado"}</div>
                        <div>• <strong>BIOS:</strong> {summary.biosVersion ? `${summary.biosVersion}${summary.biosDate ? `, ${summary.biosDate}` : ""}` : "Não detectado"}</div>
                        <div>• <strong>RAM:</strong> {summary.ramTotalGB ? `${summary.ramTotalGB} GB @ ${summary.ramSpeedMTs || "Não detectado"} MT/s` : "Não detectado"} ({summary.bootMode || "Não detectado"})</div>
                      </div>
                    </div>

                    <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-between">
                      <div>
                        <span className="text-xs font-bold text-white">Pontuação Global de Confiabilidade:</span>
                        <p className="text-[11px] text-emerald-300 mt-0.5">
                          {score.confirmed} de {score.total} leituras confirmadas ({score.unverified} não verificáveis)
                        </p>
                      </div>
                      <span className="text-2xl font-black font-mono text-emerald-400">
                        {score.confirmed}/{score.total}
                      </span>
                    </div>

                    {/* Nota de Privacidade */}
                    <div className="p-3 rounded-xl bg-[#141520] border border-[#23253a] text-[11px] text-[#A1A1B2] space-y-1">
                      <span className="font-bold text-white flex items-center gap-1.5">
                        <ShieldCheck size={13} className="text-[#8B7CFF]" />
                        Privacidade e Dados Reais
                      </span>
                      <p>
                        Este relatório reflete exclusivamente o hardware físico e firmware da máquina analisada, omitindo números de série de componentes para privacidade ao compartilhar.
                      </p>
                    </div>
                  </div>

                  {/* Botões de Ação para Exportação */}
                  <div className="p-4 border-t border-[#1c1e26] bg-[#14151e]/60 flex flex-col sm:flex-row sm:items-center justify-end gap-2.5 shrink-0">
                    <button
                      type="button"
                      onClick={handleExportHtml}
                      className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#5B4EB5] to-[#7A6CEB] hover:from-[#6d5dfc] hover:to-[#8B7CFF] text-white text-xs font-bold flex items-center justify-center gap-2 shadow-lg shadow-purple-950/60 transition-all cursor-pointer"
                    >
                      <Download size={13} />
                      <span>Baixar Arquivo HTML</span>
                    </button>

                    <button
                      type="button"
                      onClick={handlePrintPdf}
                      className="px-4 py-2 rounded-xl bg-[#1c1e28] hover:bg-[#282a3a] text-white text-xs font-semibold flex items-center justify-center gap-2 border border-[#2e3042] transition-colors cursor-pointer"
                    >
                      <Printer size={13} />
                      <span>Imprimir / Salvar em PDF</span>
                    </button>
                  </div>
                </div>
              </div>,
          document.body
        )}
    </div>
  );
}
