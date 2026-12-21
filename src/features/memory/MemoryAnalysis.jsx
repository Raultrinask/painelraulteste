import MemorySaver from "./MemorySaver.jsx";
import React, { useEffect, useRef, useState } from "react";
import { observeVisible } from "../../lib/economy.js";
import { ramProfile, changeInMiB, growingApps, gamingTips, recordSample, MiB } from "./trends.mjs";

const mb = bytes => Math.round(bytes / MiB).toLocaleString("pt-BR") + " MB";
const panel = "min-w-0 rounded-2xl border border-white/10 bg-[#0f0e17] p-5";
const tone = { high: "Pouca memória", moderate: "Atenção", normal: "Confortável" };

function AppDelta({app,history,growing}) {
  const delta=changeInMiB(history,app);
  if (delta===null) return null;
  return <span className={growing ? "text-amber-300" : "text-slate-400"} title="Mudança desde a primeira leitura contínua nos últimos cinco minutos. A quantidade de processos também pode mudar.">
    {growing && "Crescendo · "}{delta>0?"+":""}{delta} MiB
  </span>;
}

export default function MemoryAnalysis({ usage, samples, refreshId, recommendation, onStartup, saver }) {
  const [candidates,setCandidates]=useState(null);
  const [revision,setRevision]=useState(0);
  const profile=ramProfile(usage?.total);
  const lowRam=profile.interval===60000;
  const [history, setHistory] = useState([]);
  const [failed, setFailed] = useState(false);
  const [gaming, setGaming] = useState(false);
  const [start, setStart] = useState(null);
  const last = useRef(0);
  useEffect(() => {
    let live = true;
    const stop = observeVisible(async () => {
      try {
        const response = await window.api.invoke("memory:top-apps");
        if (!live) return;
        if (!response?.ok || !Array.isArray(response.apps)) throw new Error();
        setCandidates(response.candidates || []);
        setFailed(false);
        const at = Date.now();
        const entry = { at, apps: response.apps.slice(0,10) };
        const replace = at - last.current < 15000;
        last.current = at;
        setHistory(prev => recordSample(replace ? prev.slice(0,-1) : prev, entry).slice(-11));
      } catch { if (live) setFailed(true); }
    }, lowRam ? 60000 : 30000);
    return () => { live = false; stop(); };
  }, [refreshId,revision,lowRam]);

  const apps = history.at(-1)?.apps || [];
  const growing = growingApps(history,profile.threshold);
  const tips = gamingTips(apps);
  const now = samples.at(-1)?.at || 0;
  const points = samples.map(p => [600 - (now-p.at)/500, 100*p.available/p.total]);
  const delta = usage && start ? usage.available - start.available : 0;

  return <section className="grid gap-4 lg:grid-cols-2">
    <MemorySaver profile={profile} apps={candidates} failed={failed} usage={usage} refresh={()=>setRevision(v=>v+1)} {...saver}/>
    <article className={panel}>
      <div className="flex flex-wrap justify-between gap-2">
        <h2 className="font-semibold text-white">Margem de memória</h2>
        <span className="text-xs text-violet-300">{tone[usage?.pressure] || "Aguardando leitura"}</span>
      </div>
      <strong className="my-2 block text-2xl text-white">{usage ? (usage.available / 1024 ** 3).toFixed(1).replace(".", ",") + " GB disponíveis" : "Lendo…"}</strong>
      <svg viewBox="0 0 600 100" preserveAspectRatio="none" className="h-24 w-full rounded-xl bg-white/[0.025]" role="img" aria-label="Porcentagem de RAM usada nos últimos cinco minutos">
        {[25,50,75].map(y => <path key={y} stroke="#ffffff15" d={"M0 " + y + "h600"} />)}
        {points.length > 1 && <polygon points={[...points,[600,100],[points[0][0],100]].join(" ")} fill="#9078ff20" />}
        <polyline points={points.join(" ")} stroke="#a58afb" fill="none" strokeWidth="2.5" />
        {points.length > 0 && <circle cx={598} cy={points.at(-1)[1]} r={3} fill="#bbadff" />}
      </svg>
      <div className="mt-1 flex justify-between text-[11px] text-slate-400"><span>−5 min</span><span>Uso de RAM</span><span>Agora</span></div>
      <p className="mt-3 text-xs text-slate-300">Memória privada {usage?.nativeHost ? "do processo Rust (sem WebView2)" : "do painel"} · {usage?.panelBytes ? mb(usage.panelBytes) : "Sem leitura"}</p>
      <p className="mt-1 text-[11px] text-slate-400">Ao minimizar, o painel pausa as leituras visuais e mantém as tarefas em andamento.</p>
      <p className="my-3 text-xs leading-5 text-slate-300">{recommendation}</p>
      <div className="flex flex-wrap gap-2">
        <button className="btn-ghost" disabled={!usage} onClick={() => setStart(start ? null : usage)}>{start ? "Encerrar comparação" : "Marcar antes"}</button>
        <button className="btn-ghost" onClick={onStartup}>Revisar inicialização</button>
      </div>
      {start && <p role="status" className="mt-3 text-xs text-violet-200">Antes {mb(start.available)} disponíveis · Agora {mb(usage.available)} · Variação {delta > 0 ? "+" : ""}{mb(delta)}. Inclui todos os processos do PC.</p>}
    </article>
    <article className={panel}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold text-white">Apps que mais usam RAM</h2>
        <button className="btn-ghost text-xs" aria-pressed={gaming} onClick={() => setGaming(!gaming)}>{gaming ? "Ver ranking" : "Antes de jogar"}</button>
      </div>
      <p className="my-2 text-xs leading-5 text-slate-400">{gaming ? "Sugestões manuais. O painel não fecha processos." : "Até 10 grupos, a cada " + (lowRam ? 60 : 30) + " s. Variação em até 5 min. Pode incluir memória compartilhada."}</p>
      {failed && <p className="text-xs text-amber-300">Falha ao atualizar os processos. A última leitura pode estar desatualizada.</p>}
      {gaming ? tips.length ? tips.map(app => <div key={app.name} className="border-t border-white/10 py-3 text-xs">
        <strong className="text-violet-200">{app.name} · {mb(app.bytes)}</strong><p className="mt-1 text-slate-300">{app.hint}</p>
      </div>) : <p className="text-sm text-slate-400">Sem sugestões específicas para os apps medidos.</p> :
        apps.length ? apps.map(app => <div key={app.name} className="flex items-center justify-between gap-2 border-t border-white/5 py-1.5 text-xs">
          <span className="truncate text-slate-200">{app.name} · {app.count}</span>
          <AppDelta app={app} history={history} growing={growing.has(app.name)} />
          <span className="shrink-0 font-mono text-violet-300">{mb(app.bytes)}</span>
        </div>) : !failed && <p className="text-sm text-slate-400">Consultando processos…</p>}
      {!gaming && <p className="mt-2 text-[11px] text-slate-400">O alerta indica aumento de pelo menos 100 MB em quatro leituras crescentes. Pode ser uso normal do app.</p>}
    </article>
  </section>;
}
