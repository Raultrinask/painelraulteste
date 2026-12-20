import React, { useLayoutEffect, useState } from "react";
import TabLoading from "./TabLoading.jsx";
import { ROUTE_META } from "../lib/routeLoaders.js";

const HOLD = 1000, FADE = 180;
const seen = new Set();

function canAnimate() {
  const root = document.documentElement;
  return !root.classList.contains("reduce-motion") && !root.hasAttribute("data-economy");
}

/**
 * Abertura animada na primeira visita a cada aba. A página já carrega por baixo,
 * então o tempo da animação é aproveitado; nas visitas seguintes a troca é imediata.
 */
export default function TabIntro({ path }) {
  const [phase, setPhase] = useState(null);
  useLayoutEffect(() => {
    // A primeira aba vem logo depois da tela de abertura do programa.
    if (!seen.size) seen.add(path);
    if (seen.has(path) || !ROUTE_META[path] || !canAnimate()) { setPhase(null); return; }
    setPhase("in");
    let end;
    const hold = setTimeout(() => {
      seen.add(path);
      setPhase("out");
      end = setTimeout(() => setPhase(null), FADE);
    }, HOLD);
    return () => { clearTimeout(hold); clearTimeout(end); };
  }, [path]);

  if (!phase) return null;
  const meta = ROUTE_META[path];
  if (!meta) return null;
  return (
    <div className="tab-intro" data-phase={phase}>
      <TabLoading key={path} fullHeight title={meta.title} message={meta.loadingMessage} />
    </div>
  );
}
