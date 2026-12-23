import React, { useState } from "react";
import { Timer } from "lucide-react";

const ms = us => (us / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + " ms";

// Só mede: mostra qual driver faz o Windows esperar. Nenhum driver é trocado por aqui.
export default function DriverLatency() {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  async function measure() {
    setBusy(true);
    setResult(null);
    try { setResult(await window.api.invoke("advanced:driver-latency")); }
    catch (e) { setResult({ ok: false, error: e.message }); }
    finally { setBusy(false); }
  }
  return <section className="mb-4 rounded-2xl border border-white/[0.09] bg-[#10111b] p-4 text-xs leading-5 text-slate-300">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-white"><Timer size={16} className="text-violet-300" />Drivers que causam engasgos</h3>
      <button className="btn-ghost text-xs" disabled={busy} onClick={measure}>{busy ? "Medindo por 15 s…" : result ? "Medir de novo" : "Medir"}</button>
    </div>
    <p className="mt-1 text-slate-400">Mede quanto tempo cada driver segura o processador. Deixe um vídeo ou um jogo aberto para o teste valer mais.</p>
    {result && !result.ok && <p role="alert" className="mt-3 text-amber-200">{result.error}</p>}
    {result?.ok && <div className="mt-3">
      {result.level === "ok"
        ? <p role="status" className="text-sm font-medium text-emerald-300">Nenhum driver segurou o PC de forma repetida.</p>
        : <div role="status">
          <p className="text-sm font-medium text-amber-300">{result.guilty.length === 1 ? "Um driver passou" : result.guilty.length + " drivers passaram"} de 1 ms mais de uma vez.</p>
          <ul className="mt-1 list-disc pl-4">{result.guilty.map(d => <li key={d.driver}><b className="text-slate-100">{d.name}</b>: {d.fix}</li>)}</ul>
        </div>}
      <table className="mt-3 w-full text-right tabular-nums">
        <thead><tr className="text-slate-400"><th className="py-1 text-left font-normal">Driver</th><th className="font-normal">Maior espera</th><th className="font-normal">Acima de 1 ms</th></tr></thead>
        <tbody>{result.rows.map(d => <tr key={d.driver} className="border-t border-white/5">
          <td className="py-1.5 text-left">{d.name}{d.name !== d.driver && <span className="text-slate-400"> · {d.driver}</span>}</td><td>{ms(d.maxUs)}</td><td>{d.over1000}</td>
        </tr>)}</tbody>
      </table>
    </div>}
  </section>;
}
