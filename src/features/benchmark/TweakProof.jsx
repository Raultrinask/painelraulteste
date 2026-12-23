import React, { useState } from "react";
import { FlaskConical } from "lucide-react";
import { TWEAKS_BY_ID } from "../../config/tweaksCatalog.js";
import { verdict } from "./compare.mjs";

// Só ajustes que mudam sem reiniciar o PC. Assim o antes e o depois são comparáveis.
const ids = ["disable_gamebar_recording", "disable_transparency", "disable_wsearch", "disable_sysmain", "dxgi_flip_model"];
const storage = "tweak-proof-v1";
const texts = {
  better: ["text-emerald-300", "Ajudou neste jogo. Vale manter."],
  same: ["text-slate-200", "Não mudou de forma perceptível. Pode manter ou desfazer."],
  worse: ["text-amber-300", "Piorou neste jogo. O recomendado é desfazer."],
};
function saved() {
  try {
    const value = JSON.parse(localStorage.getItem(storage));
    return ids.includes(value?.id) && typeof value.baseline === "string" ? value : null;
  } catch { return null; }
}

export default function TweakProof({ before, after, report, capturing, onMeasure }) {
  const [id, select] = useState(ids[0]);
  const [trial, setTrial] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [message, say] = useState("");
  const remember = value => {
    setTrial(value);
    try { value ? localStorage.setItem(storage, JSON.stringify(value)) : localStorage.removeItem(storage); } catch { /* segue sem guardar */ }
  };
  const mine = trial && before?.id === trial.baseline;
  const result = mine && after ? verdict(report) : null;

  async function change(action, target) {
    setBusy(true);
    say("");
    try {
      const res = await window.api.invoke("opt:" + action, { ids: [target] });
      if (!res?.ok) throw new Error(res?.error || "O Windows não confirmou o ajuste.");
      remember(action === "apply" ? { id: target, baseline: before.id } : null);
      if (action === "revert") say("Ajuste desfeito.");
    } catch (e) { say(e.message); }
    finally { setBusy(false); }
  }
  async function start() {
    setBusy(true);
    say("");
    const check = await window.api.invoke("opt:status").catch(() => null);
    setBusy(false);
    if (check?.checks?.find(c => c.id === id)?.status === "applied") return say("Este ajuste já está ligado. Escolha outro para testar.");
    await change("apply", id);
  }

  return <section className="rounded-2xl border border-violet-400/25 bg-[#10111d] p-5 text-sm">
    <h2 className="flex items-center gap-2 font-semibold text-white"><FlaskConical size={16} className="text-violet-300" />Prova real de um ajuste</h2>
    <p className="mt-1 text-xs leading-5 text-slate-400">Meça a base, ligue um ajuste, reabra o jogo e meça a mesma cena. O painel diz se ajudou de verdade.</p>
    {!trial && <div className="mt-3 flex flex-wrap items-center gap-2">
      <select aria-label="Ajuste para testar" className="max-w-full rounded-xl border border-white/10 bg-[#141523] p-2.5 text-xs text-slate-100" value={id} disabled={busy} onChange={e => select(e.target.value)}>
        {ids.map(key => <option key={key} value={key}>{TWEAKS_BY_ID[key].title}</option>)}
      </select>
      <button className="btn-primary" disabled={!before || !!after || busy || capturing} onClick={start}>{busy ? "Aplicando…" : "Ligar e testar"}</button>
      {!before && <span className="text-xs text-slate-400">Faça primeiro o teste base.</span>}
      {!!after && <span className="text-xs text-slate-400">Refaça a base para testar outro ajuste.</span>}
    </div>}
    {!trial && TWEAKS_BY_ID[id].warning && <p className="mt-2 text-xs text-amber-200">{TWEAKS_BY_ID[id].warning}</p>}
    {trial && <div className="mt-3 rounded-xl bg-black/20 p-3 text-xs leading-5">
      <p className="text-slate-200">Em teste · {TWEAKS_BY_ID[trial.id].title}</p>
      {!mine && <p className="text-amber-200">A base mudou depois que o teste começou. Volte ao jogo do teste ou encerre aqui.</p>}
      {mine && !after && <p className="text-slate-400">Reabra o jogo, vá até a mesma cena e meça.</p>}
      {result && <p role="status" className={"text-sm font-semibold " + texts[result][0]}>{texts[result][1]}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {mine && !after && <button className="btn-primary" disabled={busy || capturing} onClick={() => onMeasure("depois")}>Medir após a mudança</button>}
        {(result || !mine) && <button className={result === "worse" ? "btn-ghost" : "btn-primary"} disabled={busy} onClick={() => { remember(null); say("Ajuste mantido."); }}>Manter ajuste</button>}
        <button className={result === "worse" ? "btn-primary" : "btn-ghost"} disabled={busy || capturing} onClick={() => change("revert", trial.id)}>Desfazer ajuste</button>
      </div>
    </div>}
    {message && <p role="status" className="mt-3 text-xs text-amber-200">{message}</p>}
  </section>;
}
