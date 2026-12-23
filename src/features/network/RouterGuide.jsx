import React, { useEffect, useState } from "react";
import { Router } from "lucide-react";
import { routerPlan } from "./proof.mjs";

const number = n => n.toLocaleString("pt-BR");

// Teste com a rede ocupada de verdade. O guia do roteador só aparece quando o ping sobe.
export default function RouterGuide() {
  const [step, setStep] = useState("");
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => window.api.on?.("routing:bufferbloat-progress", p => setStep(s => s && p.message ? p.message : s)), []);
  async function measure() {
    setStep("Medindo o ping em repouso…");
    setResult(null);
    setError("");
    try {
      const res = await window.api.invoke("routing:bufferbloat-test", {});
      if (!res?.ok) throw new Error(res?.error || "A medição não terminou.");
      setResult(res);
    } catch (e) { setError(e.message); }
    finally { setStep(""); }
  }
  const plan = result && routerPlan(result);
  return <section className="rounded-2xl border border-white/10 bg-[#10101c] p-5 text-xs leading-5 text-slate-300">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0 flex-1">
        <h3 className="flex items-center gap-2 text-sm font-bold text-white"><Router size={17} className="text-violet-300" />Ping com a internet ocupada</h3>
        <p className="mt-1 text-slate-400">Baixa e envia dados por cerca de 12 segundos e vê quanto o ping sobe. Usa sua franquia de dados: evite no celular ou em internet limitada.</p>
      </div>
      <button className="btn-primary" disabled={!!step} onClick={measure}>{step ? "Medindo…" : "Medir"}</button>
    </div>
    {step && <p role="status" className="mt-3 text-violet-200">{step}</p>}
    {error && <p role="alert" className="mt-3 text-amber-200">{error}</p>}
    {result && <div className="mt-3 border-t border-white/5 pt-3">
      <p className="text-slate-200">Parado {number(result.idle.avgMs)} ms · baixando +{number(result.download.deltaMs)} ms · enviando +{number(result.upload.deltaMs)} ms</p>
      <p role="status" className={"mt-1 text-sm font-semibold " + (plan ? "text-amber-300" : "text-emerald-300")}>Nota {result.grade}. {plan ? "O ping sobe quando alguém usa a internet." : "Seu roteador segura bem o ping. Não precisa mexer nele."}</p>
      {plan && <>
        <ol className="mt-3 list-decimal space-y-1 pl-4">{plan.map(s => <li key={s}>{s}</li>)}</ol>
        <p className="mt-2 text-slate-400">Anote os valores atuais antes de mudar. Muitos roteadores de operadora não têm essa opção. Nesse caso, limite o envio dos apps no Modo Partida ou use um roteador com SQM.</p>
      </>}
    </div>}
  </section>;
}
