import React, { useEffect, useState } from "react";
import { RefreshCw, RotateCcw, Check } from "lucide-react";

const presets=["extreme","competitive","balanced"];
const titles=["Extremo","Competitivo","Equilibrado"];
const captions=["Priorizar FPS","Priorizar visibilidade","Preservar detalhes"];
export default function GameVideo({gameId,installId}){
  const [data,set]=useState(null), [account,pick]=useState(""), [version,refresh]=useState(0);
  const [mode,choose]=useState(1), [busy,work]=useState(false), [confirm,ask]=useState("");
  const [message,say]=useState("");
  useEffect(()=>{
    let live=true;
    set(null); ask(""); work(true);
    window.api.invoke("games:graphics",{gameId,installId,account}).then(r=>{
      if(!live)return;
      if(!r?.ok)throw Error(r?.error||"Falha na leitura.");
      set(r);choose(Math.max(0,presets.indexOf(r.recommended)));
    }).catch(e=>{if(live)say(e.message);}).finally(()=>{if(live)work(false);});
    return ()=>{live=false;};
  },[gameId,installId,version,account]);
  async function save(){
    if(!confirm||busy)return;
    work(true);say("");
    try{
      const r=await window.api.invoke("games:configure",{gameId,installId,account:data.account,
        hash:data.hash,preset:presets[mode],action:confirm,confirmed:true});
      if(!r?.ok)throw Error(r?.error||"Não foi possível gravar.");
      set({...data,...r});
      say(confirm==="restore"?"Configuração original restaurada.":"Perfil salvo e verificado. Confira o resultado ao abrir o jogo.");
    }catch(e){say(e.message);}
    finally{ask("");work(false);}
  }
  const dirty=data?.rows.some(r=>r.now!==r.choices[mode]);
  return <div className="space-y-4 text-sm text-slate-200">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h3 className="font-semibold">Qualidade gráfica</h3>
        <p className="text-xs text-slate-400">{data?data.pc.ram+" GB RAM · "+data.pc.threads+" processadores lógicos · "+(data.pc.video?.name||"VRAM indisponível"):busy?"Consultando preferências…":"Leitura indisponível"}</p></div>
      <button className="btn-ghost" disabled={busy} onClick={()=>{say("");refresh(v=>v+1);}}><RefreshCw size={14}/>Atualizar leitura</button>
    </div>
    {data&&<>
      {data.accounts.length>1&&<label className="block">Perfil local
        <select className="ml-3 rounded-lg bg-slate-900 p-2" disabled={busy} value={data.account||""} onChange={e=>{say("");pick(e.target.value);}}>
          <option value="">Selecionar conta</option>
          {data.accounts.map((a,i)=><option key={a.account} value={a.account}>Perfil {i+1} · salvo em {new Date(a.date).toLocaleString("pt-BR")}</option>)}
        </select></label>}
      <div className="grid gap-2 sm:grid-cols-3">
        {presets.map((id,i)=><button key={id} aria-pressed={i===mode} disabled={busy} onClick={()=>{choose(i);ask("");say("");}}
          className={"rounded-xl border p-3 text-left transition-colors "+(mode===i?"border-violet-400 bg-violet-400/10":"border-white/10 hover:bg-white/5")}>
          <span className="font-semibold">{titles[i]}</span>{id===data.recommended&&<span className="ml-2 text-xs text-violet-300">Sugerido</span>}
          <span className="mt-1 block text-xs text-slate-400">{captions[i]}</span>
        </button>)}
      </div>
      <div className="rounded-xl border border-white/10 px-4">
        <table className="w-full text-left text-sm"><thead className="text-xs text-slate-400"><tr><th className="py-3">Opção</th>{data.rows[0].now!=null&&<th>Atual</th>}<th>{titles[mode]}</th></tr></thead>
          <tbody>{data.rows.map(r=><tr key={r.title} className="border-t border-white/5"><td className="py-2">{r.title}</td>
            {r.now!=null&&<td className="text-slate-400">{r.now}</td>}<td className="text-violet-200">{r.choices[mode]}</td></tr>)}</tbody>
        </table>
      </div>
      {!!data.latency&&<p className="rounded-lg bg-violet-500/10 p-3 text-xs leading-5 text-violet-100"><b className="block text-sm">Menos atraso neste jogo</b>{data.latency} O efeito é maior quando a placa de vídeo está em 100%.</p>}
      {data.notice&&<div className="space-y-1 rounded-lg bg-white/5 p-3"><p>{data.notice}</p><p className="text-xs text-slate-300">1. Abra {data.menu}.</p><p className="text-xs text-slate-300">2. Anote os valores originais, ajuste as opções da tabela e salve no jogo.</p></div>}
      {data.conflict&&<p role="alert" className="text-amber-200">O jogo alterou preferências desde o backup. Gravação suspensa para preservar suas alterações.</p>}
      {data.editable&&!data.conflict&&<div className="flex flex-wrap items-center gap-3">
        {confirm?<><p className="w-full text-sm">{confirm==="apply"?"Aplicar o perfil "+titles[mode]+"? O painel guardará os valores originais.":"Restaurar os valores de antes do primeiro perfil?"} Feche o jogo antes de confirmar.</p>
          <button className="btn-primary" disabled={busy} onClick={save}>{busy?"Verificando…":"Confirmar"}</button>
          <button className="btn-ghost" disabled={busy} onClick={()=>ask("")}>Cancelar</button></>:<>
          <button className="btn-primary" disabled={busy||!dirty} onClick={()=>ask("apply")}><Check size={15}/>{dirty?"Aplicar perfil":"Perfil atual"}</button>
          <button className="btn-ghost" disabled={busy||!data.backup} onClick={()=>ask("restore")}><RotateCcw size={15}/>Restaurar original</button></>}
      </div>}
    </>}
    {message&&<p role="status" className="text-sm text-slate-200">{message}</p>}
  </div>;
}
