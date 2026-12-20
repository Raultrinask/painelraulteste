import React from "react";
import { MARK_HTML } from "./raulMark.mjs";

const R = "M0 0H44L56 12V27L47 35L59 60H40L30 39H17V60H0ZM17 12V27H38L41 24V15L38 12Z";

// Ícone: o R com o triângulo vermelho. Os svg internos recortam a linha de velocidade.
export function RaulLogo({ size = 36, className = "" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" className={`raul-icon shrink-0 ${className}`}>
      <rect className="rl-ink" width="100" height="100" rx="22" />
      <g transform="translate(29 20) skewX(-12)">
        <svg width="60" height="35" viewBox="0 0 60 35"><path className="rl-paper" fillRule="evenodd" d={R} /></svg>
        <svg y="38.6" width="60" height="21.4" viewBox="0 38.6 60 21.4"><path className="rl-paper" fillRule="evenodd" d={R} /></svg>
        <path className="rl-red" d="M29 13.5L37 25.5H21Z" />
      </g>
    </svg>
  );
}

/** Letreiro RAUL parado. */
export function RaulWordmark({ width = 72, className = "" }) {
  return <span role="img" aria-label="RAUL" className={`rl-mark ${className}`} style={{ "--rl-w": `${width}px` }} dangerouslySetInnerHTML={{ __html: MARK_HTML }} />;
}

export default RaulLogo;
