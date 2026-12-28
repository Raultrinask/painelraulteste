import React, { useEffect, useState } from "react";
import { usePageActive } from "../../lib/pageActive.js";

const PAUSE = 4000;
const gb = mb => `${(mb / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} GB`;
const ram = mb => (mb < 1024 ? `${mb} MB` : gb(mb));
const pct = value => `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;

function Meter({ label, value, share, detail }) {
  return (
    <div className="obs-meter">
      <span>{label}</span>
      <b>{value}</b>
      <div aria-hidden="true"><i style={{ transform: `scaleX(${Math.min(1, Math.max(0, share))})` }} /></div>
      <p>{detail}</p>
    </div>
  );
}

// Lê o OBS deste PC só com a aba na tela, para o próprio painel não pesar durante o jogo.
function useLiveUsage(enabled) {
  const [usage, setUsage] = useState(null);
  useEffect(() => {
    if (!enabled) { setUsage(null); return undefined; }
    let timer, stopped = false;
    const tick = async () => {
      if (!document.hidden) {
        let next;
        try { next = await window.api.invoke("obs:usage"); } catch { next = null; }
        if (stopped) return;
        setUsage(next?.ok ? next : { failed: true });
      }
      if (!stopped) timer = setTimeout(tick, PAUSE);
    };
    void tick();
    return () => { stopped = true; clearTimeout(timer); };
  }, [enabled]);
  return usage;
}

export default function ObsUsage({ installed, totalRamMb }) {
  const active = usePageActive();
  const usage = useLiveUsage(installed && active);
  if (!installed) return null;
  return (
    <section>
      <h2>Quanto ele usa do seu PC agora</h2>
      {usage?.running ? (
        <div className="obs-meters">
          <Meter label="Memória RAM" value={ram(usage.ramMb)} share={usage.ramMb / totalRamMb} detail={`de ${gb(totalRamMb)}`} />
          <Meter label="Processador" value={pct(usage.cpu)} share={usage.cpu / 100} detail="do processador inteiro" />
          <Meter label="Placa de vídeo" value={usage.gpu === null ? "Sem leitura" : pct(usage.gpu)} share={(usage.gpu || 0) / 100}
            detail={usage.gpu === null ? "O driver não informa o uso por programa." : "na parte mais ocupada da placa"} />
        </div>
      ) : (
        <p className="obs-note">{usage?.failed ? "O Windows não respondeu à medição. Vou tentar de novo." : "Abra o OBS para ver aqui a RAM, o processador e a placa de vídeo que ele está usando."}</p>
      )}
    </section>
  );
}
