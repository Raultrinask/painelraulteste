import React from "react";
import { Activity, Cpu, Monitor, MemoryStick, HardDrive, ChevronDown } from "lucide-react";

const items=[
  ["cpu","CPU",Cpu,"Carga alta. Confira tarefas em segundo plano e repita com o jogo aberto.","/otimizacao"],
  ["gpu","GPU",Monitor,"Uso gráfico alto. Se o FPS estiver baixo, teste reduzir a resolução ou a qualidade gráfica.","/otimizacao"],
  ["ram","RAM",MemoryStick,"Pouca memória disponível. Revise os apps que mais usam RAM.","/memoria"],
  ["disk","Disco",HardDrive,"Atividade alta. Aguarde instalações e transferências terminarem e repita o teste.","/limpeza"]
];
const gib=n=>(n/1073741824).toLocaleString("pt-BR",{maximumFractionDigits:1})+" GiB";

export default function DiagnosticView({ report, busy, error, run, memoryOnly=false, navigate, actions, children }) {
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
        {actions}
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
        <p className="leading-5 text-slate-400">Médias de até quatro amostras. Sinal de atenção com carga alta em pelo menos três leituras ou pouca RAM disponível. {report.storage && "Disco do sistema · "+gib(report.storage.free)+" livres ("+report.storage.percent+"%)."}</p>
        {attention.map(([id,label,,hint,to])=>!navigate ? <p className="text-amber-200" key={id}>{label} · {hint}</p> : <button key={id} onClick={()=>navigate(to)} className="block text-left text-amber-200 hover:underline">{label} · {hint} →</button>)}
        {lowSpace && !navigate && <p className="text-amber-200">Menos de 10% de espaço livre no disco do sistema.</p>}
        {lowSpace && navigate && <button onClick={()=>navigate("/limpeza")} className="block text-amber-200 hover:underline">Menos de 10% de espaço livre. Revisar limpeza →</button>}
        {!navigate && items.some(([id]) => report[id].count < 3) &&
          <p className="text-slate-400">Amostras insuficientes para avaliar {items.filter(([id]) => report[id].count < 3).map(([,label]) => label).join(", ")}.</p>}
        {!attention.length && !lowSpace && (navigate || items.every(([id]) => report[id].count >= 3)) && <p className="text-emerald-300">Sem pressão contínua detectada nas métricas disponíveis.</p>}
      </>}
      <details open={memoryOnly || report.ram.high} className="rounded-xl bg-white/[.03] p-3">
        <summary className="flex cursor-pointer list-none items-center gap-2 font-semibold"><MemoryStick size={15}/>RAM disponível · {gib(report.available)} de {gib(report.total)}<ChevronDown size={14} className="ml-auto"/></summary>
        <p className="mt-3 text-slate-400">Arquivo de paginação em uso · {report.pageMiB===null?"Sem leitura":gib(report.pageMiB*1048576)}. Esse valor sozinho não indica lentidão.</p>
        <div className="mt-2 flex flex-wrap gap-2">{report.apps.map(a=><span key={a.name} className="rounded-lg bg-black/20 p-2">{a.name} · {a.count} proc. · {gib(a.bytes)}</span>)}</div>
        {!navigate && !report.apps.length && <p>Sem leitura de processos desta sessão.</p>}
        <p className="mt-2 text-slate-400">Maiores grupos desta sessão. Os totais podem incluir memória compartilhada.</p>
      </details>
    </div>}
    {children}
  </section>;
}
