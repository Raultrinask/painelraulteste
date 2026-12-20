import { observeVisible } from "../../lib/economy.js";
import { usePageActive } from "../../lib/pageActive.js";
import React, { useEffect, useState } from "react";
import { Route, RotateCcw } from "lucide-react";
import { BlurredIp } from "./constants.jsx";

const ms = value => value == null ? "—" : value.toFixed(1).replace(".", ",") + " ms";

export default function GamePaths({ host, port, hideIp, match }) {
  const pageActive = usePageActive();
  const [useMatch, setUseMatch] = useState(false);
  const destination = useMatch ? match.serverIp : host;
  const targetPort = useMatch ? Number(match.serverPort) || 443 : Number(port);
  const [result, setResult] = useState(null);
  const [active, setActive] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(null);
  const [testPort, setTestPort] = useState(Number(port));

  useEffect(() => {
    if (!pageActive) return;
    let live = true;
    async function refresh() {
      try {
        const res = await window.api.invoke("routing:path-status");
        if (live && res.ok) setActive(res.active);
      } catch {
        if (live) setError("Não foi possível consultar o estado da rota.");
      }
    }
    const stop = observeVisible(refresh, 30000);
    return () => { live = false; stop(); };
  }, [pageActive]);

  async function run(action) {
    setBusy(action);
    setError("");
    if (action === "paths") setResult(null);
    try {
      const res = await window.api.invoke("routing:" + action, { host: destination, port: testPort, key: selected?.key });
      if (!res?.ok) throw new Error(res?.error || "O Windows não confirmou a operação.");
      if (action === "paths") setResult(res);
      else {
        setActive(res.active);
        setResult(null);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setSelected(null);
      setBusy("");
    }
  }

  return (
    <section className="space-y-4 rounded-2xl border border-[#242533] bg-[#0e0f14] p-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <Route className="mt-1 shrink-0 text-violet-400" size={21} />
          <div>
            <h3 className="text-sm font-bold text-white">Rotas por conexão</h3>
            <p className="mt-1 text-xs text-slate-400">Compare Ethernet, Wi-Fi e túneis já conectados para o mesmo servidor.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {match?.serverIp && !active && <select aria-label="Destino da comparação" disabled={Boolean(busy)}
            className="rounded-lg border border-white/10 bg-[#171723] p-2 text-xs text-slate-200"
            value={useMatch ? "match" : "region"} onChange={event => {
              const detected = event.target.value === "match";
              setUseMatch(detected);
              setTestPort(detected ? Number(match.serverPort) || 443 : Number(port));
              setResult(null);
              setSelected(null);
            }}>
            <option value="region">Destino selecionado</option>
            <option value="match">Partida detectada</option>
          </select>}
          {targetPort !== 443 && <select aria-label="Porta de teste" disabled={Boolean(busy || active)} className="rounded-lg border border-white/10 bg-[#171723] p-2 text-xs text-slate-200" value={testPort}
            onChange={event => { setTestPort(Number(event.target.value)); setResult(null); setSelected(null); }}>
            <option value={targetPort}>TCP {targetPort}</option><option value="443">TCP 443</option>
          </select>}
          {active ? <button className="btn-ghost" disabled={Boolean(busy)} onClick={() => run("restore-path")}><RotateCcw size={14} /> Restaurar rota</button>
            : <button className="btn-primary" disabled={Boolean(busy || !destination)} onClick={() => run("paths")}>{busy === "paths" ? "Medindo conexões…" : "Comparar rotas"}</button>}
        </div>
      </div>
      {useMatch && !active && <p className="text-xs text-violet-300">Servidor da partida · <BlurredIp ip={destination} hideAll={hideIp} /> · {match.protocol} {match.serverPort}</p>}
      {active && <div className="rounded-xl bg-emerald-400/10 p-3 text-xs text-emerald-200">
        Rota temporária via {active.name} para <BlurredIp ip={active.ip} hideAll={hideIp} /> até {new Date(active.expires).toLocaleTimeString("pt-BR")}.
      </div>}
      {error && <p role="alert" className="break-words text-xs text-rose-300">{error}</p>}
      {result && <>
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
          <BlurredIp ip={result.ip} hideAll={hideIp} /> · TCP {result.port} · 4 tentativas por conexão
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {result.rows.map((row, i) => <article key={row.key} className="space-y-3 rounded-xl border border-white/10 bg-[#14141e] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="break-all text-sm font-semibold text-white">{row.name}</h4>
              {i === 0 && row.score != null && result.rows[1]?.score != null && <span className="text-xs text-emerald-300">Recomendada</span>}
            </div>
            <p className="text-xl font-bold text-white">{row.count ? ms(row.avg) : "Sem resposta TCP"}</p>
            <p className="text-xs text-slate-400">Variação {ms(row.jitter)} · {row.count}/4 conexões</p>
            {row.score != null && <button className="btn-ghost" disabled={Boolean(busy)} onClick={() => setSelected(row)}>Usar esta rota</button>}
          </article>)}
        </div>
        {!result.rows.length && <p className="text-xs text-amber-300">Nenhuma conexão IPv4 com gateway disponível.</p>}
        {selected && <div className="space-y-3 rounded-xl border border-amber-300/20 bg-amber-300/5 p-4 text-xs leading-5 text-amber-100">
          <p>Usar {selected.name} por 30 minutos para todo o tráfego deste PC destinado a <BlurredIp ip={result.ip} hideAll={hideIp} />? Requer administrador. Você pode restaurar a rota antes.</p>
          <div className="flex flex-wrap gap-2"><button className="btn-primary" disabled={Boolean(busy)} onClick={() => run("pin-path")}>Confirmar rota</button>
            <button className="btn-ghost" disabled={Boolean(busy)} onClick={() => setSelected(null)}>Cancelar</button></div>
        </div>}
      </>}
      <p className="text-[11px] leading-5 text-slate-400">A comparação usa o IPv4 do destino selecionado. Servidores que aceitam apenas UDP podem não responder. O tempo TCP pode diferir do ping no jogo. Relays privados não estão configurados.</p>
    </section>
  );
}
