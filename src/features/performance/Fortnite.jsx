import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Crosshair, RotateCcw, Gauge, RefreshCw, Cloud } from "lucide-react";
import { useEntitlementsStore } from "../../store/entitlementsStore.js";

const profiles={extreme:"Extremo",competitive:"Competitivo",balanced:"Equilibrado"};
const labels={resolution:"Resolução 3D",distance:"Distância de visão",texture:"Texturas",shadows:"Sombras",effects:"Efeitos",vsync:"V-Sync"};
const levels=["Baixo","Médio","Alto","Épico"];
const color="rounded-lg border border-white/10 bg-[#141523] p-2 text-xs text-slate-100";
function format(k,v){
  if(v==null)return "Manter";
  if(k==="vsync")return String(v).toLowerCase()==="true"?"Ligado":"Desligado";
  if(k==="resolution")return Number(v)+"%";
  return levels[+v]??String(v);
}

function AccountProfiles({settings,onPick}) {
  const vip=useEntitlementsStore(s=>s.isVip);
  const [name,setName]=useState("");
  const [result,setResult]=useState(null);
  const [error,warn]=useState("");
  const [busy,setBusy]=useState(false);
  const [remove,ask]=useState(null);
  useEffect(()=>{setResult(null);setName("");ask(null);},[vip]);
  useEffect(()=>window.api?.auth?.onAuthStateChanged?.(()=>{setResult(null);ask(null);}),[]);
  async function sync(action,id) {
    setBusy(true);warn("");
    try {
      const r=await window.api.invoke("fortnite:profiles",{action,id,name:name.trim(),settings});
      if (!r?.ok)throw Error(r?.error||"Perfil indisponível.");
      setResult(r);ask(null);if(action==="save")setName("");
    } catch(e){warn(e.message);}
    finally {setBusy(false);}
  }
  return <details className="mt-4 rounded-xl border border-white/10 p-3 text-xs">
    <summary className="cursor-pointer text-violet-200">Perfis da conta · VIP</summary>
    {vip ? <>
      <p className="my-2 text-slate-400">Ao salvar, apenas o nome e as seis preferências vão para o servidor da conta. Carregar um perfil abre a prévia.</p>
      <div className="flex flex-wrap items-center gap-2">
        <input className={color} aria-label="Nome do perfil" value={name} onChange={e=>setName(e.target.value)} placeholder="Nome do perfil" maxLength={40}/>
        <button disabled={busy||!name.trim()} className="btn-ghost" onClick={()=>sync("save")}>Salvar perfil</button>
        <button disabled={busy} className="btn-ghost" onClick={()=>sync("list")}><Cloud size={14}/>Sincronizar</button>
      </div>
      {result && <p className="mt-2 text-slate-400">{result.local?"Portal local deste PC":"Portal da conta"} · {result.profiles.length} perfil(is)</p>}
      {result?.profiles?.map(p=><div className="mt-2 flex flex-wrap items-center gap-3" key={p.id}>
        <button className="text-violet-200 underline" disabled={busy} onClick={()=>onPick(p)}>{p.name} · {p.settings.resolution}%</button>
        <button disabled={busy} className="text-rose-300" onClick={()=>remove===p.id?sync("delete",p.id):ask(p.id)}>{remove===p.id?"Confirmar exclusão":"Excluir"}</button>
        {remove===p.id && <button onClick={()=>ask(null)}>Cancelar</button>}
      </div>)}
      {error && <p role="alert" className="mt-2 text-amber-200">{error}</p>}
    </> : <p className="mt-2 text-slate-400">Os três perfis locais estão disponíveis. O VIP permite salvar combinações próprias na conta.</p>}
  </details>;
}

export default function Fortnite({detected}) {
  const navigate=useNavigate();
  const [data,set]=useState(null);
  const [settings,pick]=useState(null);
  const [preset,select]=useState("");
  const [message,say]=useState("");
  const [working,setWorking]=useState("");
  const [confirm,ask]=useState("");
  function choose(id,s){select(id);pick(s);ask("");say("");}
  async function read(){
    if(working)return;
    setWorking("read");say("");ask("");
    try {
      const next=await window.api.invoke("fortnite:inspect");
      if(!next?.ok)throw Error("Leitura indisponível.");
      set(next);choose(next.recommended,next.presets[next.recommended]);
    } catch {say("Não foi possível ler a instalação. Tente atualizar.");}
    finally {setWorking("");}
  }
  useEffect(()=>{read();},[]);
  async function apply(action){
    setWorking(action);ask("");say("");
    try {
      const r=await window.api.invoke("fortnite:configure",{hash:data.hash,action,settings});
      if(!r?.ok)throw Error(r?.error||"O Windows não confirmou a alteração.");
      set({...data,...r});
      say(action==="restore"?"Preferências anteriores restauradas.":"Gravação verificada. Abra o jogo e confira o resultado antes de medir.");
    } catch(e){say(e.message);}
    finally {setWorking("");}
  }
  const active=data?.values;
  const increases=active && settings?.resolution>Number(active.resolution);
  const dirty=active && Object.keys(labels).some(k=>settings[k]!==null && format(k,settings[k])!==format(k,active[k]));
  const blocked=!!working||(!detected&&!data?.installed&&!data?.backup)||!active||data?.open!==false||!!data?.conflicts?.length;
  const pc=data?.pc;
  return <section className="rounded-2xl border border-sky-300/20 bg-[#0d121e] p-5 text-sm text-slate-200">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3 text-left">
        <span className="rounded-xl bg-sky-400/10 p-3 text-sky-300"><Crosshair size={21}/></span>
        <span><strong className="block text-base text-white">Fortnite Performance</strong>
          <span className="text-xs text-slate-400">{!pc?"Perfis gráficos e restauração":(data.installed?"Instalação localizada":"Instalação não confirmada")+" · "+pc.ram+" GB de RAM · "+(pc.video?.name||"GPU não identificada")}</span>
        </span>
      </div>
      <div className="flex flex-wrap gap-2">
        <button className="btn-ghost" onClick={()=>navigate("/benchmark?exe=FortniteClient-Win64-Shipping.exe")}><Gauge size={14}/>Medir FPS</button>
      </div>
    </div>
    {<div className="mt-4 space-y-4 border-t border-white/10 pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <span>{pc && (pc.video?.total ? "VRAM · "+(pc.video.used!=null?pc.video.used+" / ":"")+pc.video.total+" MiB" : "VRAM não informada")} {data?.backup && " · Backup de "+new Date(data.backup).toLocaleString("pt-BR")}</span>
        <button className="btn-ghost" disabled={!!working} onClick={read}><RefreshCw size={14}/>{working==="read"?"Verificando…":"Atualizar leitura"}</button>
      </div>
      {settings && data && <>
        <div className="grid gap-2 sm:grid-cols-3">{Object.entries(profiles).map(([id,label])=>
          <button key={id} aria-pressed={preset===id} disabled={!!working} className={"rounded-xl border p-3 text-left "+(preset===id?"border-sky-300/70 bg-sky-400/10":"border-white/10 bg-white/[.02]")} onClick={()=>choose(id,data.presets[id])}>
            <span className="block font-semibold">{label} {data.recommended===id && <small className="ml-1 text-sky-300">Sugerido</small>}</span>
            <span className="text-xs text-slate-400">3D a {data.presets[id].resolution}% · {["Menos detalhes","Foco em fluidez","Mais nitidez"][Object.keys(profiles).indexOf(id)]}</span>
          </button>)}</div>
        <fieldset disabled={!!working} className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
          {Object.entries(labels).map(([k,label])=><label key={k} className="flex min-w-0 flex-col gap-1 text-xs">
            <span className="font-medium">{label}</span>
            <small className="text-slate-400">Atual · {active ? format(k,active[k]):"—"}</small>
            {k==="resolution"?<div className="flex items-center gap-1"><input className="min-w-0 grow accent-sky-400" aria-label={label} type="range" min={50} max={100} value={settings[k]}
              onChange={e=>choose("custom",{...settings,[k]:Number(e.target.value)})}/>{settings[k]}%</div>:
              <select className={color} aria-label={label} value={JSON.stringify(settings[k])} onChange={e=>choose("custom",{...settings,[k]:JSON.parse(e.target.value)})}>
                {(k==="vsync"?[null,true,false]:[0,1,2,3]).map(n=><option key={String(n)} value={JSON.stringify(n)}>{format(k,n)}</option>)}
              </select>}
          </label>)}
        </fieldset>
        {!!data.latency&&<p className="rounded-lg bg-sky-400/10 p-3 text-xs leading-5"><b className="block text-sm">Menos atraso neste jogo</b>{data.latency} O efeito é maior quando a placa de vídeo está em 100%.</p>}
        <p className="text-xs leading-5 text-slate-400">A sugestão considera RAM, CPU e VRAM. Meça antes e depois no mesmo cenário. O modo de renderização fica a seu critério no menu do Fortnite.</p>
        {increases && <p className="text-xs text-amber-200">Resolução 3D de {format("resolution",active.resolution)} para {settings.resolution}%. A imagem pode ganhar nitidez e exigir mais da GPU.</p>}
        {(data.warning||data.open!==false||!!data.conflicts?.length) && <p role="status" className="text-xs text-amber-200">{data.warning||(data.open!==false?"Feche o Fortnite e atualize a leitura para confirmar.":"Há valores diferentes do backup e do perfil. Confira as preferências antes de continuar.")}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn-primary" disabled={blocked||!dirty} onClick={()=>ask("apply")}>Aplicar perfil</button>
          <button className="btn-ghost" disabled={blocked||!data.backup} onClick={()=>ask("restore")}><RotateCcw size={14}/>Restaurar original</button>
          {working && <span className="text-xs">Verificando arquivo…</span>}
        </div>
        {confirm && <div className="flex flex-wrap items-center gap-3 rounded-xl bg-sky-400/10 p-3 text-xs">
          <span>{confirm==="apply"?"Gravar as preferências exibidas? A primeira configuração será guardada até a restauração.":"Repor as preferências anteriores ao primeiro perfil?"}</span>
          <button className="btn-primary" disabled={blocked} onClick={()=>apply(confirm)}>Confirmar</button>
          <button className="btn-ghost" onClick={()=>ask("")}>Cancelar</button>
        </div>}
        <AccountProfiles settings={settings} onPick={p=>choose(p.id,p.settings)}/>
      </>}
      {message && <p role="status" className="text-xs text-sky-200">{message}</p>}
    </div>}
  </section>;
}
