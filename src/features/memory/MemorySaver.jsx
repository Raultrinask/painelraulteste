import StartupManager from "./StartupManager.jsx";
import React, { useState } from "react";
import ConfirmDialog from "../../components/ConfirmDialog.jsx";
import { Gauge, RotateCcw, ChevronRight, ExternalLink } from "lucide-react";
import { MiB } from "./trends.mjs";

const windowsTips = [
  ["startup","Aplicativos de inicialização","Desative launchers e mensageiros que você só abre de vez em quando. Mantenha drivers e proteção."],
  ["signin","Reabertura após o login","Em Opções de entrada, desligue a opção de salvar e reabrir automaticamente aplicativos reiniciáveis."],
  ["background","Aplicativos em segundo plano","Em Apps instalados, abra as opções avançadas de um app sem uso. Se disponível, escolha Nunca. Isso pode atrasar notificações."],
  ["capture","Gravação de jogos","Desligue a gravação do que aconteceu se você não usa os clipes em segundo plano."],
  ["taskbar","Widgets","Se você não usa o feed, oculte Widgets na barra de tarefas. O Windows ainda pode manter processos ativos."]
];
const fmt = bytes => Math.round(bytes/MiB).toLocaleString("pt-BR")+" MiB";

export default function MemorySaver({ profile, apps, failed, usage, refresh, compression, admin, enable, blocked }) {
  const [keys,setKeys]=useState([]);
  const [working,setWorking]=useState("");
  const [notice,setNotice]=useState(null);
  const [before,setBefore]=useState(null);
  const [closing,askClose]=useState(null);
  const list=apps || [];
  const selected=list.filter(a=>keys.includes(a.key) && a.count>a.managed+(a.boosted||0));
  const managed=list.filter(a=>a.managed>0);
  const total=selected.reduce((sum,a)=>sum+a.bytes,0);
  const low=usage?.total>0 && usage.total<=8192*MiB;
  const delta=usage && before!==null ? usage.available-before : null;

  async function change(action) {
    const chosen=action==="apply" ? selected : managed;
    if (!chosen.length || working) return;
    setWorking(action);
    setNotice(null);
    if (action==="apply") setBefore(usage?.available ?? null);
    try {
      const res=await window.api.invoke("memory:priorities",{action,keys:chosen.map(a=>a.key)});
      if (!res?.ok) throw Error(res?.error || "O ajuste não foi confirmado.");
      const actionText=action==="apply" ? "Prioridade reduzida" : "Prioridade restaurada";
      const message=[actionText+" em "+res.changed+" processo(s)."];
      if (res.skipped) message.push(res.skipped+" sem alteração confirmada. Apps em uso, já otimizados ou protegidos podem ficar de fora.");
      if (res.pending) message.push("Tente desfazer novamente para os itens pendentes.");
      setNotice({warning:!res.changed || res.pending,text:message.join(" ")});
      setKeys([]);
      if (action==="undo") setBefore(null);
    } catch (e) { setNotice({warning:true,text:e.message}); }
    finally { setWorking(""); refresh(); }
  }

  // Fecha só depois do sim da pessoa, e como o X da janela: o app ainda pode pedir para salvar.
  async function close(app) {
    askClose(null);
    setWorking("close");
    setNotice(null);
    try {
      const res=await window.api.invoke("memory:close-app",app.key);
      if (!res?.ok) throw Error(res?.error || "O app não respondeu.");
      setNotice(res.closed ? {text:app.label+" fechado."} : {warning:true,text:app.label+" ainda está aberto. Ele pode estar pedindo para salvar algo ou continuar na bandeja do Windows."});
    } catch(e) { setNotice({warning:true,text:e.message}); }
    finally { setWorking(""); refresh(); }
  }
  async function open(id) {
    try {
      const result=await window.api.invoke("memory:settings",id);
      if (!result?.ok) throw Error();
    } catch { setNotice({warning:true,text:"Não foi possível abrir as Configurações do Windows."}); }
  }
  return <article className="col-span-full min-w-0 overflow-hidden rounded-2xl border border-violet-400/25 bg-[#10101c]">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/5 p-5">
      <div className="flex items-center gap-3">
        <div className="rounded-xl bg-violet-400/10 p-3 text-violet-300"><Gauge size={22}/></div>
        <div>
          <h2 className="text-lg font-semibold text-white">{low?"Modo pouca RAM":"Gestão de memória"}</h2>
          <p className="text-xs text-slate-400">{profile.name}{low && " · monitoramento leve ativo"}</p>
        </div>
      </div>
      <div className="text-right text-sm font-medium text-slate-200">
        {usage ? fmt(usage.available)+" disponíveis" : "Lendo memória…"}
        {delta!==null && <p className="mt-1 text-xs text-slate-400">Variação geral desde o ajuste · {delta>=0?"+":"−"}{fmt(Math.abs(delta))}</p>}
      </div>
    </header>
    <div className="grid gap-5 p-5 xl:grid-cols-[1.4fr_1fr]">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-white">Apps em segundo plano</h3>
          <button className="text-xs text-violet-300 hover:underline" disabled={!!working} onClick={refresh}>Atualizar lista</button>
        </div>
        <p className="my-3 text-xs leading-5 text-slate-400">Selecione só o que pode esperar. Quando faltar RAM, o Windows poderá recuperar primeiro a memória de menor prioridade. O app pode demorar mais para voltar a responder.</p>
        {failed ? <p role="alert">Falha ao ler os processos. Atualize a lista.</p> : !apps ? <p className="text-sm text-slate-400">Buscando aplicativos…</p>
          : !list.length ? <p className="text-sm text-slate-400">Nenhum app compatível aberto nesta sessão.</p> :
          <div className="grid max-h-60 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
            {list.map(a=><label key={a.key} className={"flex min-w-0 cursor-pointer items-center gap-3 rounded-xl border p-3 text-sm "+
              (keys.includes(a.key) ? "border-violet-400/50 bg-violet-500/10" : "border-white/10 bg-black/15")}>
              <input type="checkbox" aria-label={a.label} className="h-4 w-4 shrink-0 accent-violet-500"
                checked={keys.includes(a.key) && a.count>a.managed+(a.boosted||0)} disabled={!!working || a.count===a.managed+(a.boosted||0)}
                onChange={()=>setKeys(old=>old.includes(a.key)?old.filter(k=>k!==a.key):[...old,a.key])}/>
              <span className="min-w-0">
                <span className="block truncate text-slate-100" title={a.label}>{a.label}</span>
                <small className="block text-slate-400">{fmt(a.bytes)} · {a.count} proc.</small>
                {a.boosted>0 && <small className="block text-violet-300">{a.boosted} com Modo Partida</small>}
                {a.managed>0 && <small className="text-emerald-300">{a.managed} com ajuste salvo</small>}
              </span>
              <button type="button" className="ml-auto shrink-0 text-xs text-violet-300 hover:underline" aria-label={"Fechar "+a.label}
                disabled={!!working} onClick={e=>{e.preventDefault();askClose(a);}}>Fechar</button>
            </label>)}
          </div>}
        <p className="mt-3 text-xs text-slate-400">{selected.length ? "Uso atual dos grupos selecionados · "+fmt(total)+". A economia depende da demanda do sistema." : "Reduzir prioridade não fecha nenhum app. O ajuste vale só para os processos atuais."}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button className="btn-primary" disabled={!!working || failed || !selected.length} onClick={()=>change("apply")}>{working==="apply"?"Aplicando…":"Reduzir prioridade"}</button>
          <button className="btn-ghost" disabled={!!working || !managed.length} onClick={()=>change("undo")}><RotateCcw size={14}/>{working==="undo"?"Restaurando…":"Desfazer todos"}</button>
        </div>
        <ConfirmDialog open={!!closing} title={"Fechar "+(closing?.label||"")+"?"} confirmLabel="Fechar app"
          message={"Ele está usando "+fmt(closing?.bytes||0)+". Salve o que estiver fazendo nele antes de continuar."}
          onConfirm={()=>close(closing)} onCancel={()=>askClose(null)}/>
        {notice && <p role="status" className={"mt-3 text-xs leading-5 "+(notice.warning ? "text-amber-200" : "text-emerald-300")}>{notice.text}</p>}
      </div>
      <div className="min-w-0">
        <h3 className="font-semibold text-white">Reduzir o consumo do Windows</h3>
        <p className="my-3 text-xs leading-5 text-slate-400">{profile.tip}</p>
        {low && <div className="mb-3 rounded-xl bg-violet-500/10 px-3 py-2 text-xs leading-5 text-violet-200">
          {compression===true ? "Compactação de memória ativa. Mantenha ligada neste PC." :
            compression===false ? <>A compactação pode ajudar quando a RAM fica cheia. {admin ?
              <button className="font-semibold underline" disabled={blocked} onClick={enable}>Ativar compactação</button> :
              "Abra o painel como administrador para ativar."}</> : "Verifique a compactação na seção abaixo."}
        </div>}
        <StartupManager />
        {windowsTips.slice(1).map(([id,title,desc])=><details key={id} className="group border-b border-white/5 py-2.5">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm text-slate-200">{title}<ChevronRight size={15} className="group-open:rotate-90"/></summary>
          <p className="my-2 text-xs leading-5 text-slate-400">{desc}</p>
          <button className="inline-flex items-center gap-1 text-xs text-violet-300 hover:underline" onClick={()=>open(id)}>Abrir no Windows <ExternalLink size={12}/></button>
        </details>)}
      </div>
    </div>
  </article>;
}
