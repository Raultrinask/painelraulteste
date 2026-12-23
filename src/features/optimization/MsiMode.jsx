import React, { useCallback, useEffect, useState } from "react";
import { Cpu } from "lucide-react";
import ConfirmDialog from "../../components/ConfirmDialog.jsx";

const card = "mb-4 rounded-2xl border border-white/[0.09] bg-[#10111b] p-4 text-xs leading-5 text-slate-300";
const states = { msi: "Já usa o modo rápido", line: "Usa o modo antigo", unknown: "O Windows não informou" };

// Interrupções por mensagem (MSI) na placa de vídeo e na rede. Só aparece botão quando o dispositivo aceita e está no modo antigo.
export default function MsiMode() {
  const [state, setState] = useState(null);
  const [asking, ask] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, say] = useState("");
  const load = useCallback(async () => {
    try { setState(await window.api.invoke("advanced:msi-list")); }
    catch (e) { setState({ ok: false, error: e.message }); }
  }, []);
  useEffect(() => { load(); }, [load]);
  async function change({ id, action }) {
    ask(null);
    setBusy(true);
    say("");
    try {
      const res = await window.api.invoke("advanced:msi-change", { id, action, confirmed: true });
      if (!res?.ok) throw new Error(res?.error || "O Windows não confirmou a mudança.");
      say("Pronto. Reinicie o PC para valer.");
    } catch (e) { say(e.message); }
    finally { await load(); setBusy(false); }
  }
  return <section className={card}>
    <h3 className="flex items-center gap-2 text-sm font-semibold text-white"><Cpu size={16} className="text-violet-300" />Resposta da placa de vídeo e da rede (MSI)</h3>
    <p className="mt-1 text-slate-400">No modo MSI, a placa avisa o processador sem dividir a fila com outros aparelhos. Quase todo PC atual já vem assim.</p>
    {!state && <p role="status" className="mt-3 text-slate-400">Lendo os dispositivos…</p>}
    {state && !state.ok && <p role="alert" className="mt-3 text-amber-200">{state.error}</p>}
    {state?.devices?.length === 0 && <p className="mt-3">Nenhuma placa PCI de vídeo ou rede encontrada.</p>}
    {state?.devices?.map(d => <div key={d.id} className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/5 pt-3">
      <div><p className="text-sm text-white">{d.name}</p><p className={d.active === "msi" ? "text-emerald-300" : "text-slate-400"}>{d.changed && d.active === "line" ? "Mudança feita, falta reiniciar" : states[d.active]}</p></div>
      {d.changed ? <button className="btn-ghost" disabled={busy} onClick={() => ask({ id: d.id, name: d.name, action: "restore" })}>Desfazer</button>
        : d.eligible && <button className="btn-ghost" disabled={busy} onClick={() => ask({ id: d.id, name: d.name, action: "on" })}>Ligar modo MSI</button>}
    </div>)}
    {(busy || message) && <p role="status" className="mt-3 text-violet-200">{busy ? "Aplicando. O ponto de restauração pode levar um minuto…" : message}</p>}
    <ConfirmDialog open={!!asking} title={asking?.action === "on" ? "Ligar o modo MSI em " + asking?.name + "?" : "Voltar ao valor anterior?"}
      confirmLabel={asking?.action === "on" ? "Criar ponto e ligar" : "Desfazer"}
      message={asking?.action === "on" ? "O painel cria um ponto de restauração antes e só continua se ele der certo. Vale depois de reiniciar. Se o Windows não abrir, use Restauração do Sistema no menu de recuperação." : "O valor original volta e passa a valer depois de reiniciar."}
      onConfirm={() => change(asking)} onCancel={() => ask(null)} />
  </section>;
}
