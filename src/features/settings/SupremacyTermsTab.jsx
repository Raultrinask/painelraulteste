import React, { useEffect, useState } from "react";
import {
  FileText, ListFilter, RefreshCw, MessageSquare, ExternalLink, Globe, Handshake, Gauge,
  Undo2, ShieldCheck, CloudDownload, Sparkles,
} from "lucide-react";
import { BRANDING } from "../../config/branding.js";
import { CONFIG } from "../../config/links.js";
import { openExternalUrl } from "../../lib/openExternal.js";
import { RaulLogo } from "../../components/RaulLogo.jsx";
import { notesToItems } from "../../lib/releaseNotes.js";
import supremacyBanner from "../../assets/supremacy-partner.webp";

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

const FEEDBACK_URL = CONFIG?.FEEDBACK_DISCORD_URL || CONFIG?.DISCORD_URL;
const SUPREMACY_SITE = CONFIG?.SUPREMACY?.WEBSITE || "https://supremacyhub.site/";
const SUPREMACY_DISCORD = CONFIG?.SUPREMACY?.DISCORD;

const card = "rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border-color)]";
const primaryBtn =
  "px-4 py-2 rounded-xl bg-[var(--solid,var(--text-primary))] text-[var(--on-solid,var(--app-background))] text-xs font-bold flex items-center gap-2 cursor-pointer hover:opacity-90 transition-opacity whitespace-nowrap";
const ghostBtn =
  "px-3.5 py-2 rounded-xl bg-[var(--card-background)] border border-[var(--border-color)] text-xs font-semibold text-[var(--text-primary)] flex items-center gap-2 cursor-pointer hover:bg-[var(--surface-hover)] transition-colors whitespace-nowrap";

export function SupremacyTab() {
  return (
    <div className="space-y-4">
      {/* Feedback: vai direto para o Discord do Raul */}
      <div className={`${card} p-5 flex flex-col sm:flex-row sm:items-center gap-4`}>
        <div className="w-11 h-11 rounded-xl bg-[var(--card-background)] border border-[var(--border-color)] flex items-center justify-center text-[var(--text-primary)] shrink-0">
          <MessageSquare size={18} />
        </div>
        <div className="flex-1 min-w-0 space-y-1">
          <h3 className="text-sm font-bold text-[var(--text-primary)]">Mande seu feedback</h3>
          <p className="text-[11.5px] text-[var(--text-secondary)] leading-relaxed">
            Achou um bug, sentiu diferença no FPS ou tem uma ideia? Conta no canal de feedbacks do meu Discord.
            Cada mensagem ajuda a decidir o que entra na próxima versão.
          </p>
        </div>
        <button type="button" onClick={() => openExternalUrl(FEEDBACK_URL)} className={`${primaryBtn} shrink-0 self-start sm:self-center`}>
          <MessageSquare size={14} />
          <span>Abrir canal de feedbacks</span>
          <ExternalLink size={12} />
        </button>
      </div>

      {/* Parceria Supremacy */}
      <div className={`${card} sponsor-card group overflow-hidden`}>
        <div className="relative h-28 overflow-hidden">
          <img
            src={supremacyBanner}
            alt="Arte da Supremacy"
            className="sponsor-art w-full h-full object-cover object-[center_28%] transition-transform duration-700 group-hover:scale-[1.03]"
          />
          <div
            className="absolute inset-0"
            style={{ background: "linear-gradient(0deg, var(--surface-secondary) 0%, transparent 70%)" }}
          />
        </div>
        <div className="p-5 pt-3 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              <Handshake size={12} />
              Patrocinador oficial
            </span>
            <h3 className="text-sm font-bold text-[var(--text-primary)]">Supremacy</h3>
            <p className="text-[11.5px] text-[var(--text-secondary)] leading-relaxed max-w-lg">
              Comunidade parceira que apoia o Raul Otimização, com bots, hospedagem de baixa latência e benefícios para quem participa.
            </p>
          </div>
          <span className="text-[9.5px] font-mono uppercase tracking-widest text-[var(--text-muted)] px-2 py-0.5 rounded border border-[var(--border-color)] shrink-0">
            Publicidade
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => openExternalUrl(SUPREMACY_SITE)} className={ghostBtn}>
            <Globe size={13} />
            <span>supremacyhub.site</span>
            <ExternalLink size={11} className="text-[var(--text-muted)]" />
          </button>
          {SUPREMACY_DISCORD && (
            <button type="button" onClick={() => openExternalUrl(SUPREMACY_DISCORD)} className={ghostBtn}>
              <MessageSquare size={13} />
              <span>Discord da Supremacy</span>
              <ExternalLink size={11} className="text-[var(--text-muted)]" />
            </button>
          )}
        </div>
        </div>
      </div>
    </div>
  );
}

// Lê as notas da versão instalada direto das releases do GitHub.
function useReleaseNotes() {
  const [info, setInfo] = useState({ loading: true, notes: null, latest: null, updateAvailable: false });
  useEffect(() => {
    let alive = true;
    if (!window.api?.invoke) {
      setInfo({ loading: false, notes: null, latest: null, updateAvailable: false });
      return undefined;
    }
    window.api
      .invoke("panel-update:check")
      .then((res) => {
        if (!alive) return;
        setInfo({
          loading: false,
          notes: res?.ok ? res.currentNotes : null,
          latest: res?.ok ? res.latest : null,
          updateAvailable: Boolean(res?.ok && res.updateAvailable),
        });
      })
      .catch(() => alive && setInfo({ loading: false, notes: null, latest: null, updateAvailable: false }));
    return () => {
      alive = false;
    };
  }, []);
  return info;
}

const PRINCIPLES = [
  { icon: Gauge, title: "Zero placebo", text: "Só entra ajuste com efeito que dá para medir no seu PC." },
  { icon: Undo2, title: "Tudo tem volta", text: "Backup antes de mexer e reversão de cada alteração." },
  { icon: ShieldCheck, title: "Seguro em jogos", text: "Nada que mexa em anti-cheat como Vanguard, EAC ou BattlEye." },
];

export function AboutTab({ onOpenUpdates }) {
  const { loading, notes, latest, updateAvailable } = useReleaseNotes();
  const items = notesToItems(notes);

  return (
    <div className="space-y-4">
      {/* Cabeçalho */}
      <div className={`${card} p-6 flex flex-col sm:flex-row sm:items-center gap-5`}>
        <RaulLogo size={64} />
        <div className="flex-1 min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-lg font-black text-[var(--text-primary)] tracking-tight">{BRANDING.name}</h3>
            <span className="px-2.5 py-0.5 rounded-full border border-[var(--border-color)] text-[var(--text-secondary)] font-mono text-[11px] font-bold">
              v{BRANDING.version}
            </span>
          </div>
          <p className="text-[12px] text-[var(--text-secondary)] leading-relaxed max-w-md">
            Feito pelo Raul para deixar o Windows leve e o jogo liso, com testes da própria comunidade a cada versão.
          </p>
          <div className="flex flex-wrap gap-2 pt-1.5">
            <button type="button" onClick={() => openExternalUrl(CONFIG?.DISCORD_URL)} className={primaryBtn}>
              <MessageSquare size={13} />
              <span>Entrar no Discord</span>
            </button>
            <button type="button" onClick={onOpenUpdates} className={ghostBtn}>
              <CloudDownload size={13} />
              <span>{updateAvailable && latest ? `Atualizar para v${latest.version}` : "Procurar atualização"}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Princípios */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {PRINCIPLES.map(({ icon: Icon, title, text }) => (
          <div key={title} className={`${card} p-4 space-y-1.5`}>
            <Icon size={16} className="text-[var(--text-primary)]" />
            <h4 className="text-xs font-bold text-[var(--text-primary)]">{title}</h4>
            <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">{text}</p>
          </div>
        ))}
      </div>

      {/* Novidades da versão instalada */}
      <div className={`${card} p-5 space-y-3`}>
        <div className="flex items-center justify-between gap-3">
          <h4 className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-2">
            <Sparkles size={14} />
            <span>Novidades da v{BRANDING.version}</span>
          </h4>
          <button
            type="button"
            onClick={() => openExternalUrl(CONFIG?.RELEASES_URL)}
            className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center gap-1 cursor-pointer"
          >
            Todas as versões <ExternalLink size={11} />
          </button>
        </div>
        {loading ? (
          <p className="text-[11px] text-[var(--text-muted)] flex items-center gap-2">
            <RefreshCw size={12} className="animate-spin" /> Buscando as notas desta versão...
          </p>
        ) : items.length ? (
          <ul className="space-y-1.5">
            {items.map((it, i) => (
              <li key={i} className="text-[11.5px] text-[var(--text-secondary)] leading-relaxed flex gap-2">
                <span className="mt-[7px] w-1 h-1 rounded-full bg-[var(--text-muted)] shrink-0" />
                <span>{it}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[11px] text-[var(--text-muted)]">
            As notas desta versão aparecem aqui quando ela estiver publicada no GitHub.
          </p>
        )}
      </div>

      <p className="text-center text-[10.5px] text-[var(--text-muted)]">{BRANDING.copyright} · Windows 10 e 11 (64-bit)</p>
    </div>
  );
}
