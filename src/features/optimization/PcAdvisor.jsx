import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Info, RefreshCw, TriangleAlert } from "lucide-react";

const looks = {
  warn: [TriangleAlert, "text-amber-300", "Vale mexer"],
  info: [Info, "text-violet-300", "Opcional"],
  ok: [CheckCircle2, "text-emerald-300", "Tudo certo"],
};

// Dicas pelo hardware e pelo que está aberto agora. Só lê: nada é alterado por aqui.
export default function PcAdvisor() {
  const [state, setState] = useState(null);
  const load = useCallback(async () => {
    setState(null);
    try {
      const res = await window.api.invoke("advisor:pc");
      if (!res?.ok) throw new Error(res?.error || "O Windows não respondeu.");
      setState(res);
    } catch (e) { setState({ error: e.message }); }
  }, []);
  useEffect(() => { load(); }, [load]);
  return <section className="mb-4 rounded-2xl border border-white/[0.09] bg-[#10111b] p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-sm font-semibold text-white">Dicas para este PC</h3>
      <button className="btn-ghost text-xs" disabled={!state} onClick={load}><RefreshCw size={13} />Ler de novo</button>
    </div>
    <p className="mt-1 text-xs text-slate-400">O painel lê suas peças e o que está aberto. Nada muda sozinho: você segue os passos se quiser.</p>
    {!state && <p role="status" className="mt-3 text-xs text-slate-400">Lendo o PC…</p>}
    {state?.error && <p role="alert" className="mt-3 text-xs text-amber-200">{state.error}</p>}
    {state?.tips?.map(t => {
      const [Icon, color, label] = looks[t.level];
      return <div key={t.id} className="mt-3 flex gap-3 border-t border-white/5 pt-3 text-xs leading-5">
        <Icon size={17} className={"mt-0.5 shrink-0 " + color} />
        <div className="min-w-0">
          <p className="text-sm font-medium text-white">{t.title} <span className={"ml-1 text-xs font-normal " + color}>{label}</span></p>
          <p className="text-slate-300">{t.text}</p>
          {t.steps.length > 0 && <ul className="mt-1 list-disc space-y-0.5 pl-4 text-slate-400">{t.steps.map(s => <li key={s}>{s}</li>)}</ul>}
        </div>
      </div>;
    })}
  </section>;
}
