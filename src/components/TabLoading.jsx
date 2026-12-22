import "./scanActions.css";
import React, { useEffect, useLayoutEffect, useState } from "react";
import { MARK_HTML, STREAK_HTML, BAR_HTML } from "./raulMark.mjs";

// Telas de carregamento seguidas continuam o mesmo movimento em vez de recomeçar.
let mounted = 0, epoch = 0, lastSeen = -Infinity;
function clock() {
  const now = performance.now();
  if (!mounted && now - lastSeen > 250) epoch = now;
  return Math.round(epoch - now);
}

// Com o tempo de abrir a aba, a tela de carregamento fica em no máximo 3 segundos.
export const TAB_LOADING_MAX = 2600;

/** A aba já aberta, com o espaço da lista reservado, enquanto o Windows termina de responder. */
function TabPending({ heading, message }) {
  return (
    <div className="tab-pending" role="status" aria-live="polite">
      <h1 className="text-2xl font-bold text-white">{heading}</h1>
      <p>O Windows ainda está respondendo. A lista aparece aqui sozinha e você já pode usar as outras abas.</p>
      <p className="tab-pending-detail">{message}</p>
      <div className="tab-pending-rows" aria-hidden="true"><i /><i /><i /><i /><i /></div>
    </div>
  );
}

/**
 * Tela de carregamento com a logo, em CSS puro: só transform e opacity.
 * Proibido usar framer-motion ou backdrop-blur aqui. Os estilos `.rl-*` ficam no
 * index.html, porque a tela de abertura usa os mesmos antes de o painel carregar.
 * Com `heading`, dá lugar à aba aberta depois de TAB_LOADING_MAX.
 */
export default function TabLoading({
  title = "Preparando o painel",
  message = "Carregando recursos da aba…",
  heading = "",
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

  const [expired, setExpired] = useState(false);
  useEffect(() => {
    if (!heading) return undefined;
    const timer = setTimeout(() => setExpired(true), TAB_LOADING_MAX);
    return () => clearTimeout(timer);
  }, [heading]);

  if (heading && expired) return <TabPending heading={heading} message={message} />;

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
