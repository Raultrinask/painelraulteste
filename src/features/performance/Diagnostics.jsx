import FpsReview from "./FpsReview.jsx";
import React, { useState, useEffect } from "react";
import DiagnosticView from "../../components/DiagnosticView.jsx";
import { Gamepad2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useBoost, boostLabel } from "./GameBoost.jsx";

export default function Diagnostics({memoryOnly=false}) {
  const [report,setReport]=useState(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [boost]=useBoost(!memoryOnly);
  const navigate=useNavigate();
  async function run() {
    setBusy(true); setError("");
    try {
      const r=await window.api.invoke("diagnostic:run");
      if (!r?.report) throw Error(r?.error || "Não foi possível concluir a leitura.");
      setReport(r.report);
    } catch(e) {setError(e.message);}
    finally {setBusy(false);}
  }
  useEffect(()=>{
    let live=true;
    window.api?.invoke("diagnostic:last").then(r=>{
      if (live && r?.report) setReport(prev=>prev || r.report);
      if (live && r?.running) run();
    }).catch(()=>{});
    return ()=>{live=false;};
  },[]);
  return (
    <DiagnosticView report={report} busy={busy} error={error} run={run} memoryOnly={memoryOnly}
      navigate={navigate}
      actions={!memoryOnly && <button className="btn-ghost" onClick={()=>navigate("/games")}><Gamepad2 size={15}/>Game Boost · {boostLabel(boost)}</button>}>
      {!memoryOnly && <FpsReview/>}
    </DiagnosticView>
  );
}
