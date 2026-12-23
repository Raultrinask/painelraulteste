import React, { useEffect, useState } from "react";
import { FlaskConical } from "lucide-react";
import { TWEAKS_BY_ID } from "../../config/tweaksCatalog.js";
import { verdict } from "./compare.mjs";

// Só ajustes que mudam sem reiniciar o PC. Assim o antes e o depois são comparáveis.
const ids = ["disable_gamebar_recording", "disable_transparency", "disable_wsearch", "disable_sysmain", "dxgi_flip_model"];
// Testes fora do catálogo. O HAGS pede reinício. O Resizable BAR é ligado por você no app da NVIDIA.
const extras = {
  hags: { title: "HAGS (agendamento da placa de vídeo)", warning: "Troca o HAGS para o contrário de como está agora. Precisa reiniciar o PC." },
  rebar: { title: "Resizable BAR neste jogo (NVIDIA RTX 30 ou mais nova)", warning: "Liga no app da NVIDIA, só para este jogo. Em alguns jogos o FPS cai, por isso o teste." },
};
const info = id => extras[id] || TWEAKS_BY_ID[id];
const all = [...ids, ...Object.keys(extras)];
const storage = "tweak-proof-v1";
const texts = {
  better: ["text-emerald-300", "Ajudou neste jogo. Vale manter."],
  same: ["text-slate-200", "Não mudou de forma perceptível. Pode manter ou desfazer."],
  worse: ["text-amber-300", "Piorou neste jogo. O recomendado é desfazer."],
};
function saved() {
  try {
    const value = JSON.parse(localStorage.getItem(storage));
    return all.includes(value?.id) && typeof value.baseline === "string" ? value : null;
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
  // Folga de 2 min: o relógio do Windows pode ser acertado pela internet.
  const [bootAt, setBootAt] = useState(null);
  useEffect(() => {
    if (trial?.id !== "hags") return;
    window.api.invoke("advanced:hags-status").then(r => r?.ok && setBootAt(r.bootAt)).catch(() => {});
  }, [trial]);
  const restart = trial?.id === "hags" && !(bootAt > trial.bootAt + 120);
  const result = mine && after ? verdict(report) : null;

  async function change(action, target) {
    setBusy(true);
    say("");
    try {
      if (target === "rebar") {
        remember(action === "apply" ? { id: target, baseline: before.id } : null);
        if (action === "revert") say("Volte o Resizable BAR deste jogo ao padrão no app da NVIDIA.");
        return;
      }
      const res = target === "hags" ? await window.api.invoke("advanced:hags-set", { action }) : await window.api.invoke("opt:" + action, { ids: [target] });
      if (!res?.ok) throw new Error(res?.error || "O Windows não confirmou o ajuste.");
      remember(action === "apply" ? { id: target, baseline: before.id, bootAt: res.bootAt } : null);
      if (action === "revert") say(target === "hags" ? "HAGS de volta ao que era. Reinicie o PC para valer." : "Ajuste desfeito.");
    } catch (e) { say(e.message); }
    finally { setBusy(false); }
  }
  async function start() {
    if (extras[id]) return change("apply", id);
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
        {all.map(key => <option key={key} value={key}>{info(key).title}</option>)}
      </select>
      <button className="btn-primary" disabled={!before || !!after || busy || capturing} onClick={start}>{busy ? "Aplicando…" : "Ligar e testar"}</button>
      {!before && <span className="text-xs text-slate-400">Faça primeiro o teste base.</span>}
      {!!after && <span className="text-xs text-slate-400">Refaça a base para testar outro ajuste.</span>}
    </div>}
    {!trial && info(id).warning && <p className="mt-2 text-xs text-amber-200">{info(id).warning}</p>}
    {trial && <div className="mt-3 rounded-xl bg-black/20 p-3 text-xs leading-5">
      <p className="text-slate-200">Em teste · {info(trial.id).title}</p>
      {!mine && <p className="text-amber-200">A base mudou depois que o teste começou. Volte ao jogo do teste ou encerre aqui.</p>}
      {mine && !after && restart && <p className="text-amber-200">Reinicie o PC para o HAGS mudar. Depois volte aqui. Use Reiniciar, porque Desligar não basta.</p>}
      {trial.id === "rebar" && !after && <ol className="list-decimal pl-4 text-slate-300">
        <li>Na BIOS, Above 4G Decoding e Resizable BAR precisam estar ligados.</li>
        <li>Abra o app da NVIDIA {">"} Gráficos {">"} Configurações do programa e escolha o jogo.</li>
        <li>Em Configurações do driver, ligue Resizable BAR.</li></ol>}
      {mine && !after && !restart && <p className="text-slate-400">Reabra o jogo, vá até a mesma cena e meça.</p>}
      {result && <p role="status" className={"text-sm font-semibold " + texts[result][0]}>{texts[result][1]}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {mine && !after && <button className="btn-primary" disabled={busy || capturing || restart} onClick={() => onMeasure("depois")}>Medir após a mudança</button>}
        {(result || !mine) && <button className={result === "worse" ? "btn-ghost" : "btn-primary"} disabled={busy} onClick={() => { if (trial.id === "hags") window.api.invoke("advanced:hags-set", { action: "keep" }).catch(() => {}); remember(null); say("Ajuste mantido."); }}>Manter ajuste</button>}
        <button className={result === "worse" ? "btn-primary" : "btn-ghost"} disabled={busy || capturing} onClick={() => change("revert", trial.id)}>Desfazer ajuste</button>
      </div>
    </div>}
    {message && <p role="status" className="mt-3 text-xs text-amber-200">{message}</p>}
  </section>;
}
