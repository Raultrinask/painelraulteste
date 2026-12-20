import "./scanActions.css";
import React, { useLayoutEffect, useState } from "react";
import { MARK_HTML, STREAK_HTML, BAR_HTML } from "./raulMark.mjs";

// Telas de carregamento seguidas continuam o mesmo movimento em vez de recomeçar.
let mounted = 0, epoch = 0, lastSeen = -Infinity;
function clock() {
  const now = performance.now();
  if (!mounted && now - lastSeen > 250) epoch = now;
  return Math.round(epoch - now);
}

/**
 * Tela de carregamento com a logo, em CSS puro: só transform e opacity.
 * Proibido usar framer-motion ou backdrop-blur aqui. Os estilos `.rl-*` ficam no
 * index.html, porque a tela de abertura usa os mesmos antes de o painel carregar.
 */
export default function TabLoading({
  title = "Preparando o painel",
  message = "Carregando recursos da aba…",
  compact = false,
  fullHeight = !compact,
  children,
  className = "",
}) {
  const [offset] = useState(clock);
  useLayoutEffect(() => {
    mounted += 1;
    return () => { mounted -= 1; lastSeen = performance.now(); };
  }, []);

  return (
    <div className={fullHeight ? "panel-loading panel-loading-full" : "panel-loading"}>
      <div
        className={`tab-loading-card rl-stage rl-live ${compact ? "rl-compact" : ""} ${className}`}
        style={{ "--rl-t": `${offset}ms` }}
        role="status"
        aria-live="polite"
      >
        <div className="rl-lines" aria-hidden="true"><i /></div>
        <div className="rl-mark" aria-hidden="true" dangerouslySetInnerHTML={{ __html: MARK_HTML + STREAK_HTML }} />
        <div className="rl-copy">
          <h2>{title}</h2>
          <p>{message}</p>
        </div>
        <div className="rl-bar" aria-hidden="true" dangerouslySetInnerHTML={{ __html: BAR_HTML }} />
        {children && <div className="rl-extra">{children}</div>}
      </div>
    </div>
  );
}
