import React, { useCallback, useEffect, useState } from "react";
import { MonitorUp } from "lucide-react";

const call = async (channel, args) => {
  const res = await window.api.invoke("display:" + channel, args);
  if (!res?.ok) throw new Error(res?.error || "O Windows não respondeu.");
  return res;
};

// Frequência do monitor e limite de FPS. A troca volta sozinha se a pessoa não confirmar a tempo.
export default function DisplayRate() {
  const [displays, setDisplays] = useState(null);
  const [trial, setTrial] = useState(null);
  const [left, setLeft] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);

  const run = useCallback(async work => {
    setBusy(true);
    setMessage(null);
    try { await work(); }
    catch (error) { setMessage({ error: true, text: error.message }); }
    finally { setBusy(false); }
  }, []);
  const load = useCallback(() => run(async () => setDisplays((await call("status")).displays)), [run]);
  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!trial) return;
    const tick = setInterval(() => {
      const seconds = Math.max(0, Math.ceil((trial.until - Date.now()) / 1000));
      setLeft(seconds);
      if (seconds) return;
      clearInterval(tick);
      setTrial(null);
      // O processo principal já desfez a troca. Espera o driver assentar antes de reler.
      setTimeout(() => load().then(() => setMessage({ text: "Sem confirmação, a frequência anterior voltou." })), 2500);
    }, 250);
    return () => clearInterval(tick);
  }, [trial, load]);

  const change = display => run(async () => {
    const { confirmMs } = await call("set-hz", { device: display.device, hz: display.best });
    setLeft(Math.ceil(confirmMs / 1000));
    setTrial({ hz: display.best, until: Date.now() + confirmMs });
  });
  const answer = keep => run(async () => {
    const hz = trial.hz;
    setTrial(null);
    setDisplays((await call("confirm", keep)).displays);
    setMessage({ text: keep ? "Monitor em " + hz + " Hz." : "Frequência anterior restaurada." });
  });

  return <div className="rounded-2xl border border-white/[0.09] bg-[#10111b] p-4">
    <h3 className="flex items-center gap-2 text-sm font-semibold text-white"><MonitorUp size={16} className="text-violet-300" /> Frequência do monitor e limite de FPS</h3>
    {displays?.map(d => <div key={d.device} className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-white/5 pt-3">
      <div className="min-w-0">
        <p className="text-sm text-white">{d.name}{d.primary && displays.length > 1 ? " · principal" : ""} · {d.width} × {d.height}</p>
        <p className={"mt-1 text-xs " + (d.wrong ? "text-amber-300" : "text-slate-400")}>
          {d.wrong ? "Está em " + d.hz + " Hz, mas aceita " + d.best + " Hz nesta resolução." : d.hz + " Hz, o máximo que ele informa nesta resolução."}
        </p>
        {!!d.cap && <p className="mt-1 text-xs text-slate-400">Com G-SYNC ou FreeSync ligado, limite o jogo a <strong className="text-white">{d.cap} FPS</strong>{d.wrong ? " (ou " + d.bestCap + " em " + d.best + " Hz)" : ""}. Isso evita atraso e tela rasgada.</p>}
      </div>
      {d.wrong && !trial && <button className="btn-primary text-xs" disabled={busy} onClick={() => change(d)}>Usar {d.best} Hz</button>}
    </div>)}
    {!displays && !message && <p className="mt-3 text-xs text-slate-400">Consultando o monitor…</p>}
    {displays?.length === 0 && <p className="mt-3 text-xs text-slate-400">Nenhum monitor informado pelo Windows.</p>}
    {trial && <div role="alertdialog" aria-label="Confirmar frequência" className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/30 bg-amber-400/5 p-3 text-xs text-amber-100">
      <span>A imagem está boa em {trial.hz} Hz? Volta sozinho em {left} s.</span>
      <span className="flex gap-2"><button className="btn-primary" disabled={busy} onClick={() => answer(true)}>Manter</button>
        <button className="btn-ghost" disabled={busy} onClick={() => answer(false)}>Voltar</button></span>
    </div>}
    {message && <p role="status" className={"mt-3 text-xs " + (message.error ? "text-rose-300" : "text-emerald-300")}>{message.text}</p>}
  </div>;
}
