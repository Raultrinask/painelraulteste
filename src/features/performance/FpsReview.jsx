import React,{useState} from "react";
import { useSystemStore } from "../../store/systemStore.js";
import { compareFps } from "./fpsMath.mjs";

const labels={screen:"Compatibilidade de tela cheia",cpu:"Prioridade de CPU",io:"Prioridade de E/S",page:"Prioridade de memória",gpu:"Preferência de GPU"};
const globalLabels={disable_fse:"Tela cheia global",disable_mpo:"MPO",system_profile_games:"MMCSS de jogos",
  system_profile_responsiveness:"Reserva de CPU",dxgi_flip_model:"Jogos em janela",disable_nic_interrupt_moderation:"Interrupções da placa de rede",
  disable_sysmain:"SysMain",disable_wsearch:"Indexação"};
const keyOf=r=>r.exe+"-"+r.field;
const storage="fps-compare-v1";
function initial(){
  try { const v=JSON.parse(localStorage.getItem(storage)); if(typeof v?.before==="string" && typeof v.after==="string" && [v.before,v.after].every(s=>/^[0-9., ]{0,48}$/.test(s))) return v; } catch {}
  return {before:"",after:""};
}
export default function FpsReview() {
  const [data,setData]=useState(null);
  const [note,say]=useState("");
  const [busy,setBusy]=useState(false);
  const [choice,choose]=useState("");
  const [confirm,ask]=useState(null);
  const [scores,set]=useState(initial);
  const statuses=useSystemStore(s=>s.optimizations.statuses);
  const result=compareFps(scores.before,scores.after);
  const rows=data?.rows||[];
  const paused=rows.find(r=>r.paused);
  const selected=choice||paused?.exe||rows[0]?.exe;
  const affected=rows.filter(r=>r.exe===selected);
  const invalid=(data?.backups||[]).filter(b=>!b.valid);
  const active=Object.keys(globalLabels).filter(id=>statuses[id]?.status==="applied");
  function score(next) {set(next);try {localStorage.setItem(storage,JSON.stringify(next));} catch {}}
  async function refresh(row) {
    if(busy)return;
    setBusy(true);ask(null);say("");
    try {
      if(row) {
        const response=await window.api.invoke("fps:test-change",{exe:row.exe,field:row.field,action:row.paused?"restore":"pause"});
        if(!response?.ok) throw Error(response?.error||"Não foi possível confirmar o teste.");
        say(row.paused?"Valor anterior confirmado. Abra o jogo novamente.":"Ajuste pausado. Abra o jogo, repita a medição e depois reponha o valor.");
      }
      const value=await window.api.invoke("fps:review");
      if(!value?.ok)throw Error(value?.error||"Falha na leitura.");
      setData(value);
      choose(value.rows.find(r=>r.paused)?.exe||value.rows.find(r=>r.exe===choice)?.exe||value.rows[0]?.exe||"");
    } catch(e){say(e.message);}
    finally {setBusy(false);}
  }
  const report=data && [
    "Painel "+data.version+" · "+(selected||"sem perfil detectado"),
    "FPS antes / depois · "+scores.before+" / "+scores.after,
    result ? "Medianas "+result.before+" → "+result.after+" FPS ("+result.percent+"%)":"Medição incompleta",
    ...affected.map(r=>labels[r.field]+" · "+(r.paused?"em teste":r.value)+(r.bare?" (sem caminho)":"")),
    "Detectados no Windows · "+(active.map(id=>globalLabels[id]).join(", ")||"sem registros confirmados"),
    "Backups incompletos · "+(invalid.map(b=>b.id).join(", ")||"nenhum")
  ].join("\n");
  return <details className="mt-3 border-t border-white/10 pt-3 text-xs leading-5 text-slate-300"
    onToggle={e=>{if(e.currentTarget.open && !data && !busy)refresh();}}>
    <summary className="cursor-pointer font-semibold text-violet-200">Investigar queda de FPS</summary>
    <p className="my-2">Com o Modo Partida desligado, repita o mesmo trecho três vezes após aquecer o jogo. Mantenha resolução, modo de tela, limite de FPS, V-Sync e alimentação iguais. Mude uma coisa por vez.</p>
    <div className="grid gap-3 sm:grid-cols-2">
      {["before","after"].map(k=><label key={k}>{k==="before"?"Antes do teste":"Com um ajuste pausado"} · FPS
        <input className="mt-1 block w-full rounded-lg border border-white/10 bg-black/30 p-2 text-white" maxLength={48}
          value={scores[k]} placeholder={k==="before"?"300 302 298":"200 195 205"}
          onChange={e=>score({...scores,[k]:e.target.value.replace(/[^0-9. ,]/g,"")})}/>
      </label>)}
    </div>
    <p className="my-2 text-white">{result?"Mediana · "+result.before+" → "+result.after+" FPS ("+(result.percent>0?"+":"")+result.percent+"%)":"Informe três valores separados por espaço em cada campo. As medições ficam salvas neste PC."}</p>
    <div className="flex flex-wrap items-center gap-2">
      <button disabled={busy} className="btn-ghost" onClick={()=>refresh()}>{busy?"Verificando…":"Reler perfis"}</button>
      <button className="btn-ghost" onClick={()=>score({before:"",after:""})}>Limpar medições</button>
      {rows.length>0 && <select aria-label="Executável do teste" value={selected} disabled={busy||!!paused}
        className="rounded-lg bg-[#191925] p-2" onChange={e=>{choose(e.target.value);ask(null);}}>
        {[...new Set(rows.map(r=>r.exe))].map(exe=><option key={exe}>{exe}</option>)}
      </select>}
    </div>
    {paused && <p className="mt-2 font-semibold text-amber-300">Teste em andamento para {paused.exe}. Reponha o valor ao terminar a comparação.</p>}
    {note && <p className="mt-2 text-amber-200" role="status">{note}</p>}
    {data && <div className="mt-3 space-y-2">
      {invalid.length>0 && <p className="text-amber-200">Backup incompleto · {invalid.map(b=>b.title).join(", ")}. Para recuperar os valores originais, use uma cópia válida anterior.</p>}
      {active.length>0 && <p>Ajustes globais detectados · {active.map(id=>globalLabels[id]).join(", ")}. A origem pode ser externa ao painel.</p>}
      <p>{rows.length?"Valores compatíveis com perfis antigos. A presença de uma entrada não confirma quem a criou nem seu efeito no jogo.":"Nenhum valor do perfil antigo encontrado nos jogos do catálogo."}</p>
      {affected.map(r=><div key={keyOf(r)} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-black/20 p-2">
        <span>{labels[r.field]} · {r.paused?"Pausado":r.value}{r.bare?" · sem caminho completo":""}</span>
        {r.currentGpu && !r.paused ? <span>Restaure em Jogos</span> : r.ambiguous && !r.paused ? <span>Vários caminhos · revise manualmente</span> :
          <button className="btn-ghost" disabled={busy||!!paused&&!r.paused} onClick={()=>ask(r)}>{r.paused?"Repor valor":"Testar sem este ajuste"}</button>}
      </div>)}
      {confirm && <div className="space-y-2 rounded-xl border border-amber-400/30 p-3 text-amber-100">
        <p>{confirm.exe} · {labels[confirm.field]}. Feche o jogo. {confirm.paused?"O painel vai repor o valor salvo.":"O painel salvará o valor atual e removerá só essa preferência. Ela ficará pausada até você clicar em Repor valor."} Ajustes de prioridade podem exigir administrador.</p>
        <button className="btn-primary mr-2" onClick={()=>refresh(confirm)}>Confirmar</button>
        <button className="btn-ghost" onClick={()=>ask(null)}>Cancelar</button>
      </div>}
      <details><summary className="cursor-pointer">Relatório local para copiar</summary>
        <textarea className="mt-2 w-full rounded-xl bg-black/25 p-3" aria-label="Relatório de FPS" rows={8} readOnly value={report} onFocus={e=>e.target.select()}/>
      </details>
    </div>}
  </details>;
}
