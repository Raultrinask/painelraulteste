import React, { useMemo, useState } from "react";
import { triangleCells } from "./dashboard.mjs";

const W = 600, H = 600;
const LEAN = Math.tan((12 * Math.PI) / 180); // mesma inclinação das letras da logo

/** O triângulo da logo: cada peça é um ajuste do Windows, vermelha quando está ligado. */
function TweakTriangle({ tweaks, ready, error, onOpen, onOpenAll, onRetry }) {
  const [hover, setHover] = useState(null);
  const cells = useMemo(() => triangleCells(tweaks.length).map(cell =>
    cell.map(([x, y]) => `${(x * W + (1 - y) * H * LEAN).toFixed(1)},${(y * H).toFixed(1)}`).join(" ")
  ), [tweaks.length]);
  const applied = tweaks.filter(t => t.applied).length;
  const current = tweaks.find(t => t.id === hover);

  return (
    <figure className="dash-figure">
      <svg className="dash-triangle" viewBox={`0 0 ${W} ${H}`} role="img"
        aria-label={ready ? `${applied} de ${tweaks.length} ajustes do Windows ligados` : "Lendo os ajustes do Windows"}
        onMouseLeave={() => setHover(null)}>
        {tweaks.map((tweak, i) => (
          <polygon key={tweak.id} points={cells[i]} className={ready && tweak.applied ? "is-on" : undefined}
            onMouseEnter={() => setHover(tweak.id)} onClick={() => onOpen(tweak)} />
        ))}
      </svg>
      <figcaption>
        {error && !ready ? <>
          <span>Não consegui ler os ajustes do Windows.</span>
          <button type="button" onClick={onRetry}>Tentar de novo</button>
        </> : !ready ? <span>Lendo os ajustes do Windows…</span>
          : current ? <span><b>{current.applied ? "Ligado" : "Desligado"}:</b> {current.title}</span>
          : <>
            <span><b>{applied} de {tweaks.length} ajustes ligados.</b></span>
            <button type="button" onClick={onOpenAll}>Ver todos</button>
          </>}
      </figcaption>
    </figure>
  );
}

export default React.memo(TweakTriangle);
