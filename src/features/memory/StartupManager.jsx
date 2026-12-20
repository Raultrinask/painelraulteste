import React,{useState} from "react";

export default function StartupManager(){
  const [items,set]=useState(null);
  const [busy,work]=useState(false);
  const [pending,ask]=useState(null);
  const [msg,tell]=useState("");
  async function load(item) {
    if(busy)return;
    work(true);tell("");ask(null);
    try {
      if(item) {
        const res=await window.api.invoke("apps:toggleTweak",{appId:item.id,tweakId:"startup",enable:!item.backup});
        tell(res?.ok?(item.backup?"Inicialização restaurada.":"Entrada pausada para o próximo login."):res?.error||"Falha ao salvar.");
      }
      const next=await window.api.invoke("memory:startup-list");
      if(!next?.ok)throw Error();
      set(next.apps);
    } catch {tell("Não foi possível consultar a inicialização. Confira em Configurações do Windows.");}
    finally {work(false);}
  }
  return <details className="border-b border-white/10 py-2.5" onToggle={e=>{if(e.currentTarget.open&&!items)load();}}>
    <summary className="cursor-pointer text-sm text-slate-200">Gerenciar inicialização</summary>
    <p className="my-2 text-xs leading-5 text-slate-400">Entradas do usuário reconhecidas pelo painel. A pausa guarda uma cópia e só afeta o próximo login.</p>
    {items?.map(item=><div key={item.id} className="flex items-center justify-between gap-2 border-b border-white/5 py-2 text-xs">
      <span>{item.name}</span>
      {item.conflict?<span className="text-amber-200">Revise no Windows</span>:
        <button className="text-violet-200 underline" disabled={busy} onClick={()=>ask(item)}>{item.backup?"Restaurar":"Pausar"}</button>}
    </div>)}
    {items?.length===0 && <p className="my-2 text-xs">Nenhuma entrada compatível localizada.</p>}
    {pending && <div className="my-2 rounded-xl bg-black/25 p-3 text-xs">
      <p>{pending.backup?"Restaurar":"Pausar"} a inicialização de {pending.name}?</p>
      <button className="btn-ghost mt-2 mr-2" onClick={()=>load(pending)}>Confirmar</button>
      <button onClick={()=>ask(null)}>Cancelar</button>
    </div>}
    {msg && <p role="status" className="my-2 text-xs text-slate-300">{msg}</p>}
    <button className="mt-2 text-xs text-violet-300" disabled={busy} onClick={()=>load()}>{busy?"Consultando…":"Atualizar lista"}</button>
  </details>;
}
