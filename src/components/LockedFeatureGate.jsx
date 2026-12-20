// ============================================================
// RAUL OTIMIZAÇÃO x SUPREMACY — CENTRAL DE DESBLOQUEIO COMUNITÁRIO
// src/components/LockedFeatureGate.jsx
// ============================================================

import React, { useState, useEffect, useRef } from "react";
import {
  Lock,
  CheckCircle2,
  AlertTriangle,
  Clock,
  ExternalLink,
  Send,
  RefreshCw,
  ArrowRight,
  ShieldCheck,
  MessageSquare,
  Check,
  ChevronLeft,
} from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { useUnlockStore } from "../store/unlockStore.js";
import { useAuthStore } from "../store/authStore.js";
import supremacyBanner from "../assets/supremacy-partner.webp";

export default function LockedFeatureGate({
  featureName = "Funcionalidade Protegida",
  featureDescription = "Acesso exclusivo liberado gratuitamente através da comunidade Supremacy.",
  onUnlocked = () => {},
}) {
  const {
    isUnlocked,
    status,
    isSubmitting,
    currentRequest,
    config,
    stats,
    loadStatus,
    openDiscord,
    submitFeedback,
    recheckStatus,
  } = useUnlockStore(
    useShallow((s) => ({
      isUnlocked: s.isUnlocked,
      status: s.status,
      isSubmitting: s.isSubmitting,
      currentRequest: s.currentRequest,
      config: s.config,
      stats: s.stats,
      loadStatus: s.loadStatus,
      openDiscord: s.openDiscord,
      submitFeedback: s.submitFeedback,
      recheckStatus: s.recheckStatus,
    }))
  );
  const authUser = useAuthStore((s) => s.user);

  const [viewMode, setViewMode] = useState("instructions");
  const [discordTag, setDiscordTag] = useState(() => (authUser?.provider === "discord" ? authUser.name : ""));
  const [messageLink, setMessageLink] = useState("");
  const [feedbackType, setFeedbackType] = useState("neutro");
  const [comment, setComment] = useState("");
  const [formError, setFormError] = useState("");
  const [recheckFeedback, setRecheckFeedback] = useState("");
  const feedbackTimerRef = useRef(null);

  useEffect(() => {
    loadStatus(true);
    return () => {
      if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    };
  }, [loadStatus]);

  useEffect(() => {
    if (isUnlocked) onUnlocked();
  }, [isUnlocked, onUnlocked]);

  useEffect(() => {
    if (currentRequest) {
      if (currentRequest.discordTag) setDiscordTag(currentRequest.discordTag);
      if (currentRequest.messageLink) setMessageLink(currentRequest.messageLink);
      if (currentRequest.feedbackType) setFeedbackType(currentRequest.feedbackType);
      if (currentRequest.comment) setComment(currentRequest.comment);
    }
  }, [currentRequest]);

  const handleSubmit = async (e) => {
    e?.preventDefault();
    setFormError("");

    if (!discordTag.trim() || discordTag.trim().length < 2) {
      setFormError("Informe seu usuário do Discord (ex: usuario ou @usuario).");
      return;
    }

    if (!messageLink.trim() || messageLink.trim().length < 4) {
      setFormError("Informe o link ou ID da mensagem que você enviou no canal de feedback.");
      return;
    }

    const res = await submitFeedback({
      discordTag: discordTag.trim(),
      messageLink: messageLink.trim(),
      feedbackType,
      comment: comment.trim(),
    });

    if (res?.ok) {
      setViewMode("instructions");
    } else {
      setFormError(res?.error || "Erro ao registrar envio. Verifique suas informações.");
    }
  };

  const handleManualCheck = async () => {
    setRecheckFeedback("Sincronizando com o site...");
    try {
      await useAuthStore.getState().refreshPermissions();
    } catch (_) {}
    const res = await recheckStatus();
    if (res?.isUnlocked) {
      setRecheckFeedback("Desbloqueado com sucesso!");
    } else if (res?.status === "REJEITADO") {
      setRecheckFeedback("Solicitação rejeitada.");
    } else {
      setRecheckFeedback("Ainda aguardando liberação no site ou Discord.");
    }
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = setTimeout(() => setRecheckFeedback(""), 3500);
  };

  if (isUnlocked || status === "APROVADO") {
    return (
      <div className="min-h-[75vh] flex items-center justify-center p-4">
        <div className="max-w-md w-full rounded-2xl bg-[var(--card-background)] border border-[var(--border-color)] p-6 text-center shadow-xl">
          <div className="w-12 h-12 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 mx-auto flex items-center justify-center mb-4">
            <CheckCircle2 size={24} />
          </div>

          <span className="inline-block text-[10px] font-mono font-bold uppercase tracking-wider text-emerald-400 bg-emerald-500/10 border border-emerald-500/25 px-2.5 py-0.5 rounded-md mb-2">
            Acesso Liberado
          </span>

          <h2 className="text-base font-bold text-[var(--text-primary)] mb-1.5">Desbloqueio Concluído</h2>

          <p className="text-xs text-[var(--text-secondary)] leading-relaxed mb-5">
            As abas <strong className="text-[var(--text-primary)]">Memória RAM</strong> e{" "}
            <strong className="text-[var(--text-primary)]">Hardware e BIOS</strong> estão liberadas para este computador
            pela parceria <strong className="text-[var(--text-primary)]">Raul Otimização x Supremacy</strong>.
          </p>

          <div className="p-3 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border-color)] text-left space-y-1.5 mb-5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[var(--text-muted)]">Licença:</span>
              <span className="font-semibold text-emerald-400 flex items-center gap-1">
                <Check size={12} /> Assinada (Ed25519)
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--text-muted)]">Recursos liberados:</span>
              <span className="font-semibold text-[var(--text-primary)]">RAM + Hardware/BIOS</span>
            </div>
            {currentRequest?.discordTag && (
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-muted)]">Discord vinculado:</span>
                <span className="font-mono text-[var(--accent-primary)]">{currentRequest.discordTag}</span>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onUnlocked}
            className="w-full py-2.5 px-4 rounded-xl bg-[var(--accent-primary)] hover:opacity-90 text-white font-semibold text-xs transition-opacity cursor-pointer"
          >
            Acessar {featureName}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[75vh] flex items-center justify-center p-4 select-none">
      <div className="w-full max-w-2xl rounded-2xl bg-[var(--card-background)] border border-[var(--border-color)] shadow-xl overflow-hidden">
        <div className="p-5 border-b border-[var(--border-color)] bg-[var(--surface-secondary)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--accent-primary)] bg-[var(--accent-bg-subtle)] border border-[var(--accent-primary)]/25 px-2 py-0.5 rounded">
                Parceria Oficial
              </span>
              <span className="text-[10px] font-semibold text-[var(--text-muted)]">
                Supremacy x Raul Otimização
              </span>
            </div>

            <div className="flex items-center gap-2 pt-0.5">
              <div className="w-7 h-7 rounded-lg bg-amber-500/10 border border-amber-500/25 flex items-center justify-center text-amber-400 shrink-0">
                <Lock size={14} />
              </div>
              <h1 className="text-base font-bold text-[var(--text-primary)]">{featureName}</h1>
              <span className="text-[10px] px-2 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20 font-semibold">
                Bloqueado
              </span>
            </div>

            <p className="text-xs text-[var(--text-secondary)] max-w-lg leading-relaxed pt-0.5">
              {featureDescription} Desbloqueio gratuito mediante envio de feedback verificado na comunidade Supremacy.
            </p>
          </div>

          <div className="shrink-0 flex items-center justify-start sm:justify-end">
            <img
              src={supremacyBanner}
              alt="Supremacy"
              className="h-10 w-auto object-contain rounded-md border border-[var(--border-color)] bg-black/40 px-2 py-1"
            />
          </div>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="p-3 rounded-xl border bg-[var(--surface-secondary)] border-[var(--border-color)]">
              <div className="flex items-center gap-2 mb-1">
                <span className="w-5 h-5 rounded bg-[var(--card-background)] text-[var(--text-primary)] text-[10px] font-mono font-bold flex items-center justify-center">
                  1
                </span>
                <span className="text-xs font-semibold text-[var(--text-primary)]">Entrar no Discord</span>
              </div>
              <p className="text-[11px] text-[var(--text-muted)] leading-tight">Servidor oficial da Supremacy.</p>
            </div>

            <div className="p-3 rounded-xl border bg-[var(--surface-secondary)] border-[var(--border-color)]">
              <div className="flex items-center gap-2 mb-1">
                <span className="w-5 h-5 rounded bg-[var(--card-background)] text-[var(--text-primary)] text-[10px] font-mono font-bold flex items-center justify-center">
                  2
                </span>
                <span className="text-xs font-semibold text-[var(--text-primary)]">Enviar Feedback</span>
              </div>
              <p className="text-[11px] text-[var(--text-muted)] leading-tight">No canal #{config.feedbackChannel || "feedback-raul"}.</p>
            </div>

            <div className="p-3 rounded-xl border bg-[var(--surface-secondary)] border-[var(--border-color)]">
              <div className="flex items-center gap-2 mb-1">
                <span className="w-5 h-5 rounded bg-[var(--card-background)] text-[var(--text-primary)] text-[10px] font-mono font-bold flex items-center justify-center">
                  3
                </span>
                <span className="text-xs font-semibold text-[var(--text-primary)]">Validação</span>
              </div>
              <p className="text-[11px] text-[var(--text-muted)] leading-tight">Servidor valida e libera.</p>
            </div>
          </div>

          {status === "REJEITADO" && (
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-400 space-y-1.5 text-xs">
              <div className="flex items-center gap-2 font-semibold">
                <AlertTriangle size={15} className="shrink-0" />
                <span>Solicitação Não Aprovada</span>
              </div>
              <p className="leading-relaxed">
                Motivo: <strong>{currentRequest?.rejectionReason || "Critérios não atendidos."}</strong>
              </p>
            </div>
          )}

          {status === "VALIDANDO" && viewMode !== "form" && (
            <div className="p-4 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border-color)] space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Clock size={15} className="text-amber-400 animate-spin" />
                  <span className="text-xs font-bold text-[var(--text-primary)]">Solicitação em Análise</span>
                </div>
                <span className="text-[10px] font-mono uppercase font-bold px-2 py-0.5 rounded bg-amber-500/15 text-amber-400 border border-amber-500/25">
                  Pendente
                </span>
              </div>

              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                Seu feedback foi recebido e aguarda conferência no canal #{config.feedbackChannel || "feedback-raul"}.
              </p>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleManualCheck}
                  className="px-3 py-1.5 rounded-lg bg-[var(--card-background)] border border-[var(--border-color)] text-[var(--text-primary)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw size={12} className={recheckFeedback ? "animate-spin" : ""} />
                  <span>Verificar Status</span>
                </button>

                <button
                  type="button"
                  onClick={() => setViewMode("form")}
                  className="px-3 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs cursor-pointer"
                >
                  Editar Dados
                </button>

                {recheckFeedback && <span className="text-xs text-amber-400 italic">{recheckFeedback}</span>}
              </div>
            </div>
          )}

          {viewMode === "instructions" && status !== "VALIDANDO" && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border-color)] flex items-start gap-3">
                <ShieldCheck size={16} className="text-[var(--accent-primary)] shrink-0 mt-0.5" />
                <div className="space-y-1 text-xs">
                  <h4 className="font-semibold text-[var(--text-primary)]">Critério de Participação Comunitária</h4>
                  <p className="text-[var(--text-secondary)] leading-relaxed">
                    Publique seu feedback sincero no canal #{config.feedbackChannel || "feedback-raul"}. Após validação,
                    as abas <strong>Memória RAM</strong> e <strong>Hardware e BIOS</strong> são liberadas.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={openDiscord}
                  className="py-2.5 px-4 rounded-xl bg-[#5865F2] hover:bg-[#4752c4] text-white font-semibold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-sm"
                >
                  <MessageSquare size={14} />
                  <span>Entrar no Discord Supremacy</span>
                  <ExternalLink size={12} className="opacity-70" />
                </button>

                <button
                  type="button"
                  onClick={() => setViewMode("form")}
                  className="py-2.5 px-4 rounded-xl bg-[var(--accent-primary)] hover:opacity-90 text-white font-semibold text-xs flex items-center justify-center gap-2 transition-opacity cursor-pointer shadow-sm"
                >
                  <span>Já enviei meu feedback</span>
                  <ArrowRight size={14} />
                </button>
              </div>
            </div>
          )}

          {viewMode === "form" && (
            <form onSubmit={handleSubmit} className="space-y-3 pt-1">
              <div className="flex items-center justify-between pb-2 border-b border-[var(--border-color)]">
                <span className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                  <Send size={13} className="text-[var(--accent-primary)]" />
                  <span>Dados para Validação</span>
                </span>
                <button
                  type="button"
                  onClick={() => setViewMode("instructions")}
                  className="text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-1 cursor-pointer"
                >
                  <ChevronLeft size={13} />
                  <span>Voltar</span>
                </button>
              </div>

              {formError && (
                <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/25 text-rose-400 text-xs flex items-center gap-2">
                  <AlertTriangle size={14} className="shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-[var(--text-secondary)] block">Seu Usuário Discord:</label>
                  <input
                    type="text"
                    required
                    placeholder="ex: usuario ou @usuario"
                    value={discordTag}
                    onChange={(e) => setDiscordTag(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border-color)] text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-[var(--text-secondary)] block">Tipo de Feedback:</label>
                  <select
                    value={feedbackType}
                    onChange={(e) => setFeedbackType(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border-color)] text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                  >
                    <option value="positivo">Elogio / Positivo</option>
                    <option value="neutro">Neutro / Comentário Geral</option>
                    <option value="sugestao">Sugestão / Crítica Construtiva</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-[var(--text-secondary)] block">
                  Link ou ID da Mensagem no #{config.feedbackChannel || "feedback-raul"}:
                </label>
                <input
                  type="text"
                  required
                  placeholder="https://discord.com/channels/... ou ID da mensagem"
                  value={messageLink}
                  onChange={(e) => setMessageLink(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border-color)] text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-[var(--text-secondary)] block">
                  Resumo do comentário (Opcional):
                </label>
                <input
                  type="text"
                  placeholder="Breve resumo..."
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border-color)] text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setViewMode("instructions")}
                  className="px-3.5 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  Cancelar
                </button>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2 rounded-xl bg-[var(--accent-primary)] hover:opacity-90 disabled:opacity-50 text-white font-semibold text-xs flex items-center gap-1.5 transition-opacity cursor-pointer"
                >
                  {isSubmitting ? <RefreshCw size={13} className="animate-spin" /> : <Send size={13} />}
                  <span>{isSubmitting ? "Enviando..." : "Enviar para Validação"}</span>
                </button>
              </div>
            </form>
          )}

          <div className="pt-3 border-t border-[var(--border-color)] flex flex-col sm:flex-row items-center justify-between text-[11px] text-[var(--text-muted)] gap-2">
            <span>Licença verificada via assinatura Ed25519 • Funciona offline após aprovada.</span>
            <div className="flex items-center gap-3">
              <span>{stats.unlockedCount || 0} validações locais</span>
              <button
                type="button"
                onClick={openDiscord}
                className="text-[var(--accent-primary)] hover:underline flex items-center gap-1 cursor-pointer"
              >
                <span>Discord</span>
                <ExternalLink size={10} />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
