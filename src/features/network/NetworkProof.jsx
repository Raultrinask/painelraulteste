import React, { useEffect, useRef, useState } from "react";
import { Cable, ShieldCheck, TriangleAlert } from "lucide-react";
import ConfirmDialog from "../../components/ConfirmDialog.jsx";
import { compareQuality } from "./proof.mjs";

const card = "rounded-2xl border border-white/10 bg-[#10101c] p-5 text-xs text-slate-300";
const tweaks = [
  ["disable_nic_eee", "Desligar economia de energia da placa"],
  ["disable_nic_interrupt_moderation", "Entregar pacotes sem espera (moderação de interrupções)"],
];
const verdicts = {
  better: ["text-emerald-300", "Melhorou. O ajuste ficou ligado."],
  same: ["text-slate-200", "Sem diferença que dê para notar. O ajuste ficou ligado. Você pode desfazer."],
  worse: ["text-amber-300", "Piorou, então o painel desfez o ajuste."],
};
const pause = ms => new Promise(r => setTimeout(r, ms));
async function invoke(channel, args) {
  const res = await window.api.invoke(channel, args);
  if (!res?.ok) throw new Error(res?.error || "O Windows não confirmou a operação.");
  return res;
}

function LinkCheck({ state }) {
  return <section className={card}>
    <h3 className="flex items-center gap-2 text-sm font-bold text-white"><Cable size={17} className="text-violet-300" />Velocidade do cabo e do Wi-Fi</h3>
    {!state && <p className="mt-2">Consultando a placa de rede…</p>}
    {state?.error && <p role="alert" className="mt-2 text-amber-200">{state.error}</p>}
    {state?.adapters?.length === 0 && <p className="mt-2">Nenhuma conexão física ativa.</p>}
    {state?.adapters?.map(a => <div key={a.name} className="mt-3 border-t border-white/5 pt-3">
      <p className="text-slate-200">{a.wired ? "Cabo" : "Sem fio"} · {a.device} · <strong className="text-white">{a.mbps.toLocaleString("pt-BR")} Mb/s</strong></p>
      {a.warning && <p className="mt-2 flex gap-2 leading-5 text-amber-200"><TriangleAlert size={15} className="mt-0.5 shrink-0" />{a.warning}</p>}
    </div>)}
    {!!state?.wifi && <div className="mt-3 border-t border-white/5 pt-3">
      {!!state.wifi.ghz && <p className="text-slate-200">Faixa do Wi-Fi · <strong className="text-white">{state.wifi.ghz.toLocaleString("pt-BR")} GHz</strong>{state.wifi.signal ? " · sinal " + state.wifi.signal + "%" : ""}</p>}
      {state.wifi.warning && <p className="mt-2 flex gap-2 leading-5 text-amber-200"><TriangleAlert size={15} className="mt-0.5 shrink-0" />{state.wifi.warning}</p>}
    </div>}
  </section>;
}

function Row({ label, data }) {
  return <tr className="border-t border-white/5"><td className="py-2 text-left">{label}</td>
    <td>{data.avg.toLocaleString("pt-BR")} ms</td><td>{data.jitter.toLocaleString("pt-BR")} ms</td><td>{data.loss.toLocaleString("pt-BR")}%</td></tr>;
}

export default function NetworkProof() {
  const [statuses, setStatuses] = useState({});
  const [chosen, choose] = useState(null);
  const [step, setStep] = useState("");
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [link, setLink] = useState(null);
  const live = useRef(true);
  const read = async () => {
    const res = await window.api.invoke("opt:status").catch(() => null);
    if (live.current && res?.ok) setStatuses(Object.fromEntries(res.checks.map(c => [c.id, c.status])));
  };
  useEffect(() => { live.current = true; read(); invoke("network:link-check").then(r => live.current && setLink(r)).catch(e => live.current && setLink({ error: e.message })); return () => { live.current = false; }; }, []);

  // A placa pode reiniciar após o ajuste. Tenta de novo antes de concluir que piorou.
  async function measureAfter() {
    for (let attempt = 1; ; attempt++) {
      await pause(6000);
      try { return await invoke("network:quality"); }
      catch (e) { if (attempt === 3) throw e; }
    }
  }
  async function prove(id) {
    choose(null);
    setError("");
    setResult(null);
    let applied = false;
    try {
      setStep("Medindo antes…");
      const before = await invoke("network:quality");
      setStep("Aplicando o ajuste…");
      await invoke("opt:apply", { ids: [id] });
      applied = true;
      setStep("Medindo depois…");
      const after = await measureAfter();
      const report = compareQuality(before.internet, after.internet);
      if (report.verdict === "worse") {
        setStep("Desfazendo…");
        await invoke("opt:revert", { ids: [id] });
      }
      if (live.current) setResult({ id, before: before.internet, after: after.internet, ...report });
    } catch (e) {
      let text = e.message;
      if (applied) {
        const undone = await window.api.invoke("opt:revert", { ids: [id] }).catch(() => null);
        text += undone?.ok ? " O ajuste foi desfeito." : " Não deu para confirmar que o ajuste foi desfeito. Confira em FPS Boost.";
      }
      if (live.current) setError(text);
    } finally {
      if (live.current) setStep("");
      read();
    }
  }
  async function undo() {
    setStep("Desfazendo…");
    try { await invoke("opt:revert", { ids: [result.id] }); setResult(null); }
    catch (e) { setError(e.message); }
    finally { setStep(""); read(); }
  }
  return <div className="space-y-4">
    <LinkCheck state={link} />
    <section className={card}>
      <h3 className="flex items-center gap-2 text-sm font-bold text-white"><ShieldCheck size={17} className="text-violet-300" />Ajuste de rede com prova</h3>
      <p className="mt-2 leading-5 text-slate-400">O painel mede o ping, aplica um ajuste, mede de novo e desfaz sozinho se piorar. Pare downloads durante o teste. Leva cerca de 40 segundos.</p>
      <div className="mt-3 space-y-2">{tweaks.map(([id, label]) => <div key={id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-black/20 p-3">
        <span className="text-slate-200">{label}{id === "disable_nic_interrupt_moderation" && link?.moderation && <span className={"mt-1 block " + (link.moderation.recommended ? "text-emerald-300" : "text-slate-400")}>{link.moderation.text}</span>}</span>
        {statuses[id] === "applied" ? <span className="text-emerald-300">Já está ligado</span>
          : <button className="btn-ghost" disabled={!!step} onClick={() => choose(id)}>Testar</button>}
      </div>)}</div>
      {step && <p role="status" className="mt-3 text-violet-200">{step}</p>}
      {error && <p role="alert" className="mt-3 text-amber-200">{error}</p>}
      {result && <div className="mt-4">
        <p role="status" className={"text-sm font-semibold " + verdicts[result.verdict][0]}>{verdicts[result.verdict][1]}</p>
        <table className="mt-2 w-full text-right tabular-nums"><thead><tr className="text-slate-400"><th className="py-1 text-left font-normal">Medição</th><th className="font-normal">Ping</th><th className="font-normal">Variação</th><th className="font-normal">Perda</th></tr></thead>
          <tbody><Row label="Antes" data={result.before} /><Row label="Depois" data={result.after} /></tbody></table>
        {result.verdict !== "worse" && <button className="btn-ghost mt-3" disabled={!!step} onClick={undo}>Desfazer</button>}
      </div>}
    </section>
    <ConfirmDialog open={!!chosen} title="A internet pode cair por alguns segundos" confirmLabel="Testar agora"
      message="A placa de rede reinicia ao aplicar o ajuste. Não faça isso no meio de uma partida ou chamada."
      onConfirm={() => prove(chosen)} onCancel={() => choose(null)} />
  </div>;
}
