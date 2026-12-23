import React, { useEffect, useState } from "react";
import DisplayRate from "./DisplayRate.jsx";
import { Monitor, RefreshCw, Gamepad2, ArrowUpRight } from "lucide-react";

const modes = [["system", "Padrão do Windows"], ["performance", "Alto desempenho"], ["saving", "Economia de energia"]];
const card = "rounded-2xl border border-white/[0.09] bg-[#10111b] p-4";
const link = "inline-flex items-center gap-1 text-xs font-semibold text-violet-300 hover:text-violet-200 disabled:opacity-50";

export default function GpuPanel() {
  const [info, setInfo] = useState(null);
  const [game, setGame] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);

  async function invoke(channel, args) {
    setBusy(true);
    setMessage(null);
    try {
      const res = await window.api.invoke("gpu:" + channel, args);
      if (res?.canceled) return;
      if (!res?.ok) throw new Error(res?.error || "O Windows não respondeu.");
      if (channel === "info") setInfo(res);
      if (channel === "select-game") setGame(res);
      if (channel === "preference") {
        setGame(prev => ({ ...prev, preference: res.preference }));
        setMessage({ text: "Preferência verificada. Reabra o jogo para usar a nova configuração." });
      }
    } catch (error) {
      setMessage({ error: true, text: error.message });
    } finally { setBusy(false); }
  }
  useEffect(() => { invoke("info"); }, []);
  const open = page => invoke("open-settings", page);
  return <section className="mb-4 space-y-3">
    <div className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-xs font-semibold text-violet-300"><Monitor size={16} /> Placas de vídeo e monitor</h3>
        <button className={link} disabled={busy} onClick={() => invoke("info")}><RefreshCw size={13} /> Atualizar leitura</button>
      </div>
      {info?.adapters?.length ? info.adapters.map((gpu,i) => <div key={i} className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-white/5 pt-3">
        <div><strong className="text-base text-white">{gpu.name}</strong><p className="mt-1 text-xs text-slate-400">Driver {gpu.driver || "indisponível"}</p></div>
        <div className="flex flex-col items-start gap-1 sm:items-end">
          <strong className="text-sm text-white">{gpu.width && gpu.height ? gpu.width + " × " + gpu.height : "Sem resolução informada"}{gpu.hz > 1 ? " · " + gpu.hz + " Hz" : ""}</strong>
          <button className={link} disabled={busy} onClick={() => open("display")}>Ajustar frequência <ArrowUpRight size={13}/></button>
        </div>
      </div>) : <p className="mt-3 text-xs text-slate-400">{busy ? "Consultando o Windows…" : "Nenhum adaptador identificado."}</p>}
    </div>
    <DisplayRate />
    <div className="grid gap-3 xl:grid-cols-2">
      <div className={card}>
        <h3 className="flex items-center gap-2 text-sm font-semibold text-white"><Gamepad2 size={16} className="text-violet-300" /> GPU por jogo</h3>
        <p className="my-2 text-xs leading-5 text-slate-400">Escolha o .exe do jogo. A preferência é mais útil em PCs com duas GPUs.</p>
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn-ghost text-xs" disabled={busy} onClick={() => invoke("select-game")}>{game ? "Trocar jogo" : "Escolher jogo"}</button>
          <button className={link} disabled={busy} onClick={() => open("graphics")}>Gráficos do Windows <ArrowUpRight size={13}/></button>
        </div>
        {game && <div className="mt-3 space-y-2">
          <p className="break-all text-xs font-medium text-white">{game.name}</p>
          <div className="flex flex-wrap gap-2">{modes.map(([mode, label]) => <button key={mode} aria-pressed={game.preference === mode}
            className="rounded-lg border border-white/10 px-2 py-1.5 text-xs text-slate-300 aria-pressed:border-violet-400/60 aria-pressed:bg-violet-500/20 aria-pressed:text-violet-200 disabled:opacity-100"
            disabled={busy || game.preference === mode} onClick={() => invoke("preference", { id: game.id, mode })}>{label}</button>)}</div>
        </div>}
      </div>
      <div className={card}>
        <h3 className="text-sm font-semibold text-white">Agendamento de GPU por hardware</h3>
        <p className="mt-2 text-xs text-violet-300">Preferência HAGS · {info?.hags === 2 ? "Ativada" : info?.hags === 1 ? "Desativada" : info ? "Padrão do Windows" : "Sem leitura"}</p>
        <p className="my-2 text-xs leading-5 text-slate-400">Se disponível, teste no seu jogo em Benchmark FPS, em Prova real de um ajuste. O resultado depende do jogo e do driver.</p>
        <button className={link} disabled={busy} onClick={() => open("defaults")}>Abrir ajustes gráficos padrão <ArrowUpRight size={13}/></button>
      </div>
    </div>
    {message && <p role="status" className={message.error ? "text-xs text-rose-300" : "text-xs text-emerald-300"}>{message.text}</p>}
  </section>;
}
