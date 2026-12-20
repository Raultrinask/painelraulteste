import "./scanActions.css";
import React from "react";

/**
 * Tela de carregamento ultra-leve em CSS puro (composited GPU only).
 * Proibido usar framer-motion ou backdrop-blur aqui para manter 60 FPS durante parsing/IPC.
 */
export default function TabLoading({
  title = "Otimizando e preparando painel",
  message = "Carregando recursos da aba…",
  compact = false,
  fullHeight = !compact,
  children,
  className = "",
}) {
  const card = (
    <div
      className={`tab-loading-card relative flex w-full ${
        compact ? "min-h-[200px] max-w-[700px]" : "min-h-[250px] max-w-[760px]"
      } items-center justify-center overflow-hidden rounded-2xl border border-[var(--border-color)] bg-[var(--card-background)] px-6 py-8 ${className}`}
      role="status"
      aria-live="polite"
    >
      <div className="relative z-10 flex flex-col items-center gap-4 text-center">
        <div className="relative h-14 w-14 flex items-center justify-center">
          <div className="tab-loading-ring absolute inset-0 rounded-full border-2 border-[var(--accent-primary)]/20 border-t-[var(--accent-primary)]" />
          <div className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border-color)] bg-[var(--surface-secondary)] text-[var(--accent-primary)]">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z" />
              <path d="m4.5 7.8 7.5 4.4 7.5-4.4M12 12.2V21" />
            </svg>
          </div>
        </div>

        <div>
          <h2 className="text-base font-semibold tracking-tight text-[var(--text-primary)] sm:text-lg">{title}</h2>
          <p className="mt-1 max-w-lg text-xs sm:text-sm text-[var(--text-secondary)]">{message}</p>
        </div>

        <div className="h-1.5 w-48 overflow-hidden rounded-full bg-[var(--surface-secondary)] border border-[var(--border-color)]">
          <div className="tab-loading-bar h-full w-2/5 rounded-full bg-[var(--accent-primary)]" />
        </div>
        {children}
      </div>
    </div>
  );

  return (
    <div className={fullHeight ? "panel-loading panel-loading-full" : "panel-loading"}>
      {card}
    </div>
  );
}
