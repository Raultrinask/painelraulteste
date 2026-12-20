import React from "react";
const ms = n => Number.isFinite(n) ? n.toFixed(1).replace(".", ",") + " ms" : "—";
const filtered = {
  "cloudflare-sec":"Segurança", quad9:"Segurança", "opendns-family":"Família",
  adguard:"Bloqueio de anúncios", nextdns:"Personalizável", opendns:"Filtros opcionais",
};

function Chart({ points, ceiling }) {
  return <div className="mt-2 flex h-10 items-end gap-1" role="img" aria-label="Tempos das vinte consultas. Barras vermelhas indicam falhas.">
    {points.map((value,i) => <div key={i} title={"Consulta " + (i+1) + " · " + (value == null ? "Falha" : ms(value))}
      className={"min-w-0 flex-1 rounded-t-sm " + (value == null ? "bg-rose-400" : "bg-violet-400/80")}
      style={{height:(value == null ? 100 : Math.max(5,value/ceiling*100))+"%"}} />)}
  </div>;
}

function Server({ entry, title, ceiling }) {
  return <div className="min-w-0 flex-1 rounded-xl bg-black/20 p-3 text-xs">
    <strong className="text-white">{title}</strong>
    <div className="my-1 flex flex-wrap justify-between gap-1 text-slate-300"><span>{entry.successes}/20 respostas</span><span>{ms(entry.median)}</span></div>
    <Chart points={entry.series} ceiling={ceiling} />
    <p className="mt-2 leading-5 text-slate-400">P95 {ms(entry.p95)} · Variação {ms(entry.jitter)}<br/>TCP 53 · {ms(entry.tcp.median)} ({entry.tcp.successes}/4)</p>
  </div>;
}

export default function DnsRanking({ test, list, selected, select, current }) {
  const { running, progress, report, history } = test;
  const ceiling = Math.max(1,...list.flatMap(row => row.endpoints?.flatMap(e=>e.series) || []));
  return <div className="space-y-3">
    {running && <div className="rounded-xl bg-violet-500/10 p-3 text-xs text-violet-200" role="status">
      <div className="flex justify-between gap-3"><span>{progress ? "Rodada " + progress.round + " de 20" : "Verificando adaptador…"}</span>
        <span>{progress && progress.done + " / " + progress.total + " consultas"}</span></div>
      <progress className="mt-2 block h-1.5 w-full accent-violet-400" max={progress?.total || 1} value={progress?.done || 0}/>
    </div>}
    {report && <div className="rounded-xl border border-violet-400/20 bg-violet-500/5 p-3 text-xs leading-5 text-slate-300">
      <strong className="text-violet-200">{report.recommended ? "Recomendado · " + report.recommended.name : "Nenhum par recomendado"}</strong>
      <p>DNS do Windows no início do teste · {report.windows.map(e=>ms(e.median) + " (" + e.successes + "/20)").join(" e ") || "Sem leitura"}</p>
      <p>Cada endereço precisa responder a pelo menos 19 de 20 consultas. A lista é ordenada por falhas, P95, mediana e variação. {report.criterion==="median" && "O teste rápido destaca o menor tempo mediano entre os pares elegíveis."}</p>
      {report.restricted && <p className="text-amber-300">Perfil com filtros detectado. As recomendações preservam o provedor configurado.</p>}
    </div>}
    {history?.length > 0 && <details className="rounded-xl border border-white/10 p-3 text-xs text-slate-300">
      <summary className="cursor-pointer font-semibold">Histórico deste adaptador · {history.length}/10</summary>
      {history.map(run => <details key={run.measuredAt} className="mt-2 border-t border-white/5 pt-2">
        <summary className="cursor-pointer">{new Date(run.measuredAt).toLocaleString("pt-BR")} · {run.recommended?.name || "Sem recomendação"}</summary>
        {run.results.map(p => <div key={p.id} className="mt-1 flex flex-wrap justify-between gap-1"><span>{p.name}</span><span>{ms(p.median)} · P95 {ms(p.p95)} · {p.failures} falhas</span></div>)}
      </details>)}
    </details>}
    {list.map((item,index) => {
      const chosen = selected === item.id;
      return <article key={item.id} className={"rounded-xl border p-3 " + (chosen ? "border-violet-400/60 bg-violet-400/5" : "border-[#232534] bg-[#13141c]")}>
        <button type="button" className="flex w-full flex-wrap items-center justify-between gap-2 text-left" onClick={() => select(item.id)} aria-pressed={chosen}>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-2 text-xs font-semibold text-white">
              {report && <span className="text-slate-500">{index+1}.</span>}{item.name}
              {filtered[item.id] && <small className="text-violet-300">{filtered[item.id]}</small>}
              {report?.recommended?.id === item.id && <small className="text-emerald-300">RECOMENDADO</small>}
              {current.includes(item.primary) && <small className="text-sky-300">ATIVO</small>}
              {item.eligible === false && <small className="text-amber-300">{item.successes ? "INSTÁVEL" : "SEM RESPOSTA"}</small>}
            </span>
            <span className="text-[11px] text-slate-400">{item.primary} · {item.secondary}</span>
          </span>
          <span className="text-xs text-violet-200">{chosen ? "Selecionado" : "Escolher"}</span>
        </button>
        {item.endpoints && <div className="mt-2 grid grid-cols-2 gap-2 text-[11px] text-slate-400 sm:grid-cols-4">
          {[["Mediana",ms(item.median)],["P95",ms(item.p95)],["Variação",ms(item.jitter)],["Falhas",item.failures+"/40"]].map(([label,value])=>
            <div key={label}>{label}<strong className="block font-mono text-xs text-white">{value}</strong></div>)}
        </div>}
        {chosen && item.endpoints && <>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">{item.endpoints.map((entry,i)=>
            <Server key={i} entry={entry} ceiling={ceiling} title={i ? "Secundário" : "Primário"} />)}</div>
          <p className="mt-2 text-[11px] leading-4 text-slate-400">Cada barra mostra uma consulta. Vermelho indica falha. O P95 mostra o tempo que 95% das respostas não ultrapassaram. O teste TCP é separado da classificação.</p>
        </>}
      </article>;
    })}
  </div>;
}
