import React,{useCallback,useEffect,useRef,useState} from "react";
import {Link,useSearchParams} from "react-router-dom";
import {Activity, Gauge, History, RotateCcw, TriangleAlert} from "lucide-react";
import {useTabReady} from "../hooks/useTabReady.js";
import TabLoading from "../components/TabLoading.jsx";
import {bottleneckText,compare} from "../features/benchmark/compare.mjs";
import TweakProof from "../features/benchmark/TweakProof.jsx";
import Diagnostics from "../features/performance/Diagnostics.jsx";

const duration=60;
const panel="rounded-2xl border border-white/10 bg-[#10111d] p-5";
const num=v=>Number.isFinite(v)?v.toLocaleString("pt-BR",{maximumFractionDigits:2}):"—";
const gib=n=>num(n/1073741824);
const date=at=>new Date(at).toLocaleString("pt-BR",{dateStyle:"short",timeStyle:"short"});
const measures=[
  ["avgFps","FPS médio"],["p1Low","1% Low"],["p01Low","0,1% Low"],["frameMs","Tempo médio por quadro","ms"],
  ["slowMs","Tempo por quadro · P99","ms"],["ramAvg","RAM média do PC","GiB"],["ramPeak","Pico de RAM do PC","GiB"]
];
function Change({delta,lower}) {
  if (!Number.isFinite(delta)) return "—";
  const color=Math.abs(delta)<0.05?"text-slate-400":(lower?delta<0:delta>0)?"text-emerald-300":"text-amber-300";
  return <span className={color}>{delta>0?"+":""}{num(delta)}%</span>;
}

function Result({entry,slot,capture,onRun,disabled}) {
  const base=slot==="antes";
  return <article className={panel}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-sm font-semibold text-slate-100">{base?"01 · Antes":"02 · Depois"}</h2>
      <span className="text-xs text-slate-400">{entry?date(entry.at)+" · "+num(entry.samples)+" quadros":"Aguardando teste"}</span>
    </div>
    <div className="my-5 grid grid-cols-3 gap-2">
      {measures.slice(0,3).map(([key,name])=><div key={key} className="rounded-lg bg-black/20 p-2.5">
        <p className="text-xs text-slate-400">{name}</p>
        <p className="mt-1 text-xl font-bold tabular-nums text-white">{num(entry?.[key])}</p>
      </div>)}
    </div>
    {entry && <p className="mb-3 text-xs text-slate-400">{num(entry.frameMs)} ms por quadro · {gib(entry.ramAvg)} GiB de RAM média</p>}
    <button className={base?"btn-ghost w-full":"btn-primary w-full"} disabled={disabled||!!capture} onClick={()=>onRun(slot)}>
      {capture?.slot===slot?"Captura em andamento":base?entry?"Refazer base e iniciar novo par":"Iniciar teste base":"Medir após a mudança"}
    </button>
  </article>;
}

export default function Benchmark() {
  const [params]=useSearchParams();
  const query=params.get("exe");
  const [exe,select]=useState("");
  const [data,setData]=useState(null);
  const [capture,setCapture]=useState(null);
  const [error,say]=useState("");
  const mounted=useRef(true);
  const sequence=useRef(0);
  const load=useCallback(async(action="get",target)=>{
    const token=++sequence.current;
    try {
      const res=await window.api.invoke("benchmark:history",{action,exe:target});
      if (!mounted.current||token!==sequence.current) return;
      if (!res?.ok) throw Error(res?.error||"Histórico indisponível.");
      setData(res);
      setCapture(res.active);
      select(prev=>res.active?.exe || (res.games.some(g=>g.exe===prev)?prev:res.games.find(g=>g.exe===query)?.exe||res.games.find(g=>g.label==="Fortnite")?.exe||res.games[0]?.exe||""));
    } catch(e) {if(mounted.current) say(e.message);}
  },[query]);
  const {ready}=useTabReady("benchmark",null,{isReady:!!data||!!error});
  useEffect(()=>{
    mounted.current=true;
    load();
    const off=window.api?.on?.("benchmark:progress",event=>{
      if (event.finished) {
        setCapture(null);
        say(event.error||"");
        load();
      } else setCapture(event);
    });
    return ()=>{mounted.current=false;off?.();};
  },[load]);
  useEffect(()=>{
    if(query && !capture && data?.games.some(g=>g.exe===query)) select(query);
  },[query]);
  const pair=data?.pairs[exe];
  const before=pair?.before,after=pair?.after;
  const report=compare(before,after);
  const limit=bottleneckText(after||before);
  const history=data?.history.filter(x=>x.exe===exe)||[];
  async function start(slot) {
    if (capture || !exe) return;
    say("");
    setCapture({slot,remaining:duration});
    try {
      const result=await window.api.invoke("benchmark:start-presentmon",{exe,duration,slot});
      if (mounted.current && !result?.success) say(result?.error || "Falha na captura.");
    } catch { if(mounted.current) say("Não foi possível iniciar a captura."); }
    finally {if(mounted.current) {setCapture(null);load();}}
  }
  if ((!ready || !data) && !error) return <TabLoading fullHeight heading="Benchmark FPS" title="Preparando Benchmark FPS" message="Carregando histórico e motor PresentMon…"/>;
  return <div className="mx-auto w-full max-w-[1500px] space-y-4 p-4 pb-12 text-slate-300">
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div><p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-violet-300"><Gauge size={15}/>PresentMon</p>
      <h1 className="mt-1 text-2xl font-bold text-white">Benchmark FPS</h1></div>
      <select aria-label="Jogo do benchmark" value={exe} disabled={!!capture||!data} onChange={e=>{select(e.target.value);say("");}}
        className="max-w-full rounded-xl border border-white/10 bg-[#141523] p-3 text-sm text-slate-100">
        {data?.games.map(g=><option key={g.exe} value={g.exe}>{g.label} · {g.exe}</option>)}
      </select>
    </header>
    <section className={panel+" text-sm leading-6"}>
      <h2 className="font-semibold text-white">Duas capturas de {duration} segundos na mesma cena</h2>
      <p className="mt-1 text-slate-400">Abra o painel como administrador e aqueça o jogo. Inicie a base e volte ao jogo em 5 s. Mude apenas um ajuste, repita o trecho e mantenha o mesmo limite de FPS e resolução.</p>
      <p className="mt-1 text-xs text-slate-400">A base fica salva ao trocar de aba ou reiniciar. Refazer a base substitui o par atual deste executável.</p>
    </section>
    {error && <div role="alert" className="rounded-xl border border-amber-400/20 bg-amber-500/5 p-4 text-sm text-amber-200">
      {error} {!data && <button className="btn-ghost" onClick={()=>load()}>Tentar novamente</button>}
    </div>}
    {capture && <section className="rounded-xl border border-violet-400/30 bg-violet-500/10 p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-violet-200"><Activity size={16}/>{capture.lead?"Volte ao jogo · "+capture.lead+" s":"Capturando · "+capture.remaining+" s restantes"}</span>
        <button className="btn-ghost" onClick={()=>load("cancel",exe)}>Cancelar captura</button>
      </div>
      <progress className="my-3 h-1 w-full accent-violet-400" max={duration} value={duration-capture.remaining}/>
      <p className="text-xs text-slate-300">{capture.liveFps!=null?num(capture.liveFps)+" FPS recentes":"Aguardando quadros"} · {num(capture.samples)} quadros · {gib(capture.ramUsed)} GiB de RAM usada pelo PC</p>
    </section>}
    {report?.regression && <section role="alert" className="rounded-xl border border-amber-400/30 bg-amber-400/5 p-4 text-sm leading-6 text-amber-100">
      <h2 className="flex items-center gap-2 font-bold"><TriangleAlert size={16}/>Possível perda de desempenho</h2>
      O alerta dispara com queda de pelo menos 5% no FPS médio ou 10% no 1% Low. Repita a cena para confirmar antes de restaurar um ajuste.
      <Link to="/recuperacao?categoria=fps" className="mt-2 block font-semibold underline">Revisar mudanças de FPS</Link>
    </section>}
    <section className="grid gap-4 lg:grid-cols-2">
      <Result entry={before} slot="antes" capture={capture} onRun={start} disabled={!exe}/>
      <Result entry={after} slot="depois" capture={capture} onRun={start} disabled={!before||before.duration!==duration}/>
    </section>
    {report && <section className={panel}>
      <h2 className="font-semibold text-white">Comparação automática</h2>
      <div className="mt-3 overflow-x-auto"><table className="w-full text-right text-sm tabular-nums">
        <thead><tr className="text-xs text-slate-400"><th className="py-2 text-left">Métrica</th><th>Antes</th><th>Depois</th><th>Variação</th></tr></thead>
        <tbody>{measures.map(([key,label,unit])=><tr key={key} className="border-t border-white/5">
          <td className="py-2.5 text-left">{label} {unit&&"("+unit+")"}</td>
          {[before,after].map(entry=><td key={entry.id}>{unit==="GiB"?gib(entry[key]):num(entry[key])}</td>)}
          <td><Change delta={report.delta[key]} lower={!!unit}/></td>
        </tr>)}</tbody>
      </table></div>
    </section>}
    {limit && <section className={panel}>
      <p className="text-xs text-slate-400">O que segurou o FPS nesta cena</p>
      <h2 className="mt-1 text-lg font-bold text-white">{limit[0]}</h2>
      <p className="mt-1 text-sm leading-6 text-slate-300">{limit[1]}</p>
    </section>}
    <TweakProof before={before} after={after} report={report} capturing={!!capture} onMeasure={start}/>
    {before && !capture && <button className="btn-ghost" onClick={()=>{say("");load("clear",exe);}}><RotateCcw size={14}/>Limpar par atual</button>}
    <section className={panel}>
      <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-white"><History size={16}/>Histórico do jogo · VIP</h2>
      {!data?.vip?<p className="text-xs text-slate-400">O último par fica disponível para todos. Com VIP, guarde até 100 capturas no total neste PC.</p>:
        !history.length?<p className="text-xs text-slate-400">Nenhuma captura salva para este jogo.</p>:
          <div className="max-h-64 overflow-y-auto">{history.map(row=><div key={row.id} className="flex flex-wrap justify-between gap-2 border-t border-white/5 py-2 text-xs">
            <span>{date(row.at)} · {row.slot} · {row.duration} s</span>
            <span>{num(row.avgFps)} FPS · 1% Low {num(row.p1Low)} · {num(row.frameMs)} ms · {gib(row.ramAvg)} GiB</span>
          </div>)}</div>}
    </section>
    <Diagnostics/>
    <p className="text-xs leading-5 text-slate-400">FPS calculado pelo tempo entre apresentações na cadeia principal. Os lows usam a média dos intervalos mais lentos. O 0,1% Low exige mil quadros. RAM inclui todo o PC e pode variar com outros apps.</p>
  </div>;
}
