import React, { useState } from "react";
import TabLoading from "../components/TabLoading.jsx";
import { useTabReady } from "../hooks/useTabReady.js";

function Icon({ name, size = 18 }) {
  const common = { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true };
  if (name === "wrench") return <svg {...common}><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" /></svg>;
  if (name === "shield") return <svg {...common}><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3Z" /><path d="m9 12 2 2 4-4" /></svg>;
  if (name === "disk") return <svg {...common}><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="2.5" /><path d="M12 3a9 9 0 0 0 0 18" /></svg>;
  if (name === "check") return <svg {...common}><path d="m5 12 4 4L19 6" /></svg>;
  if (name === "x") return <svg {...common}><path d="M18 6 6 18" /><path d="m6 6 12 12" /></svg>;
  if (name === "zap") return <svg {...common}><path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z" /></svg>;
  return null;
}

const TOOLS = [
  {
    id: "dism",
    icon: "shield",
    title: "DISM — RestoreHealth",
    desc: "Restaura a imagem do Windows corrompida usando o Windows Update como fonte. Resolve problemas que impedem o SFC de funcionar.",
    btn: "Executar DISM",
    duration: "5–20 min",
    risk: "Seguro — não altera arquivos pessoais",
  },
  {
    id: "sfc",
    icon: "wrench",
    title: "SFC — Scannow",
    desc: "Verificador de arquivos do sistema. Escaneia todos os arquivos protegidos e substitui os corrompidos por versões em cache.",
    btn: "Executar SFC",
    duration: "5–15 min",
    risk: "Seguro — reparo oficial da Microsoft",
  },
  {
    id: "mrt",
    icon: "shield",
    title: "MRT — Malicious Software Removal",
    desc: "Ferramenta de remoção de software malintencionado da Microsoft. Escaneia o sistema em busca de vírus e malwares conhecidos.",
    btn: "Executar MRT",
    duration: "10–30 min",
    risk: "Seguro — scan oficial da Microsoft",
  },
];

export default function WindowsSystemRepair() {
  const { ready: tabReady } = useTabReady("repair");
  const [running, setRunning] = useState(null); // tool id
  const [results, setResults] = useState({}); // { toolId: { ok, output, error } }
  const [expanded, setExpanded] = useState(null);

  const runTool = async (tool) => {
    if (!window.api || running) {
      if (!window.api) {
        setResults((prev) => ({
          ...prev,
          [tool.id]: { ok: false, error: "A comunicação com o processo principal do painel não está disponível." },
        }));
      }
      return;
    }

    setRunning(tool.id);
    setResults((prev) => ({ ...prev, [tool.id]: undefined }));
    try {
      const resp = await window.api.invoke("system:repair", { tool: tool.id, drive: "C:" });
      setResults((prev) => ({ ...prev, [tool.id]: resp || { ok: false, error: "Sem resposta do sistema." } }));
    } catch (e) {
      setResults((prev) => ({ ...prev, [tool.id]: { ok: false, error: e?.message || "Falha ao executar" } }));
    } finally {
      setRunning(null);
    }
  };

  if (!tabReady) {
    return (
      <TabLoading
        fullHeight
        title="Preparando Reparo do Sistema"
        message="Verificando módulos SFC, DISM, CHKDSK e TRIM…"
      />
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Reparo do Sistema</h1>
        <p className="text-steel-400 text-sm">Ferramentas oficiais da Microsoft para reparar o Windows</p>
      </div>

      <div className="rounded-xl border border-blue-500/20 bg-blue-500/5 px-4 py-3 flex items-start gap-3">
        <Icon name="zap" size={16} className="text-blue-400 mt-0.5 shrink-0" />
        <p className="text-xs text-blue-300/90">
          Ordem recomendada: <strong>DISM</strong> primeiro (restaura a imagem), depois <strong>SFC</strong> (repara arquivos), por último <strong>CHKDSK</strong> (disco). O Windows vai pedir a permissão de administrador: clique em Sim.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {TOOLS.map((tool, idx) => {
          const result = results[tool.id];
          const isRunning = running === tool.id;
          const isExpanded = expanded === tool.id;

          return (
            <div
              key={tool.id}
              className={`card p-5 flex flex-col gap-4 transition-all duration-200 animate-fade-in ${
                result?.ok === true ? "border-emerald-500/40" : result?.ok === false ? "border-rose-500/40" : "border-ink-800"
              }`}
            >
              <div className="flex items-start justify-between">
                <div className={`p-3 rounded-xl ${result?.ok === true ? "bg-emerald-500/10 text-emerald-400" : result?.ok === false ? "bg-rose-500/10 text-rose-400" : "bg-blue-500/10 text-blue-400"}`}>
                  <Icon name={tool.icon} size={22} />
                </div>
                {result?.ok === true && (
                  <span className="text-[10px] px-2 py-1 rounded-full border border-emerald-500/40 text-emerald-400 bg-emerald-500/10">
                    Concluído
                  </span>
                )}
                {result?.ok === false && (
                  <span className="text-[10px] px-2 py-1 rounded-full border border-rose-500/40 text-rose-400 bg-rose-500/10">
                    Falhou
                  </span>
                )}
              </div>

              <div className="flex-1">
                <h3 className="text-sm font-bold text-white">{tool.title}</h3>
                <p className="text-xs text-steel-400 mt-1.5 leading-relaxed">{tool.desc}</p>
                <div className="flex items-center gap-3 mt-3 text-[10px] text-steel-500">
                  <span>⏱ {tool.duration}</span>
                  <span className="text-steel-600">•</span>
                  <span>{tool.risk}</span>
                </div>
              </div>

              <button
                className={`btn text-xs py-2.5 w-full flex items-center justify-center gap-2 ${
                  result?.ok === true ? "btn-ghost text-emerald-400 border-emerald-500/40" : "btn-primary"
                }`}
                onClick={() => runTool(tool)}
                disabled={Boolean(running)}
              >
                {isRunning ? (
                  <>
                    <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                    </svg>
                    Executando…
                  </>
                ) : result?.ok === true ? (
                  <>
                    <Icon name="check" size={14} />
                    Executar Novamente
                  </>
                ) : (
                  <>
                    <Icon name="zap" size={14} />
                    {tool.btn}
                  </>
                )}
              </button>

              {/* Status Panel: feedback visual imediato do estado da ferramenta */}
              <div className={`mt-4 rounded-lg p-3 text-[11px] border transition-colors duration-300 ${
                isRunning 
                  ? "bg-accent-500/10 border-accent-500/30 text-accent-300 animate-pulse" 
                  : result?.ok === true 
                    ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-400" 
                    : result?.ok === false 
                      ? "bg-rose-500/10 border-rose-500/20 text-rose-400" 
                      : "bg-ink-950/50 border-ink-800 text-steel-500"
              }`}>
                <div className="flex items-center justify-between mb-1">
                  <span className="font-bold uppercase tracking-wider text-[9px]">Status</span>
                  <span>{isRunning ? "Processando" : result?.ok === true ? "Saudável" : result?.ok === false ? "Erro" : "Aguardando"}</span>
                </div>
                <p className="leading-relaxed">
                  {isRunning 
                    ? "Analisando e reparando arquivos do sistema..." 
                    : result?.ok === true 
                      ? "Componente verificado e restaurado com sucesso." 
                      : result?.ok === false 
                        ? (() => {
                            const msg = String(result.error || "Falha na execução.");
                            return msg.slice(0, 180) + (msg.length > 180 ? "…" : "");
                          })()
                        : "Aguardando execução para validar integridade."}
                </p>
              </div>

              {/* Result output */}
              {result && (
                <div className="border-t border-ink-800 pt-3">
                  <button
                    className="text-[10px] text-steel-400 hover:text-white transition-colors flex items-center gap-1"
                    onClick={() => setExpanded(isExpanded ? null : tool.id)}
                  >
                    {isExpanded ? "Ocultar" : "Ver"} saída do comando
                    <svg className={`w-3 h-3 transition-transform ${isExpanded ? "rotate-180" : ""}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m6 9 6 6 6-6" /></svg>
                  </button>
                  {isExpanded && (
                    <pre className="mt-2 max-h-48 overflow-auto rounded-lg bg-ink-950/80 border border-ink-800 p-3 text-[10px] text-steel-300 whitespace-pre-wrap break-all">
                      {result.output || result.error || "Sem saída"}
                    </pre>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}