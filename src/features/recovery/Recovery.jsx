import React, { useState, useRef, useEffect, useCallback } from "react";
import { useSearchParams, Link } from "react-router-dom";
import { Archive, Download, History, RefreshCw, RotateCcw, ShieldCheck } from "lucide-react";
import { useSystemStore } from "../../store/systemStore.js";

const groups={all:"Todas",fps:"FPS e vídeo",visual:"Aparência",privacidade:"Privacidade",entrada:"Entrada",rede:"Rede",sistema:"Sistema",backup:"Backups"};
const style="rounded-2xl border border-white/10 bg-white/[0.025] p-4";
const muted="text-xs leading-5 text-[var(--text-secondary)]";
const backupLabel={manual:"Ver no módulo de origem",valid:"Cópia validada",invalid:"Cópia incompatível",missing:"Sem cópia individual"};
const stateLabel={applied:"Ativo",unknown:"Sem leitura","not-applied":"Fora do estado aplicado"};
const when=at=>at?new Date(at).toLocaleString("pt-BR"):"Sem data";
const size=15;

export default function Recovery() {
  const [params]=useSearchParams();
  const filter=params.get("categoria");
  const [group,choose]=useState(Object.hasOwn(groups,filter)?filter:"all");
  const [panel,tab]=useState("items");
  const [data,setData]=useState(null);
  const [busy,setBusy]=useState("Lendo ajustes…");
  const [notice,say]=useState("");
  const [selection,setSelection]=useState(null);
  const [query,setQuery]=useState("");
  const [outcome,selectOutcome]=useState("all");
  const [page,setPage]=useState(0);
  const mounted=useRef(false);
  const lock=useRef(false);

  const review=useCallback(async()=>{
    const res=await window.api.invoke("recovery:review");
    if(!res?.ok) throw Error(res?.error || "Não foi possível consultar as alterações.");
    if(mounted.current) setData(res);
  },[]);
  const act=useCallback(async(label,task)=>{
    if(lock.current) return;
    lock.current=true;
    setBusy(label);say("");setSelection(null);
    try { await task(); }
    catch {if(mounted.current) say("Não foi possível concluir a operação. Atualize o histórico e verifique as permissões.");}
    finally {lock.current=false;if(mounted.current)setBusy("");}
  },[]);
  useEffect(()=>{
    mounted.current=true;
    act("Lendo ajustes…",review);
    return ()=>{mounted.current=false;};
  },[act,review]);

  const exportFile=()=>act("Preparando relatório…",async()=>{
    const result=await window.api.invoke("recovery:export");
    if(!result?.cancelled) say(result?.ok?"Relatório salvo neste PC.":result?.error || "Falha ao salvar.");
  });

  const confirm=()=>act(selection.create?"Criando backup…":"Restaurando valores…",async()=>{
    if(selection.create) {
      const result=await window.api.invoke("backup:create-full",{createRestorePoint:true});
      say(result?.ok?"Backup criado. Confira a integridade abaixo.":"Falha ao criar backup. Confira as permissões.");
    } else {
      const result=await window.api.invoke("recovery:restore",{group:selection.group,confirmed:true,
        items:selection.items.map(({id,digest})=>({id,digest}))});
      const count=result?.confirmed?.length || 0;
      say(count+" de "+selection.items.length+" reversões confirmadas. "+
        (result?.ok?"Reabra o jogo para comparar.":result?.error || "Verifique as permissões."));
      useSystemStore.getState().loadOptimizations(true).catch(()=>{});
    }
    await review();
  });

  const items=(data?.items||[]).filter(t=>group==="all"||t.group===group);
  const history=(data?.history||[]).filter(t=>(group==="all"||t.group===group) &&
    (outcome==="all" || t.ok===(outcome==="ok")) &&
    (t.title+" "+t.action).toLocaleLowerCase("pt-BR").includes(query.trim().toLocaleLowerCase("pt-BR")));
  const pages=Math.max(1,Math.ceil(history.length/size));
  const cur=Math.min(page,pages-1);
  const backups=data?.backups||[];
  const eligible=items.filter(i=>i.canRestore);
  const pending=Boolean(busy||selection);

  return <div className="mx-auto max-w-[1460px] space-y-4 p-5 text-[var(--text-primary)]">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-2xl font-bold">Central de recuperação</h1>
        <p className={muted}>Confira o que mudou e restaure apenas as preferências desejadas.</p></div>
      <div className="flex flex-wrap gap-2">
        <button className="btn-ghost" disabled={pending} onClick={()=>act("Atualizando…",review)}><RefreshCw size={14}/>Atualizar</button>
        <button className="btn-primary" disabled={!data||pending} onClick={exportFile}><Download size={14}/>Exportar relatório</button>
      </div>
    </header>
    <div className="grid gap-3 sm:grid-cols-3">
      {[[ShieldCheck,"items","Ajustes reversíveis",data?.items.filter(t=>t.canRestore).length],
        [History,"log","Histórico",data?.history.length],[Archive,"full","Backups íntegros",data?.backups.filter(b=>b.valid).length]].map(([Icon,key,title,n])=>
        <button key={key} disabled={pending} aria-pressed={panel===key} onClick={()=>{tab(key);setPage(0);}}
          className={style+" flex items-center gap-3 text-left "+(panel===key?"ring-1 ring-violet-400/80":"hover:border-violet-400/40")}>
          <Icon size={20} className="text-violet-400"/><span className="text-sm">{title}</span><b className="ml-auto text-xl">{n??"—"}</b>
        </button>)}
    </div>
    <div role="status" aria-live="polite" className="text-sm">{busy||notice}</div>
    {data && <>
      {panel!=="full" && <div className="flex flex-wrap gap-1.5">
        {Object.keys(groups).filter(k=>panel==="log"||k!=="backup").map(k=>
          <button key={k} disabled={pending} aria-pressed={k===group} onClick={()=>{choose(k);setPage(0);}}
            className={"rounded-lg px-3 py-2 text-xs font-medium "+(k===group?"bg-violet-600 text-white":"border border-white/10 hover:border-violet-400")}>{groups[k]}</button>)}
      </div>}
      {selection && <section role="alert" className="sticky top-2 z-10 rounded-xl border border-amber-400/40 bg-[#191724] p-4 text-sm text-slate-100 shadow-xl">
        <strong>{selection.create?"Criar cópia do sistema?":"Restaurar "+selection.items.length+" ajuste(s) de "+groups[selection.group]+"?"}</strong>
        <p className="my-2 text-xs leading-5">{selection.create?"O painel tentará criar um ponto de restauração e salvar as configurações de sistema neste PC.":selection.items.map(t=>t.title).join(" · ")}</p>
        {!selection.create && <p className="mb-3 text-xs">O painel substituirá os valores atuais pelos salvos e removerá as cópias individuais usadas. A rede será preservada. Em caso de falha, os itens já restaurados permanecem alterados.</p>}
        <div className="flex gap-2"><button className="btn-ghost" onClick={()=>setSelection(null)}>Cancelar</button>
          <button className="btn-primary" onClick={confirm}>{selection.create?"Confirmar criação":"Confirmar restauração"}</button></div>
      </section>}
      {panel==="items" && <>
        {(data.unread || data.warnings.length>0) && <div className="space-y-1 rounded-xl border border-amber-400/25 bg-amber-400/5 p-3 text-xs leading-5 text-amber-500">
          {data.unread && <p>Sem leitura do Windows. A recuperação está bloqueada até a próxima consulta.</p>}
          {data.warnings.map(w=><p key={w}>{w}</p>)}
        </div>}
        <section className={style}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div><h2 className="font-semibold">{groups[group]} · {eligible.length} disponíveis</h2>
              <p className={muted}>Só são restaurados ajustes ativos com cópias individuais compatíveis. Rede, serviços e inicialização ficam protegidos.</p></div>
            {group!=="all" && eligible.length>0 && <button disabled={pending} className="btn-ghost" onClick={()=>setSelection({group,items:eligible})}>
              <RotateCcw size={14}/>Restaurar categoria ({eligible.length})</button>}
          </div>
          {!items.length && <p className={muted}>Nenhum ajuste ativo ou backup individual nesta categoria.</p>}
          {items.map(item=><div key={item.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 py-3">
            <div className="min-w-0"><h3 className="text-sm font-medium">{item.title}</h3>
              <p className={muted}>{groups[item.group]} · {stateLabel[item.state]} · {backupLabel[item.backup]}{item.at && " · "+when(item.at)}</p></div>
            {item.canRestore && <button disabled={pending} className="btn-ghost" onClick={()=>setSelection({group:item.group,items:[item]})}>Restaurar</button>}
          </div>)}
        </section>
        <div className="flex flex-wrap gap-4 text-xs text-violet-400">
          <Link to="/">Testar perfil antigo de FPS</Link><Link to="/games">Preferências dos jogos</Link>
          <Link to="/games?fortnite=1">Restaurar perfil do Fortnite</Link><Link to="/network-cleanup">Diagnóstico de rede</Link>
        </div>
      </>}
      {panel==="log" && <section className={style}>
        <div className="mb-4 flex flex-wrap gap-3">
          <input value={query} aria-label="Pesquisar histórico" placeholder="Buscar no histórico" className="min-w-0 flex-1 rounded-xl border border-white/10 bg-transparent px-3 py-2 text-sm"
            onChange={e=>{setQuery(e.target.value);setPage(0);}}/>
          <select value={outcome} aria-label="Resultado" onChange={e=>{selectOutcome(e.target.value);setPage(0);}} className="rounded-xl bg-[#181827] p-2 text-sm text-white">
            <option value="all">Todos os resultados</option><option value="ok">Sucesso</option><option value="error">Falha</option>
          </select>
        </div>
        {data.incomplete && <p className="text-xs text-amber-400">Parte dos registros locais não pôde ser lida.</p>}
        {history.slice(cur*size,(cur+1)*size).map((e,i)=><div key={i} className="flex items-center justify-between gap-3 border-t border-white/10 py-3 text-sm">
          <div>{e.title}<p className={muted}>{when(e.at)} · {groups[e.group]} · {e.action}</p></div>
          <span className={e.ok?"text-emerald-500":"text-rose-400"}>{e.ok?"Sucesso":"Falha"}</span>
        </div>)}
        <div className="mt-3 flex items-center justify-between gap-2 text-xs">
          <button disabled={!cur} className="btn-ghost" onClick={()=>setPage(cur-1)}>Anterior</button>
          <span>{history.length} registros · {cur+1}/{pages}</span><button disabled={cur+1>=pages} className="btn-ghost" onClick={()=>setPage(cur+1)}>Próxima</button>
        </div>
      </section>}
      {panel==="full" && <section className={style}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="font-semibold">Cópias do sistema</h2><p className={muted}>Autenticidade do manifesto e integridade SHA-256 dos arquivos. Para gerenciar as cópias, abra Configurações → Backups.</p></div>
          <button className="btn-ghost" disabled={pending} onClick={()=>setSelection({create:true})}>Criar backup</button>
        </div>
        {!backups.length && <p className={muted}>Nenhum backup completo neste PC.</p>}
        {backups.map((b,i)=><div key={i} className="flex justify-between border-t border-white/10 py-3 text-sm">
          <span>{when(b.at)}</span><span className={b.valid?"text-emerald-500":"text-amber-500"}>{b.valid?"Autenticado":"Não autenticado"}</span>
        </div>)}
      </section>}
      <p className={muted}>Atualizado em {when(data.at)} · A exportação inclui o histórico local disponível e o estado dos ajustes. Dados de conta, endereços IP e caminhos de arquivos ficam de fora.</p>
    </>}
  </div>;
}
