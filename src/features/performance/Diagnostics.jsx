import FpsReview from "./FpsReview.jsx";
import React, { useState, useEffect } from "react";
import { Activity, Gamepad2, Cpu, Monitor, MemoryStick, HardDrive, ChevronDown } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useBoost, boostLabel } from "./GameBoost.jsx";

const items=[
  ["cpu","CPU",Cpu,"Carga alta. Confira tarefas em segundo plano e repita com o jogo aberto.","/otimizacao"],
  ["gpu","GPU",Monitor,"Uso gráfico alto. Se o FPS estiver baixo, teste reduzir a resolução ou a qualidade gráfica.","/otimizacao"],
  ["ram","RAM",MemoryStick,"Pouca memória disponível. Revise os apps que mais usam RAM.","/memoria"],
  ["disk","Disco",HardDrive,"Atividade alta. Aguarde instalações e transferências terminarem e repita o teste.","/limpeza"]
];
const gib=n=>(n/1073741824).toLocaleString("pt-BR",{maximumFractionDigits:1})+" GiB";

export default function Diagnostics({memoryOnly=false}) {
  const [report,setReport]=useState(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [boost]=useBoost(!memoryOnly);
  const navigate=useNavigate();
  async function run() {
    setBusy(true); setError("");
    try {
      const r=await window.api.invoke("diagnostic:run");
      if (!r?.report) throw Error(r?.error || "Não foi possível concluir a leitura.");
      setReport(r.report);
    } catch(e) {setError(e.message);}
    finally {setBusy(false);}
  }
  useEffect(()=>{
    let live=true;
    window.api?.invoke("diagnostic:last").then(r=>{
      if (live && r?.report) setReport(prev=>prev || r.report);
      if (live && r?.running) run();
    }).catch(()=>{});
    return ()=>{live=false;};
  },[]);
  const lowSpace=Boolean(report?.storage && report.storage.percent<10);
  const attention=report && items.filter(([id])=>report[id].high);
  return <section className="rounded-2xl border border-white/10 bg-[#0f101a] p-4">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <div className="rounded-xl bg-violet-500/10 p-2.5 text-violet-300"><Activity size={20}/></div>
        <div>
          <h2 className="text-sm font-bold text-slate-100">{memoryOnly?"Diagnóstico de RAM":"Diagnóstico inteligente"}</h2>
          <p className="text-xs text-slate-400">{report?"Última leitura às "+new Date(report.at).toLocaleTimeString("pt-BR"):"Faça a leitura durante o uso que deseja avaliar."}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {!memoryOnly && <button className="btn-ghost" onClick={()=>navigate("/games")}><Gamepad2 size={15}/>Modo Partida · {boostLabel(boost)}</button>}
        <button className="btn-primary" disabled={busy} onClick={run}>{busy?"Amostrando…":report?"Medir novamente":"Analisar PC"}</button>
      </div>
    </header>
    {error && <p role="alert" className="mt-3 text-xs text-amber-300">{error}</p>}
    {report && <div className="mt-4 space-y-3 text-xs text-slate-300">
      {!memoryOnly && <>
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          {items.map(([id,label,Icon])=>{
            const m=report[id];
            return <div key={id} className="rounded-xl border border-white/5 bg-black/15 p-3">
              <div className="mb-2 flex items-center gap-2"><Icon size={15}/>{label}
                <b className={"ml-auto "+(m.high?"text-amber-300":"text-slate-100")}>{m.avg==null?"Sem leitura":m.avg+"%"}</b>
              </div>
              <div className="h-1 overflow-hidden rounded-full bg-white/5"><div className={m.high?"h-full bg-amber-400":"h-full bg-violet-400"} style={{width:(m.avg||0)+"%"}}/></div>
            </div>;
          })}
        </div>
        <p className="leading-5 text-slate-400">Médias de até quatro amostras. Sinal de atenção com carga alta em pelo menos três leituras ou pouca RAM disponível. {report.storage && "Disco do Windows · "+gib(report.storage.free)+" livres ("+report.storage.percent+"%)."}</p>
        {attention.map(([id,label,,hint,to])=><button key={id} onClick={()=>navigate(to)} className="block text-left text-amber-200 hover:underline">{label} · {hint} →</button>)}
        {lowSpace && <button onClick={()=>navigate("/limpeza")} className="block text-amber-200 hover:underline">Menos de 10% de espaço livre. Revisar limpeza →</button>}
        {!attention.length && !lowSpace && <p className="text-emerald-300">Sem pressão contínua detectada nas métricas disponíveis.</p>}
      </>}
      <details open={memoryOnly || report.ram.high} className="rounded-xl bg-white/[.03] p-3">
        <summary className="flex cursor-pointer list-none items-center gap-2 font-semibold"><MemoryStick size={15}/>RAM disponível · {gib(report.available)} de {gib(report.total)}<ChevronDown size={14} className="ml-auto"/></summary>
        <p className="mt-3 text-slate-400">Arquivo de paginação em uso · {report.pageMiB===null?"Sem leitura":gib(report.pageMiB*1048576)}. Esse valor sozinho não indica lentidão.</p>
        <div className="mt-2 flex flex-wrap gap-2">{report.apps.map(a=><span key={a.name} className="rounded-lg bg-black/20 p-2">{a.name} · {a.count} proc. · {gib(a.bytes)}</span>)}</div>
        <p className="mt-2 text-slate-400">Maiores grupos desta sessão. Os totais podem incluir memória compartilhada.</p>
      </details>
    </div>}
    {!memoryOnly && <FpsReview/>}
  </section>;
}
