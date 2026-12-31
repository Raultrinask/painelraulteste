import React, { useState } from "react";
import { ShieldCheck } from "lucide-react";

/** Reabre o painel como administrador. O Windows pede a permissão antes de o painel fechar. */
export default function RestartAsAdmin({ className = "" }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const restart = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await window.api.invoke("system:restart-admin");
      if (!res?.ok) throw new Error(res?.error || "O painel não conseguiu reabrir.");
    } catch (err) {
      setError(String(err?.message || err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={className}>
      <button type="button" className="btn-ghost inline-flex items-center gap-2 text-xs" disabled={busy} onClick={restart}>
        <ShieldCheck size={14} />{busy ? "Aguardando a permissão…" : "Reabrir como administrador"}
      </button>
      {error && <p role="alert" className="mt-1.5 text-[11px] leading-relaxed sem-warn-text">{error}</p>}
    </div>
  );
}
