import React, { useEffect, useRef, useState } from "react";
import { Activity, Play, Square } from "lucide-react";
import { observeVisible } from "../../lib/economy.js";

const units=(n,unit=" ms")=>Number.isFinite(n)?n.toLocaleString("pt-BR")+unit:"—";
const ms=n=>units(n);

function Trace({series}) {
  const ceiling=Math.max(20,...series.map(x=>x||0));
  const x=i=>12+(29-series.length+1+i)*20;
  const y=n=>82-72*n/ceiling;
  return <svg className="h-24 w-full" role="img" aria-label="Últimas 30 consultas. Marcas vermelhas indicam ausência de resposta."
    viewBox="0 0 604 100" preserveAspectRatio="none">
    {[10,34,58,82].map(h=><path key={h} d={"M0 "+h+"H604"} stroke="currentColor" opacity=".09" strokeDasharray="4 4"/>)}
    {series.map((n,i)=>n===null
      ? <path key={i} d={"M"+x(i)+" 76v12"} stroke="#fb7185" strokeWidth="3"/>
      : <g key={i}>
        {Number.isFinite(series[i-1]) && <line x1={x(i-1)} x2={x(i)} y1={y(series[i-1])} y2={y(n)} stroke="#a78bfa" strokeWidth="2"/>}
        <circle cx={x(i)} cy={y(n)} r="3" fill="#a78bfa"><title>{ms(n)}</title></circle>
      </g>)}
  </svg>;
}

export default function NetworkMonitor({game,region,custom,busy,api=window.api,interfaceTraffic=false}) {
  const [session,setSession]=useState("");
  const [report,setReport]=useState(null);
  const [history,setHistory]=useState([]);
  const [error,setError]=useState("");
  const liveHistory=useRef(false);
  const gameId=game?.id, regionId=region?.id;

  useEffect(()=>{
    let live=true;
    liveHistory.current=false;
    if (!gameId || custom) return;
    api.invoke("network:monitor-history",{gameId}).then(res=>{
      if (!live || liveHistory.current) return;
      if (res?.ok) setHistory(res.rows);
      else setError(res?.error||"Histórico indisponível.");
    }).catch(()=>{if(live)setError("Histórico indisponível.");});
    return ()=>{live=false;};
  },[gameId,custom,api]);

  useEffect(()=>{
    if (!session || custom || busy) return;
    let live=true;
    const stop=observeVisible(async()=>{
      try {
        const data=await api.invoke("network:monitor-sample",{sessionId:session,gameId,regionId});
        if (!live || data?.retry) return;
        if (!data?.ok) throw Error(data?.error||"Falha ao consultar a rota.");
        setReport(data);
        setError(data.warning||"");
        if (data.history) {
          liveHistory.current=true;
          setHistory(data.history);
        }
      } catch (e) {
        if (live) {setSession("");setError(e.message);}
      }
    },2200);
    return ()=>{live=false;stop();};
  },[session,custom,busy,gameId,regionId,api]);

  if (!gameId || !regionId || custom) return null;
  const s=report?.summary, remote=s?.remote, local=s?.local;
  const running=!!session;
  function toggle(){
    if (running) return setSession("");
    setReport(null);
    setError("");
    setSession(crypto.randomUUID());
  }
  return <section className="min-w-0 rounded-2xl border border-white/10 bg-[#10101c] p-5 text-xs text-slate-300">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <h3 className="flex items-center gap-2 text-sm font-bold text-white">
          <Activity size={17} className={running&&!busy?"text-emerald-300":"text-violet-300"}/>Monitor de conexão · {game.name}
        </h3>
        <p className="mt-2 break-words text-slate-400">{region.name} · {region.host}</p>
      </div>
      <button type="button" disabled={busy&&!running} onClick={toggle}
        className={running?"btn-ghost":"btn-primary"}>
        {running?<Square size={13}/>:<Play size={13}/>}{running?"Parar monitor":"Iniciar monitor"}
      </button>
    </header>
    <p className="mt-3 leading-5 text-slate-400">Ping ICMP ao destino de referência. O servidor da partida pode ser outro. {interfaceTraffic ? "A coleta pausa quando a página fica oculta." : "O monitor pausa ao minimizar o painel ou executar outro teste de rota."}</p>
    {running && (busy || !s) && <p role="status" className="mt-2 text-violet-300">{busy?"Pausado durante o teste de rota.":"Consultando destino e roteador…"}</p>}
    {error && <p role="alert" className="mt-2 text-amber-200">{error}</p>}
    {s && <div className="mt-4 space-y-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[["Ping",ms(remote.last)],["Jitter",ms(remote.jitter)],["Perda ICMP",units(remote.loss,"%")],["P95",ms(remote.p95)]].map(([label,v])=>
          <div key={label} className="rounded-xl border border-white/5 bg-black/15 p-3">
            <span className="text-slate-400">{label}</span><b className="mt-1 block text-base text-white">{v}</b>
          </div>)}
      </div>
      <div className="rounded-xl bg-black/15 px-3 pt-2">
        <div className="flex flex-wrap justify-between gap-2 text-slate-400">
          <span>Respostas · {remote.n}/{remote.attempts} · {new Date(s.at).toLocaleTimeString("pt-BR")}</span>
          <span>Mediana · {ms(remote.median)}</span>
        </div>
        <Trace series={report.series}/>
      </div>
      <p className="leading-5">{s.medium} · Roteador {ms(local.last)} · {interfaceTraffic ? "Tráfego da interface" : "Tráfego total do PC"} {units(s.mbps," Mb/s")}</p>
      {remote.n===0 && <p className="text-amber-200">Sem resposta ICMP. O destino pode bloquear ping. {interfaceTraffic ? "O cartão de ping mede TCP em outro destino." : "Use o teste de latência acima para conferir a conexão TCP."}</p>}
      {s.localAlert && <p className="text-amber-200">Oscilação até o roteador. {s.medium==="Wi-Fi"?"Compare com cabo ou aproxime-se do ponto de acesso.":"Confira o enlace local e repita o teste."}</p>}
      {s.congestion && <p className="text-amber-200">Possível congestionamento. O tráfego e o ping subiram juntos por três leituras. Pause transferências e compare.</p>}
      {remote.n>0 && remote.attempts>=6 && !s.localAlert && !s.congestion && (remote.jitter>=15 || remote.loss>=10) &&
        <p className="text-amber-200">Oscilação no destino. {interfaceTraffic ? "Compare com outra região." : "Use a comparação de rotas acima para verificar se as referências também oscilam."}</p>}
      <p className="text-slate-400">Janela de até 30 consultas. Jitter é a média da diferença absoluta entre respostas consecutivas. A escala do gráfico se adapta ao maior ping. Vermelho indica ausência de resposta.</p>
    </div>}
    <details className="mt-4 border-t border-white/10 pt-3">
      <summary className="cursor-pointer font-semibold">Histórico de {game.name} · {history.length}/10</summary>
      <p className="my-2 text-slate-400">As últimas dez sessões com três ou mais consultas ficam neste PC. Cada linha resume a janela final.</p>
      {history.map(row=><div className="flex flex-wrap justify-between gap-2 border-t border-white/5 py-2" key={row.id}>
        <span>{new Date(row.at).toLocaleString("pt-BR")} · {game.regions.find(r=>r.id===row.regionId)?.name}</span>
        <span>Mediana {ms(row.median)} · jitter {ms(row.jitter)} · perda {units(row.loss,"%")} · {row.n}/{row.attempts}</span>
      </div>)}
    </details>
  </section>;
}
