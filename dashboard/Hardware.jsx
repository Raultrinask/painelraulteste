import React, { useEffect, useState } from "react";
import { Cpu, Monitor, CircuitBoard, HardDrive } from "lucide-react";
import DiagnosticView from "../src/components/DiagnosticView.jsx";

const percent = n => Number.isFinite(n) ? Math.round(n) + "%" : "Sem leitura";

export function Hardware({ activity }) {
  const [info, setInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    (async () => {
      try {
        const result = await window.__TAURI__.core.invoke("hardware_info");
        if (active) setInfo(result);
      } catch {
        if (active) setInfo(null);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [revision]);

  const fallback = loading ? "Lendo…" : "Sem leitura";
  const fields = [
    [Cpu, "Processador", info?.cpu, info?.logical ? info.logical + " processadores lógicos" : fallback],
    [Monitor, "GPU · motor 3D mais ativo", info?.gpus?.join(" · "), percent(activity?.gpu)],
    [HardDrive, "Disco do sistema · atividade", info?.os, percent(activity?.disk)],
    [CircuitBoard, "Placa-mãe", info?.board, "BIOS · " + (info?.bios || fallback)],
  ];
  return <section className="space-y-2">
    <header className="flex items-center justify-between">
      <h2 className="text-[10px] font-bold uppercase tracking-wider text-[#696979]">Hardware</h2>
      <button className="text-xs text-slate-400 hover:text-white" disabled={loading}
        onClick={() => setRevision(v => v + 1)}>Atualizar hardware</button>
    </header>
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
      {fields.map(([Icon, title, name, detail]) =>
        <article key={title} className="rounded-2xl bg-[#0e0f14] border border-[#1c1e26] p-3.5 flex flex-col gap-2">
          <h3 className="flex items-center gap-2 text-xs text-slate-400"><Icon size={15}/>{title}</h3>
          <p className="text-sm font-semibold break-words">{name || fallback}</p>
          <p className="mt-auto text-xs text-slate-400">{detail}</p>
        </article>)}
    </div>
  </section>;
}

export function Diagnostic() {
  const [report, setReport] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      setReport(await window.__TAURI__.core.invoke("diagnostic_run"));
    } catch {
      setError("Não foi possível concluir a medição. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }
  return <DiagnosticView report={report} busy={busy} error={error} run={run}/>;
}
