import React, { useState, useEffect } from "react";
import { Gamepad2, ChevronDown, RefreshCw, Settings2 } from "lucide-react";
import { observeVisible } from "../../lib/economy.js";

export function useBoost(enabled=true) {
  const [state,set]=useState(null);
  useEffect(()=>{
    let live=true;
    if (!enabled || !window.api?.invoke) return;
    const stop=observeVisible(async()=>{
      try {
        const data=await window.api.invoke("boost:status");
        if (live && data?.ok) set(data);
      } catch { /* mantém a última leitura */ }
    },5000);
    return ()=>{live=false;stop();};
  },[enabled]);
  return [state,set];
}
export function boostLabel(data) {
  if (!data) return "Consultando…";
  if (data.error) return "Verifique o perfil";
  if (!data.config.enabled) return "Desligado";
  return data.active.length ? data.active.join(", ") : "Aguardando jogo";
}
function Options({title,items,selected,toggle}) {
  return <fieldset className="min-w-0">
    <legend className="mb-2 text-sm font-semibold text-slate-200">{title} · {selected.length}</legend>
    <div className="grid max-h-64 grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2">
      {items.map(({id,name})=><label key={id} title={name}
        className={"flex min-w-0 cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs "+
          (selected.includes(id)?"border-violet-400/40 bg-violet-500/10 text-violet-100":"border-white/5 bg-white/[.02] text-slate-300")}>
        <input type="checkbox" className="accent-violet-500" checked={selected.includes(id)} onChange={()=>toggle(id)}/>
        <span className="truncate">{name}</span>
      </label>)}
    </div>
  </fieldset>;
}
export default function GameBoost() {
  const [data,set]=useBoost();
  const [edit,setEdit]=useState(null);
  const [busy,setBusy]=useState(false);
  const [message,say]=useState("");
  if (!data) return null;
  const cfg=edit || data.config;
  const toggle=(field,id)=>setEdit({...cfg,[field]:cfg[field].includes(id)
    ? cfg[field].filter(x=>x!==id) : [...cfg[field],id]});
  async function update(value) {
    setBusy(true);say("");
    try {
      const result=value ? await window.api.invoke("boost:save",value) : await window.api.invoke("boost:scan");
      if (!result?.ok) throw Error(result?.error || "Não foi possível consultar o perfil.");
      set(result);
      if (value) setEdit(null);
      if (!result.error) say(value ? value.enabled?"Perfil salvo. Detecção ligada.":"Modo Partida desligado. Ajustes temporários encerrados." : "Detecção atualizada.");
    } catch(e) {say(e.message);}
    finally {setBusy(false);}
  }
  const sample=data.active.length?data:data.last;
  const formatRam=v=>(v/1073741824).toFixed(1)+" GiB";
  const diff=data.last ? Math.round((data.last.after-data.last.before)/1048576) : 0;
  return <section className="rounded-2xl border border-violet-400/25 bg-[#10101c] p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <Gamepad2 className="text-violet-300" size={25}/>
        <div><h2 className="font-bold text-white">Modo Partida</h2>
          <p className="text-xs text-slate-400">{boostLabel(data)}{data.active.length>0 && " · "+data.changed+" ajuste(s) nesta sessão"}</p>
          {data.active.length>0 && data.session?.notes.length>0 && <p className="text-xs text-violet-200">{data.session.notes.join(" · ")}</p>}</div>
      </div>
      <div className="flex flex-wrap gap-2">
        {data.config.enabled && <>
          <button className="btn-ghost" disabled={busy} onClick={()=>update()}><RefreshCw size={13}/>Verificar agora</button>
          <button className="btn-ghost" disabled={busy} onClick={()=>update({...data.config,enabled:false})}>Desligar e restaurar</button>
        </>}
        <button className="btn-primary" aria-expanded={!!edit} disabled={busy} onClick={()=>{setEdit(edit?null:data.config);say("");}}>
          <Settings2 size={14}/>{edit?"Cancelar":"Configurar Modo Partida"}<ChevronDown size={14}/>
        </button>
      </div>
    </div>
    {!!sample?.peak && <div className="mt-3 flex flex-wrap gap-3 text-xs text-slate-300">
      <span>RAM total em uso · {data.active.length?"partida atual":"última partida"}</span>
      <span>Antes de abrir · {sample.base!=null?formatRam(sample.base):"sem amostra"}</span>
      <span>Pico observado no jogo · {formatRam(sample.peak)}</span>
    </div>}
    {!!data.last && <p className="mt-3 text-xs text-slate-400">Última sessão · {data.last.changed} ajuste(s) · variação geral de RAM disponível {diff>0?"+":""}{diff} MiB. Outros apps também influenciam esse valor.</p>}
    {data.session?.error && <p role="alert" className="mt-3 text-xs text-amber-200">{data.session.error}</p>}
    {(data.error || message || busy) && <p role="status" className="mt-3 text-xs text-violet-200">{busy?"Verificando processos…":data.error||message}</p>}
    {edit && <fieldset disabled={busy} className="mt-4 min-w-0 space-y-4 border-t border-white/10 pt-4">
      <p className="text-xs leading-5 text-slate-300">Com o painel aberto ou minimizado, a cada 15 s o perfil procura os jogos marcados. Durante a partida, os apps escolhidos em segundo plano recebem prioridade de memória menor e podem levar mais tempo para responder. A prioridade original volta ao fechar o último jogo ou sair do painel.</p>
      {data.profile && <div className="rounded-xl bg-violet-500/10 p-3 text-xs leading-5 text-violet-100">
        <div className="flex flex-wrap items-center justify-between gap-2"><strong>Para este PC</strong>
          <button className="btn-ghost" onClick={()=>setEdit({...cfg,...data.profile.recommended})}>Usar o recomendado</button></div>
        {data.profile.notes.map(n=><p key={n}>{n}</p>)}
      </div>}
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {[["efficiency","Apps de fundo em modo eficiência","Usam menos processador. Voz e música ficam de fora."],
          ["pause","Pausar tarefas do Windows","Indexação e desfragmentação esperam a partida acabar."],
          ["power","Energia de desempenho","Liga o plano RAUL OTIMIZAÇÃO só na partida. Na bateria, não liga."],
          ["cores","Núcleos livres para o jogo","Leva os apps de fundo para outros núcleos. Só age com 8 núcleos ou mais, ou Intel com núcleos E."],
          ["wifi","Wi-Fi sem procurar redes","Evita picos de ping durante a partida, se o driver aceitar. No cabo, não faz nada."]].map(([key,title,detail])=>
          <label key={key} className="flex cursor-pointer items-start gap-3 rounded-xl border border-white/10 p-3 text-xs">
            <input type="checkbox" className="mt-0.5 accent-violet-500" checked={!!cfg[key]} onChange={()=>setEdit({...cfg,[key]:!cfg[key]})}/>
            <span><b className="block text-slate-100">{title}</b><span className="text-slate-400">{detail}</span></span>
          </label>)}
        <label className="rounded-xl border border-white/10 p-3 text-xs"><b className="block text-slate-100">Anti-lag da casa</b>
          <span className="text-slate-400">Limite de envio de cada app marcado, menos voz e música.</span>
          <select className="mt-2 block w-full rounded-lg bg-[#191925] p-2 text-slate-100" value={cfg.uploadLimit||0} onChange={e=>setEdit({...cfg,uploadLimit:Number(e.target.value)})}>
            <option value={0}>Sem limite</option>{[1,2,5].map(n=><option key={n} value={n}>{n} Mb/s por app</option>)}
          </select></label>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Options title="Jogos que ativam o perfil" items={data.games} selected={cfg.games} toggle={id=>toggle("games",id)}/>
        <Options title="Apps que podem esperar" items={data.apps.map(a=>({id:a.key,name:a.label}))} selected={cfg.apps} toggle={id=>toggle("apps",id)}/>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-400">Nenhum app será fechado. Minecraft só é detectado na edição para Windows.</p>
        <button className="btn-primary" disabled={!cfg.games.length || !cfg.apps.length || busy} onClick={()=>update({...cfg,enabled:true})}>Salvar e ativar</button>
      </div>
    </fieldset>}
  </section>;
}
