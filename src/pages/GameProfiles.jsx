import React,{useEffect,useRef,useState} from "react";
import {useNavigate,useSearchParams} from "react-router-dom";
import {Plus,Search,ChevronDown,HardDrive,Gamepad2,Monitor,Gauge,FolderSearch,RefreshCw,CheckCircle2} from "lucide-react";
import Fortnite from "../features/performance/Fortnite.jsx";
import GameBoost from "../features/performance/GameBoost.jsx";
import GameVideo from "../features/performance/GameVideo.jsx";
import TabLoading from "../components/TabLoading.jsx";

const art={
  fortnite:["FN","#5eb6ff"],cs2:["CS2","#ffb15d"],valorant:["V","#ff6979"],apex:["APX","#ff8066"],
  cod:["COD","#a5c778"],overwatch:["OW","#ffba67"],minecraft:["MC","#90d086"],roblox:["R","#93acff"],
  lol:["LoL","#d6b87b"],gta5:["V","#5ed49c"],r6:["R6","#a1c8ff"],rocketleague:["RL","#7bbcff"],
  rust:["R","#f4825c"],pubg:["PUBG","#e5bb76"]
};
function Cover({id}){
  const mark=art[id]?.[0] || "";
  return <div aria-hidden="true" className="relative flex h-16 w-24 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-white/10"
    style={{color:"var(--text-primary)",background:"var(--surface-secondary)"}}>
    <div className="absolute inset-y-0 right-3 w-4 -skew-x-[26deg] border-x-[5px] opacity-20" style={{borderColor:"currentColor"}}/>
    {mark?<span className="relative text-xl font-black italic tracking-tighter">{mark}</span>:<Gamepad2 size={24}/>}
  </div>;
}

function GameRow({game,instances,open,onOpen,update}){
  const nav=useNavigate();
  const [chosen,select]=useState(""),[confirm,ask]=useState(false),[busy,wait]=useState(false),[msg,say]=useState("");
  const instance=instances.find(i=>i.installId===chosen)||instances[0];
  const custom=game.id.startsWith("custom-");
  const exe=instance?.exe||game.executables?.[0];
  const match=game.executables?.find(n=>n.toLowerCase()===exe?.toLowerCase());
  const shared=exe?.toLowerCase()==="javaw.exe";
  async function gpu(){
    wait(true);say("");
    try{
      const action=game.optimized?"revert":"apply";
      const r=await window.api.invoke("games:apply",{gameId:game.id,action,installId:instance?.installId});
      if(r?.cancelled)return;
      if(!r?.ok)throw Error(r?.error||"Preferência indisponível.");
      update(game.id,!game.optimized);say(r.message);
    }catch(e){say(e.message);}
    finally{wait(false);ask(false);}
  }
  return <article className={"rounded-2xl border transition-colors "+(open?"border-violet-400/50 bg-[#10111d]":"border-white/[.09] bg-[#0e0f19] hover:border-white/20")}>
    <button type="button" aria-expanded={open} onClick={()=>{onOpen();ask(false);}} className="flex w-full items-center gap-4 rounded-2xl p-4 text-left">
      <Cover id={game.id}/>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-base font-semibold text-white">{game.name}</span>
        <span className="mt-1 block truncate text-xs text-slate-400">{instance?instance.source+" · "+instance.path.slice(0,2)+(instances.length>1?" · "+instances.length+" instalações":""):game.publisher+" · "+game.category}
          {game.optimized&&" · GPU configurada"}</span>
      </span>
      {instance&&<span className="hidden items-center gap-1.5 text-xs text-emerald-300 md:flex"><CheckCircle2 size={14}/>Instalado</span>}
      <span className="flex items-center gap-2 text-xs font-medium text-violet-200">{open?"Recolher":custom?"Detalhes":"Ver perfis"}<ChevronDown size={16} className={open?"rotate-180":""}/></span>
    </button>
    {open&&<div className="mx-4 space-y-4 border-t border-white/10 py-5">
      {game.legacy&&<p className="rounded-lg border border-amber-500/20 p-3 text-xs text-amber-200">Preferências antigas de prioridade detectadas. Confira a Recuperação antes de comparar o FPS.</p>}
      {instances.length>1&&<select className="w-full rounded-lg bg-slate-900 p-2 text-sm" aria-label="Escolher instalação" value={instance.installId} disabled={busy}
        onChange={e=>{select(e.target.value);ask(false);say("");}}>
        {instances.map(i=><option key={i.installId} value={i.installId}>{i.name} · {i.path}</option>)}
      </select>}
      {custom?<p className="text-sm text-slate-300">Jogo adicionado manualmente. Ainda não há um preset validado para este executável.</p>:
        game.id==="fortnite"?<Fortnite detected={!!instance}/>:<GameVideo key={instance?.installId||game.id} gameId={game.id} installId={instance?.installId}/>}
      {instance&&<p className="flex items-center gap-2 break-all text-xs text-slate-400"><HardDrive size={14}/>{instance.path}</p>}
      {!custom&&<div className="flex flex-wrap items-center gap-3 border-t border-white/10 pt-4">
        {match&&!shared&&game.id!=="fortnite"&&<button className="btn-ghost" onClick={()=>nav("/benchmark?exe="+encodeURIComponent(match))}><Gauge size={15}/>Medir FPS</button>}
        {confirm?<><span className="text-sm text-slate-200">{game.optimized?"Restaurar a preferência de GPU do executável salvo?":"Usar a GPU de alto desempenho para "+exe+"?"}</span>
          <button className="btn-primary" onClick={gpu} disabled={busy}>Confirmar</button><button className="btn-ghost" disabled={busy} onClick={()=>ask(false)}>Cancelar</button></>:
          (game.optimized||instance&&match&&!shared)&&<button className="btn-ghost" onClick={()=>ask(true)}><Monitor size={15}/>{game.optimized?"Restaurar GPU":"Usar GPU de alto desempenho"}</button>}
        {shared&&<span className="text-xs text-slate-400">O Java compartilhado fica fora dos ajustes de GPU e captura.</span>}
        {msg&&<span role="status" className="text-xs text-slate-300">{msg}</span>}
      </div>}
    </div>}
  </article>;
}

export default function GameProfiles(){
  const [params,setParams]=useSearchParams();
  const [games,setGames]=useState([]), [installs,setInstalls]=useState([]), [cpu,setCpu]=useState(null);
  const [query,search]=useState(""),[catalog,show]=useState(false),[filter,status]=useState("all"),[category,group]=useState("");
  const [notice,say]=useState(""), [progress,report]=useState(null),[busy,work]=useState("initial");
  const active=useRef(false);
  const expanded=params.has("fortnite")?"fortnite":params.get("game");
  async function scan(mode){
    if(active.current)return;
    active.current=true;work(mode);say("");report(null);
    try{
      const metadata=window.api.invoke("games:list",{force:mode==="refresh"}).then(list=>{
        if(!list?.games)throw Error("Catálogo indisponível.");
        setGames(list.games);setCpu(list.cpu);
        if(mode==="initial")work("detecting");
      });
      const [,result]=await Promise.all([metadata,
        window.api.invoke(mode==="add"?"games:add":"games:discover",{deep:mode==="deep",force:mode!=="initial"})]);
      if(!result?.ok)throw Error(result?.error||"Busca indisponível.");
      setInstalls(result.installations);
      if(result.cancelled)say(mode==="add"?"Seleção cancelada.":"Busca cancelada. Biblioteca preservada.");
      else if(mode!=="initial"){say(result.installations.length+" instalação(ões) encontrada(s).");show(false);search("");status("all");group("");}
    }catch(e){say(e.message);}
    finally{active.current=false;work("");report(null);}
  }
  useEffect(()=>{
    const off=window.api.on("games:discovery-progress",p=>{if(active.current)report(p);});
    scan("initial");
    return ()=>{off?.();if(active.current)window.api.invoke("games:cancel-discovery").catch(()=>{});};
  },[]);
  const ids=new Set(installs.map(i=>i.gameId));
  const extras=installs.filter(i=>i.gameId.startsWith("custom-")).map(i=>({id:i.gameId,name:i.name,category:"Manual"}));
  const rows=[...games,...extras].sort((a,b)=>Number(ids.has(b.id))-Number(ids.has(a.id))||a.name.localeCompare(b.name,"pt-BR"));
  const visible=rows.filter(g=>(ids.has(g.id)||g.optimized||catalog||g.id===expanded)&&
    (!category||g.category===category)&&(filter==="all"||!!g.optimized===(filter==="active"))&&
    [g.name,g.publisher,g.category,...(g.executables||[])].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  useEffect(()=>{if(expanded&&games.length)document.getElementById("game-"+expanded)?.scrollIntoView({block:"start"});},[expanded,games.length]);
  if(busy==="initial")return <TabLoading fullHeight heading="Meus jogos" title="Preparando biblioteca" message="Procurando jogos nos discos e nas bibliotecas locais…"/>;
  return <section className="mx-auto max-w-6xl space-y-5 pb-8">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-2xl font-bold text-white">Meus jogos</h1>
        <p className="mt-1 text-sm text-slate-400">{ids.size} instalados · Selecione um jogo para ver os perfis gráficos.</p></div>
      <button disabled={!!busy} onClick={()=>scan("add")} className="btn-ghost"><Plus size={16}/>Adicionar jogo</button>
    </header>
    <div className="rounded-2xl border border-white/10 bg-[#10111b] p-5 text-center">
      <div className="flex flex-wrap items-center justify-center gap-3">
        <button className="btn-primary !min-h-12 !px-7" disabled={!!busy} onClick={()=>scan("refresh")}><RefreshCw size={17} className={busy?"animate-spin":""}/>{busy?"Verificando…":"Buscar jogos"}</button>
        {(busy==="deep"||busy==="detecting")?<button className="btn-ghost" onClick={()=>window.api.invoke("games:cancel-discovery")}>Cancelar busca</button>:
          <button disabled={!!busy} className="btn-ghost" onClick={()=>scan("deep")}><FolderSearch size={16}/>Busca profunda</button>}
      </div>
      <p role="status" className="mt-3 text-xs text-slate-400">{progress?progress.drive+" · "+progress.scanned+" pastas · "+progress.found+" encontrados":notice||"A busca profunda percorre os discos locais e pode levar alguns minutos."}</p>
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <label className="flex min-w-44 flex-1 items-center gap-2 rounded-xl border border-white/10 px-3 text-slate-400"><Search size={15}/>
        <input value={query} onChange={e=>search(e.target.value)} placeholder="Buscar jogo" className="min-w-0 flex-1 bg-transparent py-2.5 text-sm text-white outline-none"/></label>
      <select className="rounded-lg border border-white/10 bg-[#11121b] p-2.5 text-sm text-slate-200" aria-label="Categoria" value={category} onChange={e=>group(e.target.value)}>
        <option value="">Categorias</option>{Array.from(new Set(rows.map(g=>g.category))).map(c=><option key={c}>{c}</option>)}</select>
      <select className="rounded-lg border border-white/10 bg-[#11121b] p-2.5 text-sm text-slate-200" aria-label="Preferência de GPU" value={filter} onChange={e=>status(e.target.value)}>
        <option value="all">Todas as GPUs</option><option value="active">GPU configurada</option><option value="pending">Sem ajuste</option></select>
      <button className="btn-ghost" aria-pressed={catalog} onClick={()=>{show(!catalog);setParams({},{replace:true});}}>{catalog?"Somente instalados":"Ver catálogo"}</button>
    </div>
    <div className="space-y-3">
      {!visible.length&&<div className="rounded-xl border border-dashed border-white/10 p-8 text-center text-sm text-slate-400">{busy?"Procurando jogos instalados…":"Nenhum jogo nesta seleção. Abra o catálogo ou adicione um executável."}</div>}
      {visible.map(g=><div id={"game-"+g.id} key={g.id} className="scroll-mt-4">
        <GameRow game={g} instances={installs.filter(i=>i.gameId===g.id)} open={g.id===expanded}
          onOpen={()=>setParams(g.id===expanded?{}:{game:g.id},{replace:true})}
          update={(id,optimized)=>setGames(list=>list.map(v=>v.id===id?{...v,optimized}:v))}/>
      </div>)}
    </div>
    {cpu?.isX3D&&<p className="text-xs text-slate-400">AMD 3D V-Cache · {cpu.name}</p>}
    <GameBoost/>
  </section>;
}
