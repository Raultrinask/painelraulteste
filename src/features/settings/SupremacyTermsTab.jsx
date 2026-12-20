import React from "react";
import { FileText, ListFilter, RefreshCw, Sparkles, MessageSquare, ExternalLink } from "lucide-react";
import { useUnlockStore } from "../../store/unlockStore.js";
import { BRANDING } from "../../config/branding.js";

export function TermsTab({ termsDoc, termsHistory }) {
  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
          <FileText size={16} className="text-[var(--accent-primary)]" />
          <span>Termos de Uso e Política de Privacidade</span>
        </h3>
        <p className="text-xs text-[var(--text-secondary)] mt-0.5">
          Histórico de aceites gravados localmente com hash SHA-256.
        </p>
      </div>

      <div className="rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border-color)] p-4 space-y-3">
        <h4 className="text-xs font-bold text-[var(--text-primary)] uppercase tracking-wider">Histórico de Aceites</h4>
        {termsHistory.length === 0 ? (
          <p className="text-xs text-[var(--text-secondary)]">Nenhum aceite registrado ainda.</p>
        ) : (
          <div className="space-y-2">
            {termsHistory.map((rec) => (
              <div
                key={rec.id}
                className="p-3 rounded-xl bg-[var(--card-background)] border border-[var(--border-color)] space-y-1"
              >
                <div className="flex items-center justify-between text-xs">
                  <strong className="text-[var(--text-primary)]">
                    Termos {rec.termsVersion} (Painel v{rec.appVersion})
                  </strong>
                  <span className="text-emerald-400 font-semibold text-[11px]">Aceite Confirmado</span>
                </div>
                <span className="text-[10.5px] text-[var(--text-secondary)] block">
                  Registrado em: {new Date(rec.timestamp).toLocaleString("pt-BR")} · Usuário: {rec.user}@{rec.machine}
                </span>
                <span className="text-[10px] text-[var(--text-muted)] font-mono block">SHA-256: {rec.termsHash}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border-color)] p-4 max-h-56 overflow-y-auto font-mono text-[11px] text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed">
        {termsDoc?.fullText || "Carregando termos..."}
      </div>
    </div>
  );
}

export function AuditTab({ auditLogs, isLoadingLogs, onRefresh }) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
            <ListFilter size={16} className="text-[var(--accent-primary)]" />
            <span>Logs de Auditoria do Sistema</span>
          </h3>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Eventos registrados com status 1 (sucesso), 0 (falha) e — (aviso).
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={isLoadingLogs}
          className="px-3 py-1.5 rounded-xl bg-[var(--surface-secondary)] hover:bg-[var(--surface-hover)] border border-[var(--border-color)] text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
        >
          <RefreshCw size={12} className={isLoadingLogs ? "animate-spin text-[var(--accent-primary)]" : "text-[var(--accent-primary)]"} />
          <span>Atualizar</span>
        </button>
      </div>

      <div className="rounded-2xl border border-[var(--border-color)] overflow-hidden bg-[var(--surface-secondary)] max-h-72 overflow-y-auto">
        {auditLogs.length === 0 ? (
          <div className="p-6 text-center text-[var(--text-secondary)]">Nenhum registro de auditoria arquivado.</div>
        ) : (
          <div className="divide-y divide-[var(--border-color)] font-mono text-[11px]">
            {auditLogs.map((lg, idx) => (
              <div key={idx} className="p-3 flex items-center justify-between gap-3">
                <div className="space-y-0.5 min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[var(--text-primary)] font-bold">{lg.type || "AUDIT"}</span>
                    <span className="text-[var(--text-muted)]">[{lg.target || "N/A"}]</span>
                    <span
                      className={`text-[10px] px-1.5 rounded font-semibold ${
                        String(lg.status) === "1"
                          ? "bg-emerald-500/15 text-emerald-400"
                          : String(lg.status) === "0"
                            ? "bg-rose-500/15 text-rose-400"
                            : "bg-slate-500/15 text-[var(--text-secondary)]"
                      }`}
                    >
                      Status: {lg.status}
                    </span>
                  </div>
                  <p className="text-[10.5px] text-[var(--text-secondary)] truncate">
                    {lg.message || "Operação executada"}
                  </p>
                </div>
                <span className="text-[10px] text-[var(--text-muted)] shrink-0">
                  {new Date(lg.timestamp).toLocaleTimeString("pt-BR")}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function SupremacyTab() {
  const isUnlocked = useUnlockStore((s) => s.isUnlocked);
  const status = useUnlockStore((s) => s.status);
  const openDiscord = useUnlockStore((s) => s.openDiscord);
  const recheckStatus = useUnlockStore((s) => s.recheckStatus);

  return (
    <div className="space-y-5">
      <div className="p-5 rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border-color)] flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="space-y-1 text-center sm:text-left">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[var(--accent-bg-subtle)] border border-[var(--accent-primary)]/30 text-[var(--accent-primary)] text-[10px] font-bold uppercase">
            <Sparkles size={11} />
            <span>Parceria Oficial Supremacy x Raul Otimização</span>
          </div>
          <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center justify-center sm:justify-start gap-2">
            <span>Feedback da comunidade</span>
            {isUnlocked ? (
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 text-[10px] font-bold">
                VERIFICADO
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-400 border border-amber-500/30 text-[10px] font-bold">
                {status}
              </span>
            )}
          </h3>
          <p className="text-[11px] text-[var(--text-secondary)]">
            As abas de RAM e BIOS estão disponíveis para todos. Se quiser, envie feedback pelo canal{" "}
            <strong className="text-[var(--text-primary)]">#feedback-raul</strong>.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => recheckStatus()}
            className="px-3 py-2 rounded-xl bg-[var(--card-background)] border border-[var(--border-color)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
          >
            Sincronizar
          </button>
          <button
            type="button"
            onClick={openDiscord}
            className="px-3.5 py-2 rounded-xl bg-[#5865F2] hover:bg-[#4752c4] text-white text-xs font-semibold flex items-center gap-2 cursor-pointer"
          >
            <MessageSquare size={14} />
            <span>Abrir Discord Supremacy</span>
            <ExternalLink size={12} />
          </button>
        </div>
      </div>
    </div>
  );
}

export function AboutTab() {
  return (
    <div className="space-y-4">
      <div className="p-6 rounded-3xl bg-[var(--surface-secondary)] border border-[var(--border-color)] space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-[var(--text-primary)]">{BRANDING.name}</h3>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">{BRANDING.description}</p>
          </div>
          <span className="px-3 py-1 rounded-full bg-[var(--accent-bg-subtle)] border border-[var(--accent-primary)]/40 text-[var(--accent-primary)] font-mono text-xs font-bold">
            v{BRANDING.version}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 text-[11px]">
          <div className="p-2.5 rounded-xl bg-[var(--card-background)] border border-[var(--border-color)]">
            <span className="text-[var(--text-muted)] block text-[10px]">Arquitetura</span>
            <strong className="text-[var(--text-primary)]">Windows 64-bit</strong>
          </div>
          <div className="p-2.5 rounded-xl bg-[var(--card-background)] border border-[var(--border-color)]">
            <span className="text-[var(--text-muted)] block text-[10px]">Framework</span>
            <strong className="text-[var(--text-primary)]">Electron + React</strong>
          </div>
          <div className="p-2.5 rounded-xl bg-[var(--card-background)] border border-[var(--border-color)]">
            <span className="text-[var(--text-muted)] block text-[10px]">Licença</span>
            <strong className="text-emerald-400">Ed25519 Verificado</strong>
          </div>
          <div className="p-2.5 rounded-xl bg-[var(--card-background)] border border-[var(--border-color)]">
            <span className="text-[var(--text-muted)] block text-[10px]">Idioma</span>
            <strong className="text-[var(--text-primary)]">Português (BR)</strong>
          </div>
        </div>
      </div>
    </div>
  );
}
