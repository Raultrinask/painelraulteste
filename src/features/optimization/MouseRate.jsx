import React, { useState } from "react";
import { Mouse } from "lucide-react";

const colors = { ok: "text-emerald-300", info: "text-violet-200", warn: "text-amber-300" };

export default function MouseRate() {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  async function measure() {
    setBusy(true);
    setResult(null);
    try { setResult(await window.api.invoke("advisor:mouse")); }
    catch (e) { setResult({ ok: false, error: e.message }); }
    finally { setBusy(false); }
  }
  return <section className="mb-4 rounded-2xl border border-white/[0.09] bg-[#10111b] p-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0 flex-1">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-white"><Mouse size={16} className="text-violet-300" /> Taxa do mouse</h3>
        <p className="mt-1 text-xs text-slate-400">Mede quantas vezes por segundo o mouse avisa o Windows e diz o valor ideal para o seu processador.</p>
      </div>
      <button className="btn-primary text-xs" disabled={busy} onClick={measure}>{busy ? "Medindo…" : "Medir mouse"}</button>
    </div>
    {busy && <p role="status" className="mt-3 text-sm text-violet-200">Mexa o mouse rápido e em círculos por 5 segundos.</p>}
    {result?.ok === false && <p role="alert" className="mt-3 text-xs text-amber-200">{result.error}</p>}
    {result?.ok && <p role="status" className="mt-3 text-xs text-slate-300"><strong className="text-lg text-white">{result.hz.toLocaleString("pt-BR")} Hz</strong><span className={"mt-1 block " + colors[result.level]}>{result.advice}</span></p>}
  </section>;
}
