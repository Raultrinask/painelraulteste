import { panelRead, dropRead, peekPanelRead } from "../lib/panelReads.mjs";
import ModalPortal from "../components/ModalPortal.jsx";
import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  PackageCheck,
  Download,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  ShieldCheck,
  CheckSquare,
  Square,
  ExternalLink,
  Sparkles,
  Layers,
  Monitor,
  Activity,
  HardDrive,
  Info,
  Check,
  X
} from "lucide-react";
import BRANDING from "../config/branding";
import TabLoading from "../components/TabLoading.jsx";
import { useTabReady } from "../hooks/useTabReady.js";

const DEFAULT_COMPONENTS = [
  {
    id: "vc_redist_x64",
    name: "Visual C++ Redistributable 2015-2022 (x64)",
    vendor: "Microsoft Corporation",
    category: "Runtimes Essenciais",
    description: "Bibliotecas de tempo de execução em 64 bits necessárias para quase todos os jogos modernos, anti-cheats e softwares do Windows.",
    badge: "Recomendado",
    recommended: true,
    estimatedSize: "24 MB",
    isInstalled: false,
  },
  {
    id: "vc_redist_x86",
    name: "Visual C++ Redistributable 2015-2022 (x86)",
    vendor: "Microsoft Corporation",
    category: "Runtimes Essenciais",
    description: "Bibliotecas de tempo de execução em 32 bits necessárias para jogos clássicos, launchers (Steam/Epic/Battle.net) e utilitários de sistema.",
    badge: "Recomendado",
    recommended: true,
    estimatedSize: "13 MB",
    isInstalled: false,
  },
  {
    id: "directx",
    name: "DirectX End-User Runtimes (Legacy DLLs)",
    vendor: "Microsoft Corporation",
    category: "Gaming & Gráficos",
    description: "Instala as bibliotecas legadas essenciais do DirectX (D3DX9, D3DX10, D3DX11 e XInput). Corrige o erro clássico 'd3dx9_43.dll não encontrado'.",
    badge: "Essencial para Jogos",
    recommended: true,
    estimatedSize: "95 MB",
    isInstalled: false,
  },
  {
    id: "dotnet8",
    name: "Microsoft .NET Desktop Runtime 8.0 (x64)",
    vendor: "Microsoft Corporation",
    category: "Runtimes Modernos",
    description: "Ambiente oficial de execução para aplicativos modernos de desktop, utilitários gamers e mods de jogos que utilizam .NET 8.",
    badge: "Recomendado",
    recommended: true,
    estimatedSize: "55 MB",
    isInstalled: false,
  },
  {
    id: "webview2",
    name: "Microsoft Edge WebView2 Runtime",
    vendor: "Microsoft Corporation",
    category: "Plataforma & Web",
    description: "Controlador Chromium incorporado utilizado para renderizar interfaces ricas em launchers modernos (Discord, Riot Client, Xbox App).",
    badge: "Opcional",
    recommended: false,
    estimatedSize: "2 MB (Bootstrapper)",
    isInstalled: false,
  },
  {
    id: "openal",
    name: "OpenAL 1.1 Audio Runtime",
    vendor: "Creative Technology / OpenAL",
    category: "Áudio & 3D",
    description: "Biblioteca padrão de áudio posicional 3D para jogos clássicos e emuladores. Corrige problemas de ausência de som ou 'OpenAL32.dll'.",
    badge: "Jogos Clássicos",
    recommended: false,
    estimatedSize: "1 MB",
    isInstalled: false,
  },
];

export default function WindowsComponents() {
  const cachedComponents = peekPanelRead("components:list");
  const [components, setComponents] = useState(() => (Array.isArray(cachedComponents?.components) && cachedComponents.components.length ? cachedComponents.components : DEFAULT_COMPONENTS));
  const [isLoading, setIsLoading] = useState(() => !(Array.isArray(cachedComponents?.components) && cachedComponents.components.length));
  const [isInstalling, setIsInstalling] = useState(false);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [installProgress, setInstallProgress] = useState({});
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [actionAlert, setActionAlert] = useState(null);
  const alertTimerRef = useRef(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (alertTimerRef.current) clearTimeout(alertTimerRef.current);
    };
  }, []);

  // Carrega lista de componentes do backend
  const fetchComponents = useCallback(async (force=true) => {
    if (!window.api?.invoke) {
      if (isMountedRef.current) setIsLoading(false);
      return;
    }
    const known = !force && Boolean(peekPanelRead("components:list"));
    if (isMountedRef.current) setIsLoading(!known);
    try {
      const res = await panelRead("components:list", undefined, force);
      if (!res?.ok) throw Error(res?.error || "Falha ao consultar os componentes.");
      if (!isMountedRef.current) return;
      if (res?.ok && Array.isArray(res.components)) {
        setComponents(res.components);
        // Seleciona automaticamente os que são recomendados e NÃO estão instalados
        const autoSelected = new Set(
          res.components
            .filter((c) => c.recommended && !c.isInstalled)
            .map((c) => c.id)
        );
        setSelectedIds(autoSelected);
      }
    } catch (err) {
      console.error("[WindowsComponents] Erro ao carregar componentes:", err);
      if (!isMountedRef.current) return;
      const isIpcBlocked = String(err?.message || "").includes("components:list");
      setActionAlert({
        type: "error",
        title: isIpcBlocked ? "Atualização de Processo Pendente" : "Falha na Verificação",
        message: isIpcBlocked
          ? "O canal IPC 'components:list' requer que a aplicação seja reiniciada para atualizar o processo principal do Electron. Se estiver usando o painel em desenvolvimento ou instalou uma nova versão, feche e reabra o aplicativo."
          : String(err?.message || err),
      });
    } finally {
      if (isMountedRef.current) setIsLoading(false);
    }
  }, []);

  const { ready: tabReady } = useTabReady("components", () => fetchComponents(false));

  // Listener para eventos de progresso de instalação
  useEffect(() => {
    if (!window.api?.on) return;
    const unsubscribe = window.api.on("components:progress", (data) => {
      if (data?.componentId) {
        setInstallProgress((prev) => ({
          ...prev,
          [data.componentId]: {
            stage: data.stage,
            percent: data.percent,
            message: data.message,
          },
        }));
      }
    });
    return () => {
      if (typeof unsubscribe === "function") unsubscribe();
    };
  }, []);

  // Alterna seleção individual
  const toggleSelect = (id) => {
    if (isInstalling) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Selecionar todos os recomendados não instalados
  const selectRecommended = () => {
    if (isInstalling) return;
    const next = new Set(
      components.filter((c) => c.recommended && !c.isInstalled).map((c) => c.id)
    );
    setSelectedIds(next);
  };

  // Selecionar todos os não instalados
  const selectAllMissing = () => {
    if (isInstalling) return;
    const next = new Set(components.filter((c) => !c.isInstalled).map((c) => c.id));
    setSelectedIds(next);
  };

  // Desmarcar todos
  const clearSelection = () => {
    if (isInstalling) return;
    setSelectedIds(new Set());
  };

  // Executa instalação dos componentes selecionados
  const handleInstallSelected = async () => {
    setShowConfirmModal(false);
    if (selectedIds.size === 0 || !window.api) return;

    setIsInstalling(true);
    setInstallProgress({});
    setActionAlert(null);

    const idsToInstall = Array.from(selectedIds);

    try {
      const res = await window.api.invoke("components:install", {
        componentIds: idsToInstall,
      });
      dropRead("components:list");

      if (Array.isArray(res?.components)) setComponents(res.components);
      if (Array.isArray(res?.results)) setSelectedIds(new Set(res.results.filter(r => !r.ok).map(r => r.id)));
      if (res?.ok) {
        setActionAlert({
          type: "success",
          title: "Instalação Concluída",
          message: "Todos os componentes selecionados foram instalados com sucesso no Windows.",
        });
        // Remove da seleção os que foram instalados
        setSelectedIds(new Set());
      } else {
        throw new Error(res?.error || "Ocorreram falhas durante a instalação.");
      }
    } catch (err) {
      setActionAlert({
        type: "error",
        title: "Erro na Instalação",
        message: String(err?.message || err),
      });
    } finally {
      if (isMountedRef.current) setIsInstalling(false);
      if (alertTimerRef.current) clearTimeout(alertTimerRef.current);
      alertTimerRef.current = setTimeout(() => {
        if (isMountedRef.current) setActionAlert(null);
      }, 8000);
      fetchComponents();
    }
  };

  const installedCount = useMemo(
    () => components.filter((c) => c.isInstalled).length,
    [components]
  );
  const missingCount = components.length - installedCount;
  // O catálogo padrão diz "não instalado" em tudo: só aparece depois da leitura real.
  const known = components !== DEFAULT_COMPONENTS;

  if (!known && (!tabReady || isLoading)) {
    return (
      <TabLoading
        fullHeight
        heading="Componentes do Windows"
        title="Verificando Runtimes Windows"
        message="Analisando Visual C++, DirectX e .NET instalados…"
      />
    );
  }

  return (
    <div className="windows-components-page mx-auto max-w-7xl px-4 md:px-8 pt-4 pb-28 space-y-6 text-[#F5F5F7] select-none relative animate-fade-in">
      {/* ====================================================================
          A. CABEÇALHO DA PÁGINA (COM ESPAÇAMENTO GENEROSO)
          ==================================================================== */}
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-[#1c1e28]">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl sm:text-[26px] font-black text-white tracking-tight leading-tight">
              Componentes do Windows
            </h1>
            <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-[#7A6CEB]/15 border border-[#7A6CEB]/30 text-[#A78BFA]">
              Runtimes & Gaming
            </span>
          </div>
          <p className="text-xs sm:text-[13px] text-[#A1A1B2] mt-1 leading-relaxed">
            Verifique e instale os pacotes de runtime oficiais da Microsoft e tecnologias essenciais para jogos e softwares.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => fetchComponents(true)}
            disabled={isLoading || isInstalling}
            className="px-4 py-2 rounded-xl bg-[#14151e] hover:bg-[#1a1c28] border border-[#232533] text-xs font-bold text-white flex items-center gap-2 cursor-pointer transition-all active:scale-95 disabled:opacity-50 shadow-md"
          >
            <RefreshCw size={13} className={isLoading ? "animate-spin text-[#8B7CFF]" : "text-[#7A6CEB]"} />
            <span>Verificar Instalações</span>
          </button>
        </div>
      </header>

      {/* ====================================================================
          B. ALERTAS E FEEDBACK
          ==================================================================== */}
      {actionAlert && (
        <div
          className={`p-4 rounded-xl border flex items-start gap-3 transition-all ${
            actionAlert.type === "success"
              ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
              : "bg-rose-500/10 border-rose-500/30 text-rose-300"
          }`}
        >
          {actionAlert.type === "success" ? (
            <CheckCircle2 size={18} className="shrink-0 mt-0.5 text-emerald-400" />
          ) : (
            <AlertCircle size={18} className="shrink-0 mt-0.5 text-rose-400" />
          )}
          <div className="text-xs min-w-0 flex-1">
            <strong className="block font-bold text-sm mb-0.5">{actionAlert.title}</strong>
            <span className="opacity-90 leading-relaxed block">{actionAlert.message}</span>
            {(actionAlert.message?.includes("components:list") || actionAlert.title?.includes("Atualização")) && (
              <div className="mt-2.5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => fetchComponents()}
                  className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/30 text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <RefreshCw size={12} className={isLoading ? "animate-spin" : ""} />
                  <span>Tentar Novamente</span>
                </button>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setActionAlert(null)}
            className="text-white/60 hover:text-white cursor-pointer p-1"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* ====================================================================
          C. STATUS RESUMIDO E CONTROLES DE SELEÇÃO COM DESIGN GAMER
          ==================================================================== */}
      <section className="rounded-2xl bg-[#0c0d12] border border-[#1c1e28] p-5 shadow-xl shadow-black/40">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          {/* Contadores e Selo Microsoft */}
          <div className="flex items-center gap-3 sm:gap-4 flex-wrap">
            <div className="flex items-center gap-2.5 px-3 py-1.5 rounded-xl bg-[#13141c] border border-[#1f212c]">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
              <span className="text-xs text-white font-bold">
                {installedCount} Instalados
              </span>
            </div>

            <div className="flex items-center gap-2.5 px-3 py-1.5 rounded-xl bg-[#13141c] border border-[#1f212c]">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
              <span className="text-xs text-[#A1A1B2] font-semibold">
                {missingCount} Pendentes
              </span>
            </div>

            <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#13141c]/60 border border-[#1f212c] text-xs text-[#7A7A8C]">
              <ShieldCheck size={14} className="text-[#8B7CFF]" />
              <span>Instaladores 100% oficiais Microsoft</span>
            </div>
          </div>

          {/* Botões de Ação com Espaçamento Correto */}
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={selectRecommended}
              disabled={isInstalling}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#1a172b] border border-[#3d3766] text-[#A78BFA] hover:bg-[#25203d] transition-colors cursor-pointer disabled:opacity-40"
            >
              Recomendados
            </button>
            <button
              type="button"
              onClick={selectAllMissing}
              disabled={isInstalling}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#14151e] border border-[#232533] text-[#A1A1B2] hover:text-white transition-colors cursor-pointer disabled:opacity-40"
            >
              Marcar Todos
            </button>
            <button
              type="button"
              onClick={clearSelection}
              disabled={isInstalling || selectedIds.size === 0}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#14151e] border border-[#232533] text-[#696979] hover:text-white transition-colors cursor-pointer disabled:opacity-40"
            >
              Limpar
            </button>
            <button
              type="button"
              onClick={() => setShowConfirmModal(true)}
              disabled={isInstalling || selectedIds.size === 0}
              className="px-4.5 py-2 rounded-xl bg-gradient-to-r from-[#2563eb] to-[#7A6CEB] hover:from-[#1d4ed8] hover:to-[#6d5dfc] text-white text-xs font-bold flex items-center gap-2 shadow-lg shadow-purple-950/40 cursor-pointer disabled:opacity-40 transition-all active:scale-95"
            >
              <Download size={14} className={isInstalling ? "animate-bounce" : ""} />
              <span>
                {isInstalling
                  ? "Instalando..."
                  : `Instalar Selecionados (${selectedIds.size})`}
              </span>
            </button>
          </div>
        </div>
      </section>

      {/* ====================================================================
          D. GRADE DE CARDS DOS COMPONENTES
          ==================================================================== */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {components.map((comp) => {
          const isSelected = selectedIds.has(comp.id);
          const progress = installProgress[comp.id];

          return (
            <div
              key={comp.id}
              onClick={() => !comp.isInstalled && toggleSelect(comp.id)}
              className={`rounded-2xl border p-5 flex flex-col justify-between transition-all duration-200 relative ${
                comp.isInstalled
                  ? "bg-[#0e0f14]/80 border-emerald-500/20"
                  : isSelected
                  ? "bg-[#141324] border-[#7A6CEB]/70 shadow-[0_0_18px_rgba(122,108,235,0.18)] cursor-pointer"
                  : "bg-[#0e0f14] border-[#1c1e26] hover:border-[#2b2d3d] hover:bg-[#12131b] cursor-pointer"
              }`}
            >
              <div>
                {/* Linha Superior: Categoria, Badge e Checkbox */}
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#A1A1B2] bg-[#1a1c28] border border-[#232533] px-2 py-0.5 rounded-md">
                      {comp.category}
                    </span>
                    <span
                      className={`text-[9.5px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                        comp.isInstalled
                          ? "text-emerald-400 bg-emerald-500/10 border-emerald-500/30"
                          : comp.recommended
                          ? "text-[#A78BFA] bg-[#7A6CEB]/15 border-[#7A6CEB]/30"
                          : "text-[#696979] bg-white/[0.04] border-white/10"
                      }`}
                    >
                      {comp.isInstalled ? "INSTALADO" : comp.badge}
                    </span>
                  </div>

                  <div className="shrink-0">
                    {comp.isInstalled ? (
                      <span className="w-6 h-6 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                        <Check size={14} />
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleSelect(comp.id);
                        }}
                        className={`w-6 h-6 rounded-lg flex items-center justify-center transition-colors cursor-pointer border ${
                          isSelected
                            ? "bg-[#7A6CEB] border-[#7A6CEB] text-white"
                            : "bg-[#14151e] border-[#262838] text-transparent hover:border-[#7A6CEB]/60"
                        }`}
                      >
                        <Check size={13} className={isSelected ? "stroke-[3]" : ""} />
                      </button>
                    )}
                  </div>
                </div>

                {/* Nome do Componente e Fornecedor */}
                <h3 className="text-sm font-bold text-white tracking-tight leading-snug">
                  {comp.name}
                </h3>
                <div className="text-[11px] text-[#696979] mt-0.5 flex items-center gap-1.5">
                  <span>{comp.vendor}</span>
                  <span>•</span>
                  <span>{comp.estimatedSize}</span>
                </div>

                {/* Descrição */}
                <p className="text-xs text-[#A1A1B2] mt-2.5 leading-relaxed">
                  {comp.description}
                </p>
              </div>

              {/* Linha Inferior: Versão Detectada / Barra de Progresso */}
              <div className="mt-4 pt-3.5 border-t border-[#181922]">
                {progress ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#A78BFA] font-medium">{progress.message}</span>
                      <span className="font-mono font-bold text-white">{progress.percent}%</span>
                    </div>
                    <div className="h-1.5 w-full bg-[#181a24] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-[#2563eb] to-[#7A6CEB] transition-all duration-300"
                        style={{ width: `${progress.percent}%` }}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#696979]">Status:</span>
                    <span
                      className={`font-mono font-bold ${
                        comp.isInstalled ? "text-emerald-400" : "text-amber-400/90"
                      }`}
                    >
                      {comp.installedVersion}
                    </span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </section>

      {/* ====================================================================
          E. MODAL DE CONFIRMAÇÃO DE INSTALAÇÃO
          ==================================================================== */}
      {showConfirmModal && (
        <ModalPortal>
        <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/80 modal-backdrop animate-fade-in">
          <div className="w-full max-w-md rounded-2xl bg-[#12101E] border border-[#24203D] p-5 sm:p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#7A6CEB]/20 border border-[#7A6CEB]/40 flex items-center justify-center text-[#A78BFA] shrink-0">
                <Download size={20} />
              </div>
              <div>
                <h3 className="text-base font-bold text-white">Confirmar Instalação</h3>
                <p className="text-xs text-[#A1A1B2]">
                  {selectedIds.size} componente(s) serão baixados e instalados.
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-[#08070D] border border-[#1c1e26] p-3 text-xs text-[#A1A1B2] space-y-1.5">
              <p className="text-white font-medium">Os seguintes itens serão configurados:</p>
              <ul className="list-disc pl-4 space-y-1 text-[#A1A1B2]">
                {Array.from(selectedIds).map((id) => {
                  const comp = components.find((c) => c.id === id);
                  return <li key={id}>{comp?.name || id}</li>;
                })}
              </ul>
            </div>

            <div className="text-[11px] text-[#696979] leading-relaxed">
              Os arquivos serão baixados diretamente dos servidores oficiais da Microsoft e executados silenciosamente no Windows sem reinicialização obrigatória.
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#1c1e26]">
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-[#A1A1B2] hover:text-white transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleInstallSelected}
                className="px-5 py-2 rounded-xl bg-gradient-to-r from-[#2563eb] to-[#7A6CEB] hover:from-[#1d4ed8] hover:to-[#6d5dfc] text-white text-xs font-bold flex items-center gap-2 cursor-pointer shadow-md shadow-purple-950/40"
              >
                <Check size={14} />
                <span>Confirmar e Instalar</span>
              </button>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}
    </div>
  );
}
