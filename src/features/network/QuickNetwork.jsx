import React,{useEffect,useState} from "react";
import {Activity,CheckCircle2,ChevronDown,Globe2,TriangleAlert} from "lucide-react";
import {VipBadge} from "../../components/VipFeatureLock.jsx";

const card="rounded-2xl border border-violet-400/20 bg-[#10101c] p-5 text-sm text-slate-200";
const ms=n=>Number.isFinite(n)?n.toLocaleString("pt-BR")+" ms":"Sem leitura";

function Advanced({label,open,toggle,disabled,children}) {
  return <section>
    <button type="button" className="btn-ghost !flex mx-auto" title={label} aria-expanded={open} onClick={()=>toggle(!open)} disabled={disabled}>
      <ChevronDown size={15} className={open?"rotate-180":""}/>{open?"Mostrar menos":"Mostrar mais informações"}
    </button>
    {open && <div className="mt-3">{children}</div>}
  </section>;
}

export function QuickDns({test,allowed,changing,review,select,dns,applied,confirmed,adapterName,children}) {
  const [open,toggle]=useState(false);
  const {report,running,progress}=test;
  const best=report?.recommended;
  const configured=best && dns?.[0]===best.primary && dns?.[1]===best.secondary;
  return <>
    <article className={card}>
      <header className="flex flex-col items-center justify-center gap-5 py-4 text-center">
        <div className="max-w-xl">
          <h2 className="flex items-center justify-center gap-2 text-lg font-semibold text-white"><Globe2 size={18} className="text-violet-300"/>DNS para esta conexão</h2>
          <p className="mt-2 text-xs leading-5 text-slate-400">O teste compara velocidade e estabilidade. Você decide se quer trocar.</p>
        </div>
        <button type="button" className="btn-primary panel-scan-action panel-scan-main" disabled={changing} onClick={()=>test.run("median")}>
          {running?"Cancelar teste":"Encontrar melhor DNS"}{!allowed && <VipBadge/>}
        </button>
      </header>
      {applied && !running && <div role="status" className={"mx-auto mb-2 max-w-md rounded-xl border p-4 text-center "+(confirmed?"border-emerald-500/30 bg-emerald-500/10":"border-amber-500/30 bg-amber-500/10")}>
        <p className={"flex items-center justify-center gap-2 text-sm font-semibold "+(confirmed?"text-emerald-400":"text-amber-400")}>
          {confirmed?<CheckCircle2 size={16}/>:<TriangleAlert size={16}/>}{confirmed?"DNS aplicado e confirmado":"DNS enviado, sem confirmação do Windows"}
        </p>
        <p className="mt-2 text-sm font-semibold text-white">{applied.name}</p>
        <p className="mt-1 font-mono text-base font-bold text-white">{applied.primary} · {applied.secondary}</p>
        <p className="mt-1 text-xs text-slate-400">{confirmed?"Ativo em "+adapterName:"Confira de novo em alguns segundos ou reaplique."}</p>
      </div>}
      <div aria-live="polite" className="text-xs">
        {running ? <div className="mt-3">
          {progress?"Rodada "+progress.round+" de 20 · "+progress.done+"/"+progress.total+" consultas":"Verificando o adaptador…"}
          <progress className="mt-2 block h-1.5 w-full accent-violet-400" aria-label="Progresso da análise" max={progress?.total||1} value={progress?.done||0}/>
        </div> : report && <div className="mt-4 space-y-2 text-center rounded-xl bg-black/20 p-4">
          {best ? <>
            <span className="block text-lg font-semibold text-violet-200">{report.criterion==="median"?"DNS mais rápido entre os estáveis":"Melhor estabilidade"} · {best.name} · {ms(best.median)}</span>
            {open && <p>Respostas · primário {best.endpoints[0].successes}/20 · secundário {best.endpoints[1].successes}/20</p>}
            {configured ? <span className="block text-emerald-300">Este par já está configurado.</span> :
              <button type="button" className="btn-ghost" disabled={changing} onClick={()=>{select(best.id);toggle(true);review(true);}}>
                Aplicar este DNS
              </button>}
          </> : <p className="text-amber-200">Nenhum par elegível. Mantenha o DNS atual.</p>}
          {report.restricted && <p>Perfil com filtros detectado. A recomendação respeita o provedor atual.</p>}
          <p className="text-slate-400">O tempo do DNS é diferente do ping na partida.</p>
        </div>}
      </div>
    </article>
    <Advanced label="DNS avançado, histórico e restauração" open={open} toggle={toggle} disabled={changing}>{children}</Advanced>
  </>;
}

export function QuickRouting({game,games,pick,allowed,busy,children}) {
  const [open,toggle]=useState(false);
  const [result,setResult]=useState(null);
  const [running,setRunning]=useState(false);
  const [error,say]=useState("");
  useEffect(()=>{setResult(null);say("");},[game?.id]);
  async function run() {
    if(!allowed) return say("Comparação de regiões disponível para assinantes VIP.");
    if(!game || running || busy) return;
    setRunning(true);
    toggle(false);
    setResult(null);
    say("");
    try {
      const res=await window.api.invoke("network:lowest-ping",{gameId:game.id});
      if (!res?.ok) throw Error(res?.error||"Falha na comparação de regiões.");
      setResult(res);
    } catch(e) {say(e.message);}
    finally {setRunning(false);}
  }
  const unavailable=game?.regionalTargets<2;
  const report=result && game?.id===result.gameId ? result : null;
  return <>
    <article className={card}>
      <header className="flex flex-col items-center justify-center gap-5 py-4 text-center">
        <div className="max-w-lg">
          <h2 className="flex items-center justify-center gap-2 text-lg font-semibold text-white"><Activity size={18} className="text-violet-300"/>Ping por região</h2>
          <p className="mt-2 text-xs leading-5 text-slate-400">Escolha o jogo para estimar a região mais rápida. O ping da partida pode variar.</p>
        </div>
        <div className="flex flex-wrap items-stretch justify-center gap-2">
          <select className="min-h-[40px] max-w-full rounded-xl border border-[var(--border-color)] bg-[var(--input-background)] px-3 py-2 text-xs text-[var(--text-primary)]" aria-label="Jogo para comparar regiões"
            value={game?.id||""} disabled={!games.length||running||busy} onChange={e=>pick(e.target.value)}>
            {!games.length && <option value="">Carregando jogos…</option>}
            {games.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
          <button type="button" className="btn-primary panel-scan-action panel-scan-main min-h-[40px] py-2" onClick={run} disabled={!game||running||busy||unavailable}>
            {running?"Medindo regiões…":"Encontrar menor ping"}{!allowed && <VipBadge/>}
          </button>
        </div>
      </header>
      {unavailable&&<p className="mt-2 text-center text-sm text-slate-300">Este jogo ainda não tem duas regiões verificadas. Abra “Mostrar mais informações” para medir um destino.</p>}
      {error && <p role="alert" className="mt-3 text-xs text-amber-200">{error}</p>}
      {report && <div className="mt-4 space-y-3 text-center text-xs" role="status">
        <p className={report.best?"text-lg font-semibold text-violet-200":"text-amber-200"}>{report.best
          ? "Menor ping estimado · "+report.best.city+" · "+ms(report.best.median)
          : "Sem vencedor. São necessários dois destinos distintos com pelo menos 5 de 6 respostas cada."}</p>
        {open&&<><div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {report.rows.map(row=><article key={row.regionId} className="min-w-0 space-y-1 rounded-xl border border-white/5 bg-black/20 p-3">
            <strong>{row.city}</strong>
            <p>{ms(row.median)} · {row.attempts?row.successes+"/6 respostas":"Sem resolução DNS"}</p>
            <p className="break-all text-slate-400">{row.host}</p>
          </article>)}
        </div>
        <p className="leading-5 text-slate-400">{report.rows[0]?.method==="ICMP"?"ICMP nos destinos de teste da Epic Games.":"Conexões TCP 443 aos endpoints regionais da AWS."} Medianas com pelo menos cinco respostas concorrem. {report.ignored>0?"Regiões sem referência compatível foram omitidas. ":""}Nenhuma rota ou preferência do jogo foi alterada.</p></>}
      </div>}
    </article>
    <Advanced label="Roteamento avançado, monitor e comparação de conexões" open={open} toggle={toggle} disabled={running}>{children}</Advanced>
  </>;
}
