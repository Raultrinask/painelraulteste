import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Compass, Search, Settings, ShieldCheck, SunMoon, Timer, Zap } from "lucide-react";
import { menu } from "../config/menu.mjs";
import { TWEAKS_CATALOG } from "../config/tweaksCatalog.js";

const normalize = (s) =>
  String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

export default function CommandPalette({ isOpen, onClose, onCycleTheme }) {
  const navigate = useNavigate();
  const inputRef = useRef(null);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const items = useMemo(() => {
    const routes = menu.flatMap((group) =>
      group.items.map((item) => ({
        id: "route:" + item.path,
        group: "Páginas",
        title: item.label,
        subtitle: `${group.title} · ${item.subLabel}`,
        icon: Compass,
        run: () => navigate(item.path),
      }))
    );
    const tweaks = TWEAKS_CATALOG.map((tw) => ({
      id: "tweak:" + tw.id,
      group: "Otimizações",
      title: tw.title,
      subtitle: tw.description || tw.impactDesc || tw.category,
      icon: Zap,
      run: () => navigate(`/otimizacao?q=${encodeURIComponent(tw.title)}`),
    }));
    const actions = [
      {
        id: "action:theme",
        group: "Ações rápidas",
        title: "Alternar tema (Claro / Escuro / Windows)",
        subtitle: "Muda imediatamente a aparência do painel",
        icon: SunMoon,
        run: () => onCycleTheme?.(),
      },
      {
        id: "action:settings",
        group: "Ações rápidas",
        title: "Abrir Configurações",
        subtitle: "Tema, animações, backups e auditoria",
        icon: Settings,
        run: () => window.dispatchEvent(new CustomEvent("raul:open-settings")),
      },
      {
        id: "action:benchmark",
        group: "Ações rápidas",
        title: "Abrir Benchmark FPS (Antes / Depois)",
        subtitle: "Comparar capturas reais com PresentMon",
        icon: Timer,
        run: () => navigate("/benchmark"),
      },
      {
        id: "action:recovery",
        group: "Ações rápidas",
        title: "Abrir Central de Recuperação",
        subtitle: "Revisar backups e restaurar alterações",
        icon: ShieldCheck,
        run: () => navigate("/recuperacao"),
      },
    ];
    return [...actions, ...routes, ...tweaks];
  }, [navigate, onCycleTheme]);

  const filtered = useMemo(() => {
    const q = normalize(query.trim());
    if (!q) return items.slice(0, 14);
    return items
      .filter((it) => normalize(`${it.title} ${it.subtitle} ${it.group}`).includes(q))
      .slice(0, 18);
  }, [items, query]);

  useEffect(() => {
    if (!isOpen) return;
    setQuery("");
    setActiveIndex(0);
    const id = setTimeout(() => inputRef.current?.focus(), 20);
    return () => clearTimeout(id);
  }, [isOpen]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!isOpen) return null;

  const runItem = (item) => {
    if (!item) return;
    onClose();
    item.run();
  };

  const handleKeyDown = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (filtered.length ? (prev + 1) % filtered.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (filtered.length ? (prev - 1 + filtered.length) % filtered.length : 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      runItem(filtered[activeIndex]);
    }
  };

  return (
    <div
      className="cmd-backdrop fixed inset-0 z-[9995] flex items-start justify-center bg-black/65 pt-[11vh] px-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Paleta de comandos"
        className="cmd-palette w-full max-w-[580px] overflow-hidden rounded-2xl border border-[var(--border-color)] bg-[var(--modal-background)] text-[var(--text-primary)]"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="cmd-input-row flex items-center gap-3 border-b border-[var(--border-color)] px-4 py-3">
          <Search size={16} className="shrink-0 text-[var(--text-muted)]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar páginas, ajustes ou ações…"
            aria-label="Buscar comandos no painel"
            className="w-full bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
          />
          <kbd className="cmd-kbd">ESC</kbd>
        </div>

        <div className="max-h-[360px] overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--text-muted)]">
              Nenhum resultado para “{query}”.
            </div>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon;
              const active = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => runItem(item)}
                  className={`cmd-row flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors cursor-pointer ${
                    active ? "is-active" : ""
                  }`}
                >
                  <span className="cmd-row-icon flex h-8 w-8 shrink-0 items-center justify-center rounded-lg">
                    <Icon size={15} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-semibold text-[var(--text-primary)]">
                      {item.title}
                    </span>
                    <span className="block truncate text-[11px] text-[var(--text-secondary)]">
                      {item.subtitle}
                    </span>
                  </span>
                  <span className="cmd-row-group text-[10px] font-medium text-[var(--text-muted)] shrink-0">
                    {item.group}
                  </span>
                  <ArrowRight size={13} className="shrink-0 text-[var(--text-muted)]" />
                </button>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--border-color)] bg-[var(--surface-secondary)] px-4 py-2 text-[10.5px] text-[var(--text-muted)]">
          <span>↑↓ navegar · Enter abrir · Esc fechar</span>
          <span>Raul Otimização</span>
        </div>
      </div>
    </div>
  );
}
