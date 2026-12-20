import React,{useEffect,useState} from "react";
import { useNavigate } from "react-router-dom";
import { Timer, ShieldCheck, ArrowUpRight, Crosshair, Activity } from "lucide-react";
import { compare } from "../benchmark/compare.mjs";

export default function GamerHub(){
  const nav=useNavigate();
  const [last,setLast]=useState(null);
  useEffect(()=>{
    let live=true;
    window.api?.invoke("benchmark:history").then(r=>{
      if(!live || !r?.ok)return;
      const latest=Object.values(r.pairs).sort((a,b)=>(b.after||b.before).at-(a.after||a.before).at)[0];
      if(!latest)return;
      const {before,after}=latest;
      setLast({name:r.games.find(g=>g.exe===before.exe)?.label||before.exe,
        exe:before.exe,fps:(after||before).avgFps,report:compare(before,after)});
    }).catch(()=>{});
    return ()=>{live=false;};
  },[]);
  const regression=last?.report?.regression;
  const delta=last?.report?.delta.avgFps;
  const shortcuts=[
    [Timer,"Benchmark FPS",last?last.name+" · "+Math.round(last.fps)+" FPS":"Medir antes e depois",last?"/benchmark?exe="+encodeURIComponent(last.exe):"/benchmark"],
    [Crosshair,"Fortnite","Perfis gráficos","/games?fortnite=1"],
    [Activity,"Rede","Monitor de conexão","/network-cleanup"],
    [ShieldCheck,"Recuperação",regression?"Revisar queda de FPS":"Histórico e backups",regression?"/recuperacao?categoria=fps":"/recuperacao"]
  ];
  return <section aria-label="Atalhos de desempenho">
    <div className="home-shortcuts grid grid-cols-2 gap-2.5 xl:grid-cols-4">
      {shortcuts.map(([Icon,name,detail,url])=><button key={name} onClick={()=>nav(url)}
        className="group flex min-w-0 items-center gap-3 rounded-2xl border border-[var(--border-color)] px-4 py-3 text-left transition-colors hover:border-violet-400/60">
        <span className="rounded-xl p-2.5"><Icon size={19}/></span>
        <span className="min-w-0 flex-1"><b className="block truncate text-sm text-[var(--text-primary)]">{name}</b>
          <span className="block truncate text-xs text-[var(--text-secondary)]" title={detail}>{detail}</span></span>
        <ArrowUpRight size={14} className="shrink-0 text-[var(--text-muted)] group-hover:text-violet-400"/>
      </button>)}
    </div>
    {last?.report && <p className={"mt-2 rounded-lg px-3 py-2 text-xs "+(regression?"bg-amber-400/10 text-amber-300":"bg-violet-500/10 text-[var(--text-primary)]")}>
      Última comparação · {last.name} · média {delta?.toFixed(1)}% · 1% Low {last.report.delta.p1Low?.toFixed(1)}%
      {regression && " · Queda detectada. Repita a mesma cena antes de reverter ajustes."}
    </p>}
  </section>;
}
