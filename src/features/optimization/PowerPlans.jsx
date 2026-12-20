import React, { useState } from "react";

export default function PowerPlans({ plans = [], busy, onChange }) {
  const [choice, setChoice] = useState("");
  const current = plans.find(plan => plan.active);
  if (!current) return null;
  const target = plans.find(p => p.guid === choice) || current;
  return <section className="mb-4 flex flex-wrap items-end gap-3 rounded-2xl border border-white/10 bg-[#10111b] p-4">
    <label className="min-w-0 flex-1 text-xs text-slate-400">Plano ativo no Windows · <strong className="text-white">{current.name}</strong>
      <select className="mt-2 block w-full rounded-xl border border-white/10 bg-[#161724] p-2 text-sm text-white"
        aria-label="Plano de energia" value={target.guid} disabled={busy} onChange={event => setChoice(event.target.value)}>
        {plans.map(plan => <option key={plan.guid} value={plan.guid}>{plan.name} · {plan.guid.slice(0,8)}{plan.active ? " (ativo)" : ""}</option>)}
      </select>
    </label>
    <button className="btn-ghost text-xs" disabled={busy || target.active} onClick={() => { setChoice(""); onChange(target.guid); }}>Ativar plano selecionado</button>
  </section>;
}
