import React, { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Activity, AppWindow, Broom, ChevronDown, CloudDownload, Cpu, Database, Gamepad2, HardDrive, Layers,
  PackageCheck, ShieldCheck, Sliders, Star, Timer, Video, Wifi, Wrench, Zap,
} from "lucide-react";
import { visibleMenu } from "../config/menu.mjs";
import { useMenu } from "../store/menuStore.js";
import { useEscapeKey } from "../hooks/useEscapeKey.js";
import { prefetchRoute } from "../lib/routeLoaders.js";

const ICONS = { Activity, AppWindow, Broom, CloudDownload, Cpu, Database, Gamepad2, HardDrive, Layers, PackageCheck, ShieldCheck, Sliders, Timer, Video, Wifi, Wrench, Zap };
const SHORT = { main: "Otimizar", games: "Jogos", apps: "Programas", hardware: "Sistema" };

/** Menu do painel, no topo da janela. Respeita a ordem, os favoritos e os itens ocultos das Configurações. */
function TopNav() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const prefs = useMenu(s => s.prefs);
  const [open, setOpen] = useState(null);
  const root = useRef(null);
  const timer = useRef(null);

  const groups = visibleMenu(prefs)
    .map(group => ({ ...group, items: group.items.filter(item => item.path !== "/") }))
    .filter(group => group.items.length);
  // Um favorito aparece em Otimizar, então só o primeiro grupo que tem a página fica marcado.
  const current = groups.find(group => group.items.some(item => item.path === pathname))?.id;

  useEscapeKey(Boolean(open), () => {
    root.current?.querySelector(`[data-group="${open}"]`)?.focus();
    setOpen(null);
  });
  useEffect(() => { setOpen(null); }, [pathname]);
  useEffect(() => {
    if (!open) return;
    const outside = event => { if (!root.current?.contains(event.target)) setOpen(null); };
    document.addEventListener("mousedown", outside);
    return () => document.removeEventListener("mousedown", outside);
  }, [open]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const prepare = path => {
    clearTimeout(timer.current);
    if (path !== pathname) timer.current = setTimeout(() => prefetchRoute(path), 85);
  };
  const go = path => {
    clearTimeout(timer.current);
    setOpen(null);
    navigate(path);
  };
  const leave = event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(null); };

  return (
    <nav ref={root} className="top-nav" aria-label="Menu principal" onBlur={leave}>
      <button type="button" className="top-nav-tab" aria-current={pathname === "/" ? "page" : undefined} onClick={() => go("/")}>Início</button>
      {groups.map(group => (
        <div key={group.id} className="top-nav-group">
          <button type="button" data-group={group.id} className="top-nav-tab" data-current={current === group.id || undefined}
            aria-expanded={open === group.id} aria-controls={`menu-${group.id}`}
            onClick={() => setOpen(open === group.id ? null : group.id)}
            onMouseEnter={() => { if (open) setOpen(group.id); }}>
            {SHORT[group.id]}<ChevronDown size={13} aria-hidden="true" />
          </button>
          {open === group.id && (
            <div id={`menu-${group.id}`} className="top-nav-panel">
              {group.items.map(item => {
                const Icon = ICONS[item.icon];
                return (
                  <button key={item.path} type="button" aria-current={pathname === item.path ? "page" : undefined}
                    onMouseEnter={() => prepare(item.path)} onMouseLeave={() => clearTimeout(timer.current)} onFocus={() => prepare(item.path)}
                    onPointerDown={() => void prefetchRoute(item.path)} onClick={() => go(item.path)}>
                    <Icon size={18} aria-hidden="true" />
                    <span><b>{item.label}</b><small>{item.subLabel}</small></span>
                    {prefs.pinned.includes(item.path) && <Star size={12} aria-label="Favorito" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ))}
    </nav>
  );
}

export default React.memo(TopNav);
