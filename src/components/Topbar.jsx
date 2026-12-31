import React, { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { Ticket, CloudDownload, User, ExternalLink, Check, Sun, Moon, Laptop, LogOut, Search, Settings } from "lucide-react";
import { RaulWordmark } from "./RaulLogo.jsx";
import TopNav from "./TopNav.jsx";
import AccountModal from "./AccountModal.jsx";
import CommandPalette from "./CommandPalette.jsx";
import { CONFIG } from "../config/links.js";
import { openExternalUrl } from "../lib/openExternal.js";
import { useThemeStore } from "../lib/theme.js";
import { useAuthStore } from "../store/authStore.js";
import { useEntitlementsStore } from "../store/entitlementsStore.js";
import { useEscapeKey } from "../hooks/useEscapeKey.js";
import RestartAsAdmin from "./RestartAsAdmin.jsx";

function Topbar({ isFirstRun = false, isAuthScreen = false }) {
  const navigate = useNavigate();
  const themeMode = useThemeStore((s) => s.mode);
  const setThemeMode = useThemeStore((s) => s.setTheme);
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const storeIsVip = useEntitlementsStore((s) => s.isVip);
  const storePlan = useEntitlementsStore((s) => s.plan);

  const isVip = Boolean(
    user?.isVip ||
      storeIsVip ||
      (user?.plan && String(user.plan).toUpperCase().includes("VIP")) ||
      (storePlan && String(storePlan).toUpperCase().includes("VIP"))
  );

  const [copied, setCopied] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [elevated, setElevated] = useState(null);
  useEffect(() => {
    if (!profileOpen || !window.api?.invoke) return;
    let live = true;
    window.api.invoke("system:isAdmin")
      .then(res => { if (live && typeof res?.isAdmin === "boolean") setElevated(res.isAdmin); })
      .catch(() => { if (live) setElevated(null); });
    return () => { live = false; };
  }, [profileOpen]);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const profileRef = useRef(null);
  const copyTimerRef = useRef(null);

  useEffect(() => {
    if (isFirstRun || isAuthScreen) return;
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isFirstRun, isAuthScreen]);

  const cycleTheme = () => {
    if (themeMode === "dark") setThemeMode("light");
    else if (themeMode === "light") setThemeMode("system");
    else setThemeMode("dark");
  };

  const getThemeIcon = () => {
    if (themeMode === "light") return <Sun size={13} className="text-amber-500" />;
    if (themeMode === "system") return <Laptop size={13} className="text-blue-400" />;
    return <Moon size={13} className="text-[var(--text-secondary)]" />;
  };

  const getThemeTitle = () => {
    if (themeMode === "light") return "Tema: Claro (Clique para Seguir Sistema)";
    if (themeMode === "system") return "Tema: Seguir Windows (Clique para Escuro)";
    return "Tema: Escuro (Clique para Claro)";
  };

  useEffect(() => {
    function handleClickOutside(event) {
      if (profileRef.current && !profileRef.current.contains(event.target)) {
        setProfileOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEscapeKey(profileOpen, () => setProfileOpen(false));

  const invokeWindowAction = (action) => {
    if (window.electronAPI && typeof window.electronAPI[action] === "function") {
      return window.electronAPI[action]();
    }
    if (window.api && typeof window.api.invoke === "function") {
      return window.api.invoke(`window:${action}`);
    }
    return Promise.resolve();
  };

  const openUrl = openExternalUrl;

  const handleCouponClick = (e) => {
    e.stopPropagation();
    try {
      navigator.clipboard?.writeText?.("RAUL10")?.catch?.(() => {});
    } catch (_) {}
    setCopied(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopied(false), 2400);
    openUrl(CONFIG?.SUPREMACY?.WEBSITE || "https://supremacyhub.site/");
  };

  return (
    <header
      className="top-header relative z-50 h-12 w-full shrink-0 flex items-center justify-between border-b border-[var(--border-color)] bg-[var(--topbar-background)] text-[var(--text-primary)] select-none pr-0"
      aria-label="Barra de título e navegação superior"
      style={{ WebkitAppRegion: "drag" }}
    >
      <div
        className="flex items-center justify-center h-full shrink-0 pl-4 pr-2 no-drag"
        style={{ WebkitAppRegion: "no-drag" }}
      >
        <div
          role="button"
          tabIndex={0}
          onClick={() => {
            if (!isFirstRun && !isAuthScreen) navigate("/");
          }}
          onKeyDown={(e) => {
            if ((e.key === "Enter" || e.key === " ") && !isFirstRun && !isAuthScreen) navigate("/");
          }}
          title={isFirstRun ? "Raul Otimização — Primeira Inicialização" : "Raul Otimização — Ir para Dashboard"}
          aria-label="Raul Otimização"
          className="group flex items-center justify-center h-9 px-2 rounded-xl active:scale-95 transition-all cursor-pointer"
        >
          <RaulWordmark width={78} />
        </div>
      </div>

      {isAuthScreen ? (
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center gap-2 pointer-events-none">
          <span className="text-[11px] font-bold text-[var(--text-muted)] tracking-wider uppercase">
            Raul Otimização — Autenticação de Usuário
          </span>
        </div>
      ) : isFirstRun ? (
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center gap-2 pointer-events-none">
          <span className="text-[11px] font-bold text-[var(--text-muted)] tracking-wider uppercase">
            Raul Otimização — Assistente de Primeira Inicialização
          </span>
        </div>
      ) : (
        <div className="h-full no-drag" style={{ WebkitAppRegion: "no-drag" }}><TopNav /></div>
      )}

      <div className="flex items-center gap-2 no-drag ml-auto" style={{ WebkitAppRegion: "no-drag" }}>
        {!isFirstRun && !isAuthScreen && (
          <>
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              title="Buscar páginas, ajustes ou ações (Ctrl+K)"
              aria-label="Abrir busca rápida do painel"
              className="flex h-7 items-center gap-2 rounded-full border border-[var(--border-color)] bg-[var(--surface-secondary)] px-2.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              <Search size={13} />
              <kbd className="cmd-kbd hidden xl:inline">Ctrl K</kbd>
            </button>
            <div className="relative" ref={profileRef}>
              <button
                type="button"
                onClick={() => setProfileOpen((prev) => !prev)}
                title="Conta do Usuário — Clique para detalhes"
                aria-label="Perfil do Usuário. Plano Atual"
                aria-expanded={profileOpen}
                aria-haspopup="menu"
                className="flex items-center gap-2 rounded-full border border-[var(--border-color)] bg-[var(--surface-secondary)] pl-1 pr-2.5 py-1 hover:border-[var(--accent-primary)] transition-all cursor-pointer"
              >
                <div className="relative flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--card-background)] border border-[var(--border-color)]">
                  <User size={12} className="text-[var(--text-secondary)]" />
                  <span className="absolute -bottom-0.5 -right-0.5 h-1.5 w-1.5 rounded-full border border-[var(--card-background)] bg-emerald-400" />
                </div>

                <span
                  className={`rounded px-1.5 py-0.5 text-[9.5px] font-extrabold uppercase tracking-wider ${
                    isVip
                      ? "bg-amber-500/20 text-amber-400 border border-amber-500/30"
                      : "bg-[var(--app-background)] text-[var(--text-secondary)]"
                  }`}
                >
                  {user?.planSyncError ? "REVALIDAR" : isVip ? "VIP" : "GRÁTIS"}
                </span>
              </button>

              {profileOpen && (
                <div className="absolute right-0 top-full mt-2 w-56 rounded-2xl border border-[var(--border-color)] bg-[var(--card-background)] p-3 shadow-2xl z-50">
                  <div className="flex items-center gap-2.5 pb-2.5 border-b border-[var(--border-color)]">
                    <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--accent-bg-subtle)] text-[var(--accent-primary)]">
                      <User size={16} />
                    </div>
                    <div className="flex flex-col min-w-0">
                      <span className="text-xs font-bold text-[var(--text-primary)] truncate" title={user?.name || "Usuário Raul"}>
                        {user?.name || "Usuário Raul"}
                      </span>
                      <span className="text-[10px] text-emerald-500 font-medium flex items-center gap-1 truncate">
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
                        {isVip
                          ? "Plano VIP Vitalício"
                          : user?.provider === "discord"
                            ? "Conectado via Discord"
                            : user?.provider === "google"
                              ? "Conectado via Google"
                              : user?.provider === "guest"
                                ? "Modo Offline"
                                : "Plano Grátis Ativo"}
                      </span>
                    </div>
                  </div>

                  {elevated !== null && (
                    <div className="mt-2.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                      <strong>{elevated ? "Modo administrador" : "Modo padrão"}</strong>
                      {!elevated && <p>Alguns ajustes exigem permissão do Windows.</p>}
                      {!elevated && <RestartAsAdmin className="mt-1.5" />}
                    </div>
                  )}
                  <div className="mt-2.5 space-y-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        setAccountModalOpen(true);
                      }}
                      className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-[var(--text-primary)] bg-[var(--surface-secondary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
                    >
                      <span className="flex items-center gap-1.5">
                        <User size={13} className="text-[var(--accent-primary)]" />
                        Minha Conta
                      </span>
                      <span className="text-[9px] uppercase px-1 rounded bg-[var(--app-background)] font-bold text-[var(--text-muted)]">
                        {user?.planSyncError ? "REVALIDAR" : isVip ? "VIP" : "GRÁTIS"}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        navigate("/panel-update");
                      }}
                      className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
                    >
                      <span>Atualizar o painel</span>
                      <CloudDownload size={13} className="text-[var(--accent-primary)]" />
                    </button>

                    <button
                      type="button"
                      onClick={handleCouponClick}
                      className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
                      title="Cupom exclusivo: RAUL10 — Clique para copiar e abrir o site"
                    >
                      <span className="flex items-center gap-1.5">
                        {copied ? <Check size={13} className="sem-ok-text" /> : <Ticket size={13} />}
                        {copied ? "Cupom RAUL10 copiado!" : "Cupom 10% OFF · RAUL10"}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        openUrl(CONFIG?.DISCORD_URL || "https://discord.gg/48VVuXwPDn");
                      }}
                      className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
                    >
                      <span>Comunidade Discord</span>
                      <ExternalLink size={13} className="text-[var(--accent-primary)]" />
                    </button>

                    <div className="my-1.5 border-t border-[var(--border-color)]" />

                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        logout();
                      }}
                      className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 transition-colors cursor-pointer"
                    >
                      <span>Sair da conta</span>
                      <LogOut size={13} className="text-rose-400" />
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="h-4 w-px bg-[var(--border-color)]" aria-hidden="true" />

            <button
              type="button"
              onClick={() => navigate("/panel-update")}
              title="Atualizar o painel"
              aria-label="Atualizar o painel"
              className="flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border-color)] bg-[var(--surface-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--accent-primary)] transition-all active:scale-95 cursor-pointer"
            >
              <CloudDownload size={13.5} />
            </button>

            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent("raul:open-settings"))}
              title="Configurações"
              aria-label="Abrir Configurações do Painel"
              className="flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border-color)] bg-[var(--surface-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--accent-primary)] transition-all active:scale-95 cursor-pointer"
            >
              <Settings size={13.5} />
            </button>
          </>
        )}

        <button
          type="button"
          onClick={cycleTheme}
          title={getThemeTitle()}
          aria-label={getThemeTitle()}
          className="flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border-color)] bg-[var(--surface-secondary)] hover:border-[var(--accent-primary)] hover:bg-[var(--surface-hover)] transition-all active:scale-95 cursor-pointer"
        >
          {getThemeIcon()}
        </button>

        <div className="h-4 w-px bg-[var(--border-color)] ml-1" aria-hidden="true" />

        <div className="flex items-stretch h-12" aria-label="Controles da Janela">
          <button
            type="button"
            className="win-caption-btn flex h-12 w-11 items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors text-sm font-medium cursor-pointer"
            aria-label="Minimizar janela"
            title="Minimizar"
            onClick={() => invokeWindowAction("minimize")}
          >
            −
          </button>

          <button
            type="button"
            className="win-caption-btn flex h-12 w-11 items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors text-[11px] cursor-pointer"
            aria-label="Maximizar ou restaurar janela"
            title="Maximizar / Restaurar"
            onClick={() => invokeWindowAction("maximize")}
          >
            □
          </button>

          <button
            type="button"
            className="win-caption-btn sem-win-close flex h-12 w-11 items-center justify-center text-[var(--text-secondary)] transition-colors text-base font-normal cursor-pointer"
            aria-label="Fechar janela"
            title="Fechar"
            onClick={() => invokeWindowAction("close")}
          >
            ×
          </button>
        </div>
      </div>

      {accountModalOpen && (
        <AccountModal isOpen={accountModalOpen} onClose={() => setAccountModalOpen(false)} />
      )}
      {!isFirstRun && !isAuthScreen && (
        <CommandPalette
          isOpen={commandOpen}
          onClose={() => setCommandOpen(false)}
          onCycleTheme={cycleTheme}
        />
      )}
    </header>
  );
}

export default React.memo(Topbar);
