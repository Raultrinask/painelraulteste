import { panelRead, dropRead } from "../lib/panelReads.mjs";
import { usageLevel } from "../lib/usageLevel.mjs";
import Diagnostics from "../features/performance/Diagnostics.jsx";
import MemoryAnalysis from "../features/memory/MemoryAnalysis.jsx";
import { recordSample } from "../features/memory/trends.mjs";
import { observeVisible } from "../lib/economy.js";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Activity, AlertTriangle, Cpu, ExternalLink, HardDrive, Layers3, MemoryStick, RefreshCw, RotateCcw, ShieldCheck, Sparkles } from "lucide-react";
import RestartAsAdmin from "../components/RestartAsAdmin.jsx";
import { openExternalUrl } from "../lib/openExternal.js";
import { useStandbyAutoStore } from "../lib/standbyAuto.js";

const CPU_Z_URL = "https://www.cpuid.com/softwares/cpu-z.html";

export default function Memory() {
  const [usage, setUsage] = useState(null);
  const [samples, setSamples] = useState([]);
  const [refreshId, setRefreshId] = useState(0);
  const [compression, setCompression] = useState(null);
  const [standby, setStandby] = useState(null);
  const [hardware, setHardware] = useState(null);
  const [usagePercent, setUsagePercent] = useState(null);
  const [isAdmin, setIsAdmin] = useState(null);
  const [busy, setBusy] = useState("");
  const [scanning, setScanning] = useState(true);
  const [message, setMessage] = useState(null);
  const isMountedRef = useRef(true);
  const autoStandby = useStandbyAutoStore();
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!autoStandby.enabled) return;
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, [autoStandby.enabled]);

  const remainingSec = autoStandby.enabled && autoStandby.nextRunAt
    ? Math.min(300, Math.max(0, Math.ceil((autoStandby.nextRunAt - nowMs) / 1000)))
    : 0;
  const countdownText = `${String(Math.floor(remainingSec / 60)).padStart(2, "0")}:${String(remainingSec % 60).padStart(2, "0")}`;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const lowRam = usage?.total>0 && usage.total<=8*1024**3;

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      if (document.hidden) return;
      try {
        const next = await panelRead("memory:usage");
        if (!active || !next?.total) return;
        setUsage(next);
        setSamples(prev => recordSample(prev, { ...next, at: Date.now() }));
        setUsagePercent(Math.round(100 * (1 - next.available / next.total)));
      } catch { /* Mantém a última leitura. */ }
    };
    const stop = observeVisible(refresh, lowRam ? 6000 : 3000);
    return () => { active = false; stop(); };
  }, [lowRam]);

  const scan = useCallback(async (force = false) => {
    if (!window.api?.invoke) {
      if (isMountedRef.current) {
        setMessage({ type: "error", text: "A comunicação com o painel não está disponível." });
        setScanning(false);
      }
      return;
    }
    if (isMountedRef.current) setScanning(true);
    if (force) setRefreshId(id => id + 1);
    const [compressionResult, standbyResult, adminResult, xmpResult] = await Promise.allSettled([
      panelRead("memory:compression", "status", force),
      panelRead("memory:standbylist", "status", force),
      panelRead("system:isAdmin"),
      panelRead("memory:xmp-status", force ? { force: true } : undefined, force),
    ]);

    if (!isMountedRef.current) return;

    setCompression(compressionResult.status === "fulfilled" && compressionResult.value?.ok ? compressionResult.value : { error: compressionResult.reason?.message || compressionResult.value?.error || "Não foi possível ler o Get-MMAgent." });
    setStandby(standbyResult.status === "fulfilled" && standbyResult.value?.ok ? standbyResult.value : { error: standbyResult.reason?.message || standbyResult.value?.error || "Não foi possível ler o estado da Standby List." });
    setIsAdmin(adminResult.status === "fulfilled" ? Boolean(adminResult.value?.isAdmin) : false);

    // Lógica para XMP/DCOP baseada no handler nativo dedicado
    if (xmpResult.status === "fulfilled" && xmpResult.value?.ok) {
      const { xmpActive, currentSpeed, nominalSpeed } = xmpResult.value;
      const currStr = Number.isFinite(Number(currentSpeed)) && Number(currentSpeed) > 0 ? `${currentSpeed}MHz` : "Desconhecida";
      const nomStr = Number.isFinite(Number(nominalSpeed)) && Number(nominalSpeed) > 0 ? `${nominalSpeed}MHz` : "N/D";
      const xmpStatusText = xmpActive
        ? `Ativo (${currStr})`
        : `Desativado (${currStr} / Nominal: ${nomStr})`;

      setHardware({ memory: { xmpStatus: xmpStatusText } });
    }

    setScanning(false);
  }, []);

  useEffect(() => { void scan(false); }, [scan]);

  const runCompression = async (action) => {
    if (!window.api?.invoke) return;
    setBusy(`compression-${action}`);
    setMessage(null);
    try {
      dropRead("memory:compression");
      const result = await window.api.invoke("memory:compression", action);
      if (!result?.ok) throw new Error(result?.error || "Não foi possível alterar a compactação.");
      if (isMountedRef.current) {
        setCompression(result);
        setMessage({ type: "success", text: result.message || "Estado aplicado e confirmado." });
      }
    } catch (error) {
      if (isMountedRef.current) setMessage({ type: "error", text: error?.message || String(error) });
      await scan(true);
    } finally {
      if (isMountedRef.current) setBusy("");
    }
  };

  const runStandby = async (action) => {
    if (!window.api?.invoke) return;
    setBusy(`standby-${action}`);
    setMessage(null);
    try {
      dropRead("memory:standbylist");
      const result = await window.api.invoke("memory:standbylist", action);
      if (!result?.ok) throw new Error(result?.error || "A operação da Standby List falhou.");
      if (isMountedRef.current) {
        if (action === "run") {
          const freed = result?.freedMb ? ` (${result.freedMb} MB liberados)` : "";
          setMessage({ type: "success", text: `A limpeza da memória cache e Standby List foi concluída com sucesso!${freed}` });
        } else {
          setMessage({ type: "success", text: result?.message || "Agendamento legado da Standby List removido." });
        }
      }
      await scan(true);
    } catch (error) {
      if (isMountedRef.current) setMessage({ type: "error", text: error?.message || String(error) });
    } finally {
      if (isMountedRef.current) setBusy("");
    }
  };

  const ramGB = Number(compression?.totalRamGB || Math.round((usage?.total || 0) / 1024 ** 3));
  const recommendationText = !ramGB ? "Atualize a leitura para obter uma recomendação."
    : ramGB <= 8 ? "Com pouca RAM, mantenha a compactação ligada e revise os apps que iniciam com o Windows."
    : usage?.pressure === "high" ? "Pouca RAM disponível. Salve seu trabalho e feche apps pesados sem uso antes de alterar a compactação."
    : "Mantenha a configuração do Windows. Ter bastante RAM, por si só, não exige desativar a compactação.";

  const xmpStatus = hardware?.memory?.xmpStatus || "Sem confirmação";
  const isXmpActive = xmpStatus.startsWith("Ativo");
  const xmpLabel = !hardware ? "Sem leitura" : isXmpActive ? "Provável" : "Não confirmado";

  return (
    <div className="mx-auto max-w-[1500px] space-y-6 px-4 pb-12 pt-5 md:px-7">
      <header className="rounded-2xl border border-white/10 bg-[#0f0e17] p-6 shadow-sm">
        <div className="flex flex-wrap items-end justify-between gap-5">
          <div><div className="mb-3 inline-flex items-center gap-2 rounded-full border border-violet-400/20 bg-violet-500/10 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.2em] text-violet-300"><MemoryStick size={14} /> Centro de memória</div><h1 className="text-3xl font-bold text-white md:text-4xl">Memória RAM</h1><p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-300">Leitura do estado real de memória do Windows, gerenciamento opcional da Standby List e controle reversível da compactação.</p></div>
          <button className="btn-ghost inline-flex items-center gap-2" onClick={() => scan(true)} disabled={scanning || Boolean(busy)}><RefreshCw size={14} className={scanning ? "animate-spin" : ""} />{scanning ? "Analisando…" : "Analisar novamente"}</button>
        </div>
      </header>

      {message && <div role="status" className={`rounded-xl border px-4 py-3 text-sm ${message.type === "success" ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200" : "border-rose-500/30 bg-rose-500/10 text-rose-200"}`}>{message.text}</div>}
      {isAdmin === false && <div className="flex gap-3 rounded-2xl border border-amber-400/25 bg-amber-400/[0.07] p-4 text-sm text-amber-100"><ShieldCheck className="mt-0.5 shrink-0 text-amber-300" size={17} /><p>O painel está sem privilégios de Administrador. A leitura continua disponível. Para limpar a memória em espera, reabra o painel com essa permissão.</p><RestartAsAdmin className="ml-auto shrink-0" /></div>}

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric icon={MemoryStick} label="RAM instalada" value={ramGB ? `${ramGB.toLocaleString("pt-BR")} GB` : scanning ? "Lendo…" : "Indisponível"} detail="Leitura do hardware" />
        <Metric icon={Activity} label="Uso de RAM" value={Number.isFinite(usagePercent) ? `${usagePercent}%` : "—"} detail="Estado atual do Windows" percent={usagePercent} />
        <Metric icon={Layers3} label="MemoryCompression" value={compression?.memoryCompression === true ? "Ativada" : compression?.memoryCompression === false ? "Desativada" : "Sem leitura"} detail="Get-MMAgent" tone={compression?.memoryCompression === true ? "good" : "neutral"} />
        <Metric icon={Cpu} label="XMP / EXPO / DOCP" value={xmpLabel} detail={`Windows: ${xmpStatus}`} tone={isXmpActive ? "good" : "neutral"} />
      </section>

      <Diagnostics memoryOnly />
      <MemoryAnalysis usage={usage} samples={samples} refreshId={refreshId} recommendation={recommendationText}
        saver={{compression:compression?.memoryCompression,enable:()=>runCompression("enable"),blocked:Boolean(busy)||scanning}}
        onStartup={() => window.api.invoke("memory:open-startup").catch(() => setMessage({ type: "error", text: "Abra Configurações → Aplicativos → Inicialização." }))} />

      {compression?.error && <p className="rounded-xl border border-rose-500/25 bg-rose-500/[0.06] p-3 text-xs text-rose-200">Leitura da compactação indisponível: {compression.error}</p>}

      <section className="grid gap-5 xl:grid-cols-2">
        <article className="rounded-3xl border border-violet-300/15 bg-[#100d1d] p-5 md:p-6">
          <div className="flex items-start justify-between gap-4"><div><p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-violet-300">Get-MMAgent</p><h2 className="mt-2 text-xl font-bold text-white">Compactação de memória</h2></div><Sparkles className="text-violet-300" size={20} /></div>
          <p className="mt-3 text-sm leading-relaxed text-slate-300">A compactação reduz o espaço ocupado por dados pouco usados e consome processamento. Altere uma opção por vez e acompanhe o uso de RAM.</p>
          <div className="mt-4 rounded-xl border border-white/5 bg-black/20 p-3 text-xs text-slate-400">Estado atual: <strong className="text-slate-200">{compression?.memoryCompression === true ? "MemoryCompression = True" : compression?.memoryCompression === false ? "MemoryCompression = False" : "não lido"}</strong>. O scan nunca muda esta opção automaticamente.</div>
          <div className="mt-5 flex flex-wrap gap-2">
            <button className="btn-primary" disabled={Boolean(busy) || scanning || compression?.memoryCompression === true} onClick={() => runCompression("enable")}>{busy === "compression-enable" ? "Ativando…" : "Habilitar compactação"}</button>
            <button className="btn-ghost" disabled={Boolean(busy) || scanning || compression?.memoryCompression === false} onClick={() => runCompression("disable")}>{busy === "compression-disable" ? "Desativando…" : "Desabilitar / reverter"}</button>
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-slate-500">O Windows pode precisar de reinicialização para refletir a alteração em alguns sistemas. O painel consulta novamente o Get-MMAgent após cada ação.</p>
        </article>

        <article className="rounded-2xl border border-white/10 bg-[#0f0e17] p-5 md:p-6 shadow-sm">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-violet-300">Standby List</p>
              <h2 className="mt-2 text-xl font-bold text-white">Memória em espera</h2>
            </div>
            <HardDrive className="text-violet-300" size={20} />
          </div>
          <p className="mt-3 text-sm leading-relaxed text-slate-300">
            Libera memória em espera acumulada pelo Windows sem fechar nenhum programa ou jogo. Você pode deixar a limpeza automática ativa a cada 5 minutos enquanto o painel estiver aberto.
          </p>

          <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-[var(--border-color)] bg-[var(--surface-secondary)] p-3.5">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[var(--text-primary)]">Limpeza automática a cada 5 minutos</div>
              <div className="mt-0.5 text-[11px] text-[var(--text-secondary)] flex items-center gap-1.5 flex-wrap">
                {autoStandby.enabled ? (
                  <>
                    <span className="sem-dot-ok inline-block h-1.5 w-1.5 rounded-full" />
                    <span className="sem-ok-text font-semibold">Ativa</span>
                    <span>· próxima em {countdownText}</span>
                  </>
                ) : (
                  <span>Desativada (modo manual)</span>
                )}
              </div>
              {autoStandby.lastRunAt && (
                <div className="mt-1 text-[10.5px] text-[var(--text-muted)]">
                  Última limpeza: {new Date(autoStandby.lastRunAt).toLocaleTimeString("pt-BR")}
                  {autoStandby.lastFreedMb > 0 ? ` · ${autoStandby.lastFreedMb.toLocaleString("pt-BR")} MB liberados` : ""}
                </div>
              )}
              {autoStandby.lastSkippedAt && autoStandby.lastSkippedAt > (autoStandby.lastRunAt || 0) && (
                <div className="mt-1 text-[10.5px] text-[var(--text-muted)]">
                  {new Date(autoStandby.lastSkippedAt).toLocaleTimeString("pt-BR")} · Não precisou limpar. Há memória livre e o cache ajuda o PC.
                </div>
              )}
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={autoStandby.enabled}
              aria-label="Ativar limpeza automática da memória em espera a cada 5 minutos"
              onClick={() => autoStandby.setEnabled(!autoStandby.enabled)}
              className={`mono-switch relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                autoStandby.enabled ? "bg-[var(--solid)]" : "bg-[var(--border-color)]"
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
                  autoStandby.enabled
                    ? "translate-x-6 bg-[var(--on-solid)]"
                    : "translate-x-1 bg-[var(--card-background)] border border-[var(--border-color)]"
                }`}
              />
            </button>
          </div>

          {autoStandby.lastError && <p className="mt-2 text-[11px] sem-warn-text">{autoStandby.lastError}</p>}
          {standby?.error && <p className="mt-2 text-[11px] text-rose-300">{standby.error}</p>}
          {isAdmin === false && (
            <p className="mt-2 text-[11px] text-[var(--text-muted)]">
              Dica: execute o painel como Administrador para que o Windows permita purgar a Standby List.
            </p>
          )}
          <div className="mt-5 flex flex-wrap gap-2">
            <button className="btn-primary inline-flex items-center gap-2" disabled={Boolean(busy) || scanning || isAdmin !== true} onClick={() => runStandby("run")}>
              <RotateCcw size={13} />
              {busy === "standby-run" ? "Limpando…" : "Limpar agora"}
            </button>
            {(standby?.legacyTaskPresent || standby?.enabled) && (
              <button className="btn-ghost" disabled={Boolean(busy) || scanning || isAdmin !== true} onClick={() => runStandby("disable")}>
                {busy === "standby-disable" ? "Removendo…" : "Remover tarefa legada"}
              </button>
            )}
          </div>
        </article>
      </section>

      <section className="rounded-2xl border border-amber-500/20 bg-amber-500/[0.05] p-5 md:p-6 shadow-sm">
        <div className="flex gap-3"><AlertTriangle size={18} className="mt-0.5 shrink-0 text-amber-300" /><div className="min-w-0 flex-1"><h2 className="font-semibold text-white">XMP, EXPO e DOCP</h2><p className="mt-2 text-sm leading-relaxed text-slate-300">Não existe um controle seguro e universal para ativar esses perfis pelo Windows: a configuração é feita na BIOS/UEFI. O diagnóstico acima compara dados SMBIOS e mostra apenas uma indicação, não uma confirmação. Para verificar manualmente, use a aba <strong>Memory</strong> do CPU-Z para a frequência em uso e <strong>SPD</strong> para os perfis disponíveis; o CPU-Z informa tipo, tamanho, timings, frequência e especificações SPD.</p><p className="mt-2 text-xs leading-relaxed text-slate-400">Em DDR, a frequência exibida em “DRAM Frequency” é aproximadamente metade da taxa efetiva anunciada (por exemplo, cerca de 1600 MHz corresponde a DDR4-3200). Compare com a frequência de perfil da memória e confirme o nome do perfil (XMP/EXPO/DOCP) na BIOS. Não altere a BIOS sem conferir compatibilidade e estabilidade.</p><button className="mt-4 inline-flex items-center gap-2 rounded-xl border border-amber-300/20 bg-amber-300/10 px-3 py-2 text-xs font-semibold text-amber-100 transition hover:bg-amber-300/15" onClick={() => openExternalUrl(CPU_Z_URL)}><ExternalLink size={13} />Abrir site oficial do CPU-Z</button></div></div>
      </section>
    </div>
  );
}

function Metric({ icon: Icon, label, value, detail, tone = "neutral", percent }) {
  const color = tone === "good" ? "text-emerald-300" : "text-white";
  return <article className="rounded-2xl border border-white/10 bg-[#0c0b14] p-4 shadow-sm"><div className="flex items-center justify-between"><span className="text-xs text-slate-400">{label}</span><Icon size={16} className="text-slate-500" /></div><p className={`mt-4 text-xl font-bold ${color}`}>{value}</p>{Number.isFinite(percent) && <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-ink-800"><div className="usage-bar h-full rounded-full transition-all duration-500" data-level={usageLevel(percent)} style={{ width: `${percent}%` }} /></div>}<p className="mt-1 text-[11px] text-slate-500">{detail}</p></article>;
}
