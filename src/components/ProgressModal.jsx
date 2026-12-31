import React from "react";
import { useEscapeKey } from "../hooks/useEscapeKey.js";
import ModalPortal from "./ModalPortal.jsx";
import RestartAsAdmin from "./RestartAsAdmin.jsx";

// ============================================================
// PROGRESS MODAL — com classificação real de resultados
// Diferencia: SUCCESS / FAILED / SKIPPED / PERMISSION_DENIED / TIMEOUT
// A contagem "X/Y concluído" reflete apenas tarefas REALMENTE terminadas.
// ============================================================

// Mapeia exit codes do PowerShell para status semântico
function classifyTask(item) {
  // Status explícito do backend tem prioridade
  if (item.status && item.status !== "running" && item.status !== "pending") {
    return item.status;
  }

  const code = Number(item.code);

  // Sem code definido e não running = ainda não terminou
  if (Number.isNaN(code)) return "pending";

  if (code === 0) return "ok";

  // exit 3 = "Tarefa desconhecida" do cleanup.ps1 (skipped)
  if (code === 3) return "skipped";

  // exit 2 = "Requer Administrador" do cleanup.ps1
  if (code === 2) return "permission";

  // exit 124 = timeout do runner
  if (code === 124) return "timeout";

  return "fail";
}

const STATUS_META = {
  ok: { icon: "✓", color: "text-emerald-400", label: "concluída" },
  fail: { icon: "✕", color: "text-rose-400", label: "falhou" },
  skipped: { icon: "○", color: "text-steel-500", label: "ignorada" },
  permission: { icon: "⚠", color: "text-amber-400", label: "sem permissão" },
  timeout: { icon: "⏱", color: "text-amber-400", label: "tempo excedido" },
  running: { icon: "●", color: "text-accent-300 animate-pulse-slow", label: "executando" },
  pending: { icon: "○", color: "text-steel-600", label: "aguardando" },
};

export default function ProgressModal({ open, title, items, log, onClose, onCancel, running }) {
  const safeItems = Array.isArray(items) ? items : [];
  const total = safeItems.length;
  const canClose = !running && total > 0;

  useEscapeKey(Boolean(open && canClose && onClose), onClose);

  if (!open) return null;

  const classified = safeItems.map((it) => ({ ...it, result: classifyTask(it) }));

  // Conta apenas tarefas REALMENTE terminadas (não running/pending)
  const finished = classified.filter(
    (it) => it.result !== "running" && it.result !== "pending"
  );
  const done = finished.length;
  const pct = total ? Math.round((done / total) * 100) : 0;

  // Resumo por categoria
  const counts = {
    ok: finished.filter((it) => it.result === "ok").length,
    fail: finished.filter((it) => it.result === "fail").length,
    skipped: finished.filter((it) => it.result === "skipped").length,
    permission: finished.filter((it) => it.result === "permission").length,
    timeout: finished.filter((it) => it.result === "timeout").length,
  };

  const hasIssues = counts.fail + counts.skipped + counts.permission + counts.timeout > 0;

  return (
    <ModalPortal within=".main-shell">
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/80 animate-fade-in"
      onClick={canClose && onClose ? onClose : undefined}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title || "Progresso da operação"}
        className="card w-[680px] max-w-[92vw] p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-white font-semibold">{title}</h3>
          <div className="flex items-center gap-3">
            <span className="text-xs text-steel-400">
              {done}/{total} concluído
            </span>
            {/* Botão fechar aparece apenas quando a execução terminou */}
            {canClose && onClose && (
              <button
                className="btn-ghost text-xs"
                onClick={onClose}
              >
                Fechar
              </button>
            )}
            {running && onCancel && (
              <button className="btn-ghost text-xs" onClick={onCancel}>
                Cancelar
              </button>
            )}
          </div>
        </div>

        <div className="mt-4 h-2 rounded-full bg-ink-800 overflow-hidden">
          <div
            className={`h-full transition-all duration-300 ${
              hasIssues && done === total
                ? "bg-gradient-to-r from-amber-500 to-amber-400"
                : "bg-gradient-to-r from-accent-500 to-accent-300"
            }`}
            style={{ width: pct + "%" }}
          />
        </div>

        {/* Resumo por categoria — só aparece quando há algo a reportar */}
        {done > 0 && (
          <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
            <span className="text-emerald-400">{counts.ok} concluídas</span>
            {counts.fail > 0 && <span className="text-rose-400">• {counts.fail} falhas</span>}
            {counts.permission > 0 && <span className="text-amber-400">• {counts.permission} sem permissão</span>}
            {counts.timeout > 0 && <span className="text-amber-400">• {counts.timeout} timeout</span>}
            {counts.skipped > 0 && <span className="text-steel-500">• {counts.skipped} ignoradas</span>}
          </div>
        )}

        <ul className="mt-5 space-y-1.5 max-h-[260px] overflow-auto pr-1">
          {classified.map((it, i) => {
            const meta = STATUS_META[it.result] || STATUS_META.pending;
            return (
              <li key={it.id || i} className="flex items-start gap-3 text-sm">
                <span className={`${meta.color} shrink-0 mt-0.5`}>{meta.icon}</span>
                <div className="min-w-0 flex-1">
                  <span className="text-steel-200 truncate block">{it.label}</span>
                  {/* Detalhe útil por item — apenas dados reais do backend */}
                  {it.detail && (
                    <span className="text-[11px] text-steel-500 block mt-0.5 break-words">
                      {it.detail}
                    </span>
                  )}
                </div>
                <span className={`text-[10px] shrink-0 mt-1 ${meta.color}`}>
                  {meta.label}
                </span>
              </li>
            );
          })}
        </ul>

        {!running && counts.permission > 0 && (
          <div className="mt-4 text-xs text-steel-300">
            <p>Os itens sem permissão só funcionam com o painel aberto como administrador.</p>
            <RestartAsAdmin className="mt-2" />
          </div>
        )}

        {log && (
          <pre className="mt-4 max-h-[140px] overflow-auto bg-ink-950 border border-ink-800 rounded-lg p-3 text-[11px] text-steel-400 font-mono whitespace-pre-wrap">
            {log}
          </pre>
        )}
      </div>
    </div>
    </ModalPortal>
  );
}
