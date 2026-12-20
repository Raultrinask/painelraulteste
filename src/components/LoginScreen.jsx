// ============================================================
// RAUL OTIMIZAÇÃO — TELA DE LOGIN OFICIAL (SSO PKCE)
// src/components/LoginScreen.jsx
// ============================================================

import React, { useState } from "react";
import { ShieldCheck, ArrowRight, Globe, ExternalLink, AlertCircle, RefreshCw, X } from "lucide-react";
import RaulLogo from "./RaulLogo.jsx";
import { useAuthStore } from "../store/authStore.js";
import { BRANDING } from "../config/branding.js";

export default function LoginScreen() {
  const loginViaWebsite = useAuthStore((s) => s.loginViaWebsite);
  const cancelWebLogin = useAuthStore((s) => s.cancelWebLogin);
  const loginAsGuest = useAuthStore((s) => s.loginAsGuest);
  const isWaitingWebAuth = useAuthStore((s) => s.isWaitingWebAuth);
  const isLoading = useAuthStore((s) => s.isLoading);
  const error = useAuthStore((s) => s.error);
  const clearError = useAuthStore((s) => s.clearError);
  const pullLatestLogin = useAuthStore((s) => s.pullLatestLogin);

  const [isSyncing, setIsSyncing] = useState(false);

  const handleStartLogin = async () => {
    clearError();
    await loginViaWebsite();
  };

  const handleCancel = async () => {
    await cancelWebLogin();
  };

  const handleSync = async () => {
    if (isSyncing) return;
    setIsSyncing(true);
    try {
      await pullLatestLogin();
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <div className="flex h-full w-full items-center justify-center p-4 bg-[var(--app-background)] text-[var(--text-primary)] select-none">
      <div className="w-full max-w-md rounded-2xl border border-[var(--border-color)] bg-[var(--card-background)] p-6 sm:p-8 shadow-2xl relative overflow-hidden text-left">
        <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-transparent via-[var(--accent-primary)]/70 to-transparent" />

        <div className="flex flex-col items-center text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--border-color)] bg-[var(--surface-secondary)] shadow-sm">
            <RaulLogo size={36} />
          </div>

          <h1 className="mt-4 text-xl sm:text-2xl font-black tracking-tight text-[var(--text-primary)]">
            Entre na sua conta Raul Otimização
          </h1>
          <p className="mt-2 text-xs text-[var(--text-secondary)] leading-relaxed max-w-sm">
            Acesse seu painel, sincronize suas configurações e desbloqueie os benefícios da sua conta.
          </p>
        </div>

        {error && (
          <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-400">
            <AlertCircle size={15} className="shrink-0 mt-0.5" />
            <div className="flex-1 leading-snug">{error}</div>
            <button type="button" onClick={clearError} className="text-rose-400/70 hover:text-rose-300" aria-label="Fechar erro">
              <X size={13} />
            </button>
          </div>
        )}

        {isWaitingWebAuth ? (
          <div className="mt-6 rounded-xl border border-[var(--border-color)] bg-[var(--surface-secondary)] p-5 text-center space-y-4">
            <div className="w-12 h-12 rounded-xl bg-[var(--accent-primary)]/15 border border-[var(--accent-primary)]/30 text-[var(--accent-primary)] flex items-center justify-center mx-auto">
              <RefreshCw className="w-6 h-6 animate-spin" />
            </div>

            <div className="space-y-1">
              <div className="text-sm font-bold text-[var(--text-primary)]">
                Aguardando autenticação no navegador...
              </div>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                Uma aba foi aberta no seu navegador padrão. Conecte sua conta Discord ou Google e clique em{" "}
                <strong className="text-[var(--text-primary)]">Autorizar</strong>.
              </p>
            </div>

            <div className="pt-2 flex flex-col gap-2">
              <button
                type="button"
                onClick={handleSync}
                disabled={isSyncing}
                className="w-full flex items-center justify-center gap-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 active:scale-[0.99] px-3.5 py-2.5 text-xs font-bold text-black transition-all cursor-pointer shadow-sm disabled:opacity-60"
              >
                <RefreshCw size={13} className={isSyncing ? "animate-spin" : ""} />
                <span>{isSyncing ? "Sincronizando..." : "Já autorizou no navegador? Sincronizar Agora"}</span>
              </button>

              <button
                type="button"
                onClick={handleStartLogin}
                className="mono-primary w-full flex items-center justify-center gap-2 rounded-lg bg-[var(--solid)] hover:bg-[var(--accent-hover)] active:scale-[0.99] px-3.5 py-2.5 text-xs font-bold text-[var(--on-solid)] transition-all cursor-pointer"
              >
                <ExternalLink size={13} />
                <span>Abrir navegador novamente</span>
              </button>

              <button
                type="button"
                onClick={handleCancel}
                className="w-full py-2 text-center text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                Cancelar tentativa
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-6 space-y-3">
            <button
              type="button"
              disabled={isLoading}
              onClick={handleStartLogin}
              className="mono-primary group w-full flex items-center justify-between rounded-xl bg-[var(--solid)] hover:bg-[var(--accent-hover)] active:scale-[0.99] px-4 py-3.5 text-left transition-all cursor-pointer text-[var(--on-solid)] disabled:opacity-50"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-current/15 shrink-0">
                  <ExternalLink size={17} className="text-current" />
                </div>
                <div>
                  <div className="text-xs font-bold text-current">
                    Entrar pelo site Raul Otimização
                  </div>
                  <div className="text-[11px] text-current opacity-75">
                    Discord, Google e sincronização automática
                  </div>
                </div>
              </div>
              <ArrowRight size={16} className="text-current opacity-70 group-hover:opacity-100 group-hover:translate-x-0.5 transition-transform" />
            </button>

            <div className="flex items-center gap-3 py-1">
              <div className="h-px flex-1 bg-[var(--border-color)]" />
              <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">ou</span>
              <div className="h-px flex-1 bg-[var(--border-color)]" />
            </div>

            <button
              type="button"
              disabled={isLoading}
              onClick={loginAsGuest}
              className="group w-full flex items-center justify-between rounded-xl border border-[var(--border-color)] bg-[var(--surface-secondary)] hover:bg-[var(--surface-hover)] active:scale-[0.99] px-4 py-3 text-left transition-all cursor-pointer text-[var(--text-primary)] disabled:opacity-50"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--app-background)] border border-[var(--border-color)] text-[var(--text-secondary)] group-hover:text-[var(--text-primary)] shrink-0">
                  <Globe size={16} />
                </div>
                <div>
                  <div className="text-xs font-bold text-[var(--text-primary)]">
                    Continuar como convidado (Modo Offline)
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    Recursos essenciais locais sem sincronização na nuvem
                  </div>
                </div>
              </div>
              <ArrowRight size={15} className="text-[var(--text-muted)] group-hover:text-[var(--text-primary)] group-hover:translate-x-0.5 transition-transform" />
            </button>

            <div className="pt-2 text-center border-t border-[var(--border-color)]">
              <button
                type="button"
                onClick={handleSync}
                disabled={isSyncing}
                className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer py-1.5 px-3 rounded-lg hover:bg-white/5 border border-transparent hover:border-[var(--border-color)] disabled:opacity-60"
              >
                <RefreshCw size={12} className={isSyncing ? "animate-spin" : ""} />
                <span>{isSyncing ? "Sincronizando..." : "Já autorizou no site? Puxar e Sincronizar Login"}</span>
              </button>
            </div>
          </div>
        )}

        <div className="mt-8 pt-4 border-t border-[var(--border-color)] flex items-center justify-between text-[10px] text-[var(--text-secondary)]">
          <div className="flex items-center gap-1.5">
            <ShieldCheck size={13} className="text-[#10B981]" />
            <span>Autenticação autorizada via PKCE</span>
          </div>
          <span className="font-mono">v{BRANDING.version}</span>
        </div>
      </div>
    </div>
  );
}
