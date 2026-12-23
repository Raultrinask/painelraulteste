import React, { useState } from "react";
import { History } from "lucide-react";
import ConfirmDialog from "../../components/ConfirmDialog.jsx";
import { undoneTweaks } from "../dashboard/dashboard.mjs";

const storage = "update-watch-ignored-v1";
export function ignoredTweaks() {
  try {
    const list = JSON.parse(localStorage.getItem(storage));
    return Array.isArray(list) ? list : [];
  } catch { return []; }
}

// Avisa quando um ajuste ligado pelo painel aparece desligado. Só liga de novo depois do sim.
export default function UpdateWatch({ tweaks, statuses, reload }) {
  const [ignored, setIgnored] = useState(ignoredTweaks);
  const [asking, ask] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const undone = undoneTweaks(tweaks, statuses, ignored);
  if (!undone.length) return null;
  function keep() {
    const next = [...new Set([...ignored, ...undone.map(t => t.id)])];
    try { localStorage.setItem(storage, JSON.stringify(next)); } catch { /* vale até fechar o painel */ }
    setIgnored(next);
  }
  async function reapply() {
    ask(false);
    setBusy(true);
    setError("");
    try {
      const res = await window.api.invoke("opt:apply", { ids: undone.map(t => t.id) });
      if (!res?.ok) throw new Error(res?.error || "O Windows não confirmou todos os ajustes.");
    } catch (e) { setError(e.message); }
    finally { await reload(); setBusy(false); }
  }
  return <section className="mb-4 rounded-2xl border border-amber-300/25 bg-[#10111b] p-4 text-xs leading-5 text-slate-300">
    <h3 className="flex items-center gap-2 text-sm font-semibold text-white"><History size={16} className="text-amber-300" />{undone.length === 1 ? "1 ajuste voltou atrás" : undone.length + " ajustes voltaram atrás"}</h3>
    <p className="mt-1 text-slate-400">Você ligou pelo painel, mas agora aparecem desligados. Costuma ser uma atualização do Windows ou de driver.</p>
    <ul className="mt-2 list-disc pl-4 text-slate-200">{undone.map(t => <li key={t.id}>{t.title}</li>)}</ul>
    {error && <p role="alert" className="mt-2 text-amber-200">{error}</p>}
    <div className="mt-3 flex flex-wrap gap-2">
      <button className="btn-primary" disabled={busy} onClick={() => ask(true)}>{busy ? "Ligando…" : "Ligar de novo"}</button>
      <button className="btn-ghost" disabled={busy} onClick={keep}>Deixar desligado</button>
    </div>
    <ConfirmDialog open={asking} variant="info" title="Ligar estes ajustes de novo?" confirmLabel="Ligar de novo"
      message={undone.map(t => t.title).join(", ") + ". Ajustes de rede podem derrubar a internet por alguns segundos, então não faça isso durante uma partida."}
      onConfirm={reapply} onCancel={() => ask(false)} />
  </section>;
}
