import { prefetchRoute } from "../lib/routeLoaders.js";
import React, { useState, useEffect, useRef, useLayoutEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Activity,
  AppWindow,
  Broom,
  CloudDownload,
  Cpu,
  Database,
  Gamepad2,
  HardDrive,
  Home,
  Layers,
  PackageCheck,
  Pin,
  Settings,
  ShieldCheck,
  Sliders,
  Timer,
  Wifi,
  Wrench,
  Zap,
} from "lucide-react";
import SettingsModal from "./SettingsModal.jsx";
import { BRANDING } from "../config/branding.js";


import { Search, ChevronDown, Star, Monitor, Grid2X2 } from "lucide-react";
import { visibleMenu } from "../config/menu.mjs";
import { useMenu, toggle } from "../store/menuStore.js";
const menuIcons = { Home, Zap, Gamepad2, Wifi, Cpu, Broom, AppWindow, CloudDownload, PackageCheck, Layers, Sliders, HardDrive, Timer, Activity, ShieldCheck, Database, Wrench };
const sectionIcons = { games: Gamepad2, apps: Grid2X2, hardware: Monitor, windows: Wrench };

function Sidebar({ onOpenWizard }) {
  const location = useLocation();
  const navigate = useNavigate();

  const [isPinned, setIsPinned] = useState(() => {
    try {
      return localStorage.getItem("raul_sidebar_pinned") === "true";
    } catch {
      return false;
    }
  });

  const [isHovered, setIsHovered] = useState(false);
  const { prefs, save } = useMenu();
  const [query, setQuery] = useState("");
  const groups = visibleMenu(prefs, query);
  const [activeTooltip, setActiveTooltip] = useState(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);


  const prepareTimer = useRef(null);
  const cancelPrepare = () => clearTimeout(prepareTimer.current);
  useEffect(() => () => clearTimeout(prepareTimer.current), []);
  const prepare = path => {
    cancelPrepare();
    if(path!==location.pathname) prepareTimer.current=setTimeout(()=>prefetchRoute(path),85);
  };
  const navRef = useRef(null);
  const savedScrollTopRef = useRef(0);
  const leaveTimerRef = useRef(null);

  const isExpanded = isPinned || isHovered;

  const handleMouseEnter = () => {
    if (leaveTimerRef.current) {
      clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
    setIsHovered(true);
  };

  const handleMouseLeave = () => {
    if (leaveTimerRef.current) clearTimeout(leaveTimerRef.current);
    leaveTimerRef.current = setTimeout(() => {
      setIsHovered(false);
      if (!isPinned) setQuery("");
      setActiveTooltip(null);
    }, 150);
  };

  const handleNavScroll = (e) => {
    if (e.currentTarget) savedScrollTopRef.current = e.currentTarget.scrollTop;
  };

  useLayoutEffect(() => {
    if (navRef.current && savedScrollTopRef.current > 0) {
      navRef.current.scrollTop = savedScrollTopRef.current;
    }
  }, [isExpanded]);

  const handleTransitionEnd = (e) => {
    if (e.target === e.currentTarget && navRef.current && savedScrollTopRef.current > 0) {
      navRef.current.scrollTop = savedScrollTopRef.current;
    }
  };

  useEffect(() => {
    return () => {
      if (leaveTimerRef.current) clearTimeout(leaveTimerRef.current);
    };
  }, []);

  const togglePin = () => {
    setIsPinned((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("raul_sidebar_pinned", String(next));
      } catch {}
      return next;
    });
  };

  useEffect(() => {
    if (isExpanded) setActiveTooltip(null);
  }, [isExpanded]);

  useEffect(() => {
    const openSettings = () => setIsSettingsOpen(true);
    window.addEventListener("raul:open-settings", openSettings);
    return () => window.removeEventListener("raul:open-settings", openSettings);
  }, []);

  return (
    <>
      <div className="relative shrink-0 h-full max-h-full min-h-0 select-none">
        <div
          className={`shrink-0 h-full select-none ${
            isPinned ? "w-[245px]" : "w-[68px]"
          }`}
        />

        <aside
          onMouseEnter={handleMouseEnter}
          onMouseLeave={handleMouseLeave}
          onTransitionEnd={handleTransitionEnd}
          style={{ contain: "layout style" }}
          className={`sidebar absolute top-0 bottom-0 left-0 z-40 h-full max-h-full min-h-0 select-none flex flex-col border-r border-[var(--border-color)] bg-[var(--sidebar-background)] text-[var(--text-primary)] ${
            isExpanded ? "w-[245px] shadow-md" : "w-[68px] shadow-none"
          }`}
        >
          <div className="sidebar-header shrink-0 h-9 flex items-center justify-between px-3 border-b border-[var(--border-color)] overflow-hidden bg-black/5">
            <span
              className={`text-[9.5px] font-bold uppercase tracking-wider text-[var(--text-muted)] transition-opacity duration-150 ${
                isExpanded ? "opacity-100" : "opacity-0 pointer-events-none w-0"
              }`}
            >
              Navegação
            </span>
            <button
              type="button"
              onClick={togglePin}
              title={isPinned ? "Desafixar barra lateral" : "Fixar barra lateral aberta"}
              aria-label={isPinned ? "Desafixar barra lateral" : "Fixar barra lateral aberta"}
              className={`shrink-0 p-1.5 rounded-md transition-colors cursor-pointer ${
                isPinned
                  ? "text-[var(--accent-primary)] bg-[var(--accent-bg-subtle)] border border-[var(--accent-primary)]/30"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-black/5"
              } ${!isExpanded ? "mx-auto" : ""}`}
            >
              <Pin size={13} className={isPinned ? "rotate-45 text-[var(--accent-primary)]" : ""} />
            </button>
          </div>

          <nav
            ref={navRef}
            onScroll={handleNavScroll}
            className="sidebar-scroll flex-1 min-h-0 overflow-y-auto overflow-x-hidden py-2 px-2.5 space-y-2.5"
            aria-label="Menu principal"
          >
            {isExpanded && <label className="flex items-center gap-2 rounded-xl border border-[var(--border-color)] px-3 py-2">
              <Search size={14} className="shrink-0 text-[var(--text-muted)]" />
              <input aria-label="Buscar ferramentas" value={query} onChange={e => setQuery(e.target.value)}
                onKeyDown={e => { if (e.key === "Escape") setQuery(""); }}
                placeholder="Buscar ferramentas" className="min-w-0 flex-1 bg-transparent text-xs outline-none" />
            </label>}
            {groups.map((group, groupIdx) => (
              <div key={group.id} className="space-y-1">
                {groupIdx > 0 && (
                  <button type="button" aria-label={group.title} aria-expanded={prefs.expanded.includes(group.id)}
                    onClick={() => save({ ...prefs, expanded:toggle(prefs.expanded,group.id) })}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border-t border-[var(--border-color)] px-1 py-3 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--accent-primary)]">
                    {React.createElement(sectionIcons[group.id], {size:16})}
                    {isExpanded && <><span className="flex-1 text-left">{group.title}</span>
                      <ChevronDown size={14} className={prefs.expanded.includes(group.id) ? "rotate-180" : ""} /></>}
                  </button>
                )}
                {query && !group.items.length && <p className="p-2 text-xs">Nenhum resultado.</p>}
                {(groupIdx === 0 || prefs.expanded.includes(group.id)) && group.items.map((item) => {
                  const Icon = menuIcons[item.icon];
                  const isActive = location.pathname === item.path;

                  return (
                    <button
                      key={item.path}
                      type="button"
                      onFocus={() => prepare(item.path)}
                      onBlur={cancelPrepare}
                      onPointerDown={()=>{ cancelPrepare(); void prefetchRoute(item.path); }}
                      onClick={() => { cancelPrepare(); setQuery(""); navigate(item.path); }}
                      onMouseEnter={(e) => {
                        prepare(item.path);
                        if (isExpanded) return;
                        const rect = e.currentTarget.getBoundingClientRect();
                        setActiveTooltip({
                          label: item.label,
                          subLabel: item.subLabel,
                          category: group.title,
                          top: rect.top + rect.height / 2,
                        });
                      }}
                      onMouseLeave={() => {
                        cancelPrepare();
                        if (!isExpanded) setActiveTooltip(null);
                      }}
                      tabIndex={0}
                      aria-label={`${group.title}: ${item.label}`}
                      aria-current={isActive ? "page" : undefined}
                      className={`group relative flex w-full items-center rounded-xl h-[42px] transition-all duration-150 focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] focus-visible:outline-none cursor-pointer ${
                        isExpanded ? "px-3 gap-3 justify-start" : "justify-center px-0"
                      } ${
                        isActive
                          ? "bg-[var(--accent-bg-subtle)] text-[var(--text-primary)] border border-[var(--accent-primary)]/40 shadow-sm"
                          : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] border border-transparent"
                      }`}
                    >
                      {isActive && (
                        <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[3.5px] h-5 bg-[var(--accent-primary)] rounded-r-full" />
                      )}


                      <div
                        className={`flex shrink-0 items-center justify-center transition-colors ${
                          isActive
                            ? "text-[var(--accent-primary)]"
                            : "text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]"
                        }`}
                      >
                        <Icon size={18} strokeWidth={isActive ? 2.2 : 1.9} />
                      </div>

                      <div
                        className={`flex flex-col text-left min-w-0 overflow-hidden transition-[opacity,transform] duration-150 ease-out ${
                          isExpanded
                            ? "opacity-100 translate-x-0 w-[155px]"
                            : "opacity-0 -translate-x-2 pointer-events-none w-0"
                        }`}
                      >
                        <span
                          className={`text-xs font-semibold whitespace-nowrap truncate leading-tight ${
                            isActive
                              ? "text-[var(--text-primary)] font-bold"
                              : "text-[var(--text-primary)]"
                          }`}
                        >
                          {item.label}
                        </span>
                        <span className="text-[10px] text-[var(--text-secondary)] whitespace-nowrap truncate leading-tight mt-0.5">
                          {item.subLabel}
                        </span>
                      </div>

                      {isExpanded && prefs.pinned.includes(item.path) && <Star size={12} className="ml-auto shrink-0 text-amber-300" />}
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>

          <div className="sidebar-footer shrink-0 p-2 border-t border-[var(--border-color)] overflow-hidden space-y-1.5 bg-[var(--sidebar-background)]">
            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              onMouseEnter={(e) => {
                if (!isExpanded) {
                  const rect = e.currentTarget.getBoundingClientRect();
                  setActiveTooltip({
                    label: "Configurações",
                    subLabel: "Preferências & Hardware",
                    category: "SISTEMA",
                    top: rect.top + rect.height / 2,
                  });
                }
              }}
              onMouseLeave={() => {
                if (!isExpanded) setActiveTooltip(null);
              }}
              aria-label="Abrir Configurações do Painel"
              className={`group relative flex w-full items-center rounded-xl h-[40px] transition-all duration-150 focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] focus-visible:outline-none cursor-pointer ${
                isExpanded ? "px-3 gap-3 justify-start" : "justify-center px-0"
              } text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] border border-transparent`}
            >
              <div className="flex shrink-0 items-center justify-center text-[var(--text-secondary)] group-hover:text-[var(--accent-primary)] transition-colors">
                <Settings size={18} strokeWidth={1.9} />
              </div>

              <div
                className={`flex flex-col text-left min-w-0 overflow-hidden transition-[opacity,transform] duration-150 ease-out ${
                  isExpanded
                    ? "opacity-100 translate-x-0 w-[155px]"
                    : "opacity-0 -translate-x-2 pointer-events-none w-0"
                }`}
              >
                <span className="text-xs font-semibold text-[var(--text-primary)] whitespace-nowrap truncate leading-tight">
                  Configurações
                </span>
                <span className="text-[10px] text-[var(--text-secondary)] whitespace-nowrap truncate leading-tight mt-0.5">
                  Preferências & Hardware
                </span>
              </div>
            </button>

            <div
              className={`flex items-center transition-all duration-150 ${
                isExpanded ? "px-2 py-1 justify-between" : "justify-center py-0.5"
              }`}
            >
              <div className="flex items-center gap-2">
                <div className="flex h-5 px-1.5 shrink-0 items-center justify-center rounded-md bg-[var(--surface-secondary)] text-[var(--accent-primary)] border border-[var(--border-color)] font-mono text-[10px] font-bold">
                  v{BRANDING.version || "7.4.0"}
                </div>

                {isExpanded && (
                  <span className="text-[10px] text-[var(--text-secondary)] font-medium flex items-center gap-1.5 whitespace-nowrap">
                    <span className="sem-dot-ok w-1.5 h-1.5 rounded-full" />
                    Sistema Pronto
                  </span>
                )}
              </div>
            </div>
          </div>
        </aside>
      </div>

      {!isExpanded && activeTooltip && (
        <div
          style={{ top: activeTooltip.top }}
          className="fixed left-[74px] -translate-y-1/2 z-[9999] pointer-events-none flex flex-col py-2 px-3.5 rounded-2xl bg-[var(--card-background)] border border-[var(--border-color)] text-[var(--text-primary)] shadow-2xl min-w-[150px] max-w-[240px]"
        >
          <span className="text-[9px] font-bold uppercase tracking-wider text-[var(--accent-primary)]">
            {activeTooltip.category}
          </span>
          <span className="text-xs font-bold text-[var(--text-primary)] mt-0.5">{activeTooltip.label}</span>
          {activeTooltip.subLabel && (
            <span className="text-[10px] text-[var(--text-secondary)] mt-0.5 leading-snug">{activeTooltip.subLabel}</span>
          )}
        </div>
      )}

      {isSettingsOpen && (
        <SettingsModal
          isOpen={isSettingsOpen}
          onClose={() => setIsSettingsOpen(false)}
          isPinned={isPinned}
          onTogglePin={togglePin}
          onOpenWizard={onOpenWizard}
        />
      )}
    </>
  );
}

export default React.memo(Sidebar);
