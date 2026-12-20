import { useState, useEffect, useRef } from "react";

export default function useDnsTest(ifIndex, visible, enabled, allowHistory, alert, select) {
  const [state, setState] = useState({history:[]});
  const current = useRef(null);
  const loaded = useRef(false);
  useEffect(() => {
    loaded.current = false;
    setState({ history:[] });
    const off = window.api?.on?.("network:dns-progress", data => {
      if (current.current === data?.requestId) setState(s => ({ ...s, progress:data }));
    });
    return () => {
      off?.();
      if (current.current) window.api.invoke("network:cancel-dns", {requestId:current.current}).catch(()=>{});
      current.current = null;
    };
  }, [ifIndex, enabled, allowHistory]);

  useEffect(() => {
    if (!visible || !enabled || !allowHistory || !ifIndex || loaded.current) return;
    let live = true;
    window.api.invoke("network:dns-history", {ifIndex}).then(res => {
      if (!live || !res?.ok || loaded.current) return;
      loaded.current = true;
      setState(s => ({...s, history:res.history}));
    }).catch(()=>{});
    return () => { live=false; };
  }, [ifIndex, visible, enabled, allowHistory]);

  async function run(criterion) {
    if (!enabled) return alert({ type:"warning", title:"Recurso VIP",message:"Análise de estabilidade disponível para assinantes VIP." });
    if (!ifIndex) return alert({ type:"warning",title:"Adaptador",message:"Selecione uma conexão ativa." });
    if (current.current) {
      await window.api.invoke("network:cancel-dns",{requestId:current.current}).catch(()=>{});
      return;
    }
    const requestId = crypto.randomUUID();
    current.current = requestId;
    setState(s=>({...s, running:true,progress:null}));
    try {
      const result = await window.api.invoke("network:benchmark-dns",{ifIndex,requestId,
        criterion:criterion==="median"?"median":"stability"});
      if (current.current !== requestId) return;
      if (result?.cancelled) return alert({type:"info",title:"Teste cancelado",message:"Nenhuma alteração foi aplicada."});
      if (!result?.ok) throw new Error(result?.error || "Teste de DNS indisponível.");
      loaded.current = true;
      setState(s=>({...s, report:result, history:result.history?.length ? result.history : s.history}));
      if (result.recommended) select(result.recommended.id);
      alert({ type:result.warning ? "warning" : "success",title:"Teste concluído",
        message:result.warning || (result.recommended ? "Recomendado · " + result.recommended.name + ". Seu DNS continua o mesmo." : "Nenhum par elegível para recomendação.") });
    } catch (err) {
      if (current.current === requestId) alert({type:"error",title:"Falha no teste",message:err.message});
    } finally {
      if (current.current === requestId) {
        current.current = null;
        setState(s=>({...s,running:false,progress:null}));
      }
    }
  }
  return { ...state, run };
}
