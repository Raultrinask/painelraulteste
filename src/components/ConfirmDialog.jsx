import React from "react";
import { AlertTriangle, X } from "lucide-react";
import ModalPortal from "./ModalPortal.jsx";

export default function ConfirmDialog({
  open,
  title = "Confirmar ação",
  message = "",
  confirmLabel = "Confirmar",
  cancelLabel = "Cancelar",
  variant = "warning", // 'warning' | 'danger' | 'info'
  onConfirm,
  onCancel,
}) {
  if (!open) return null;

  const confirmColors =
    variant === "danger"
      ? "bg-red-600 hover:bg-red-500 text-white"
      : variant === "info"
        ? "bg-[var(--accent-primary)] hover:opacity-90 text-white"
        : "bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold";

  return (
    <ModalPortal>
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-[var(--border-color)] bg-[var(--card-background)] p-5 text-[var(--text-primary)] shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <h3 id="confirm-dialog-title" className="text-sm font-semibold text-[var(--text-primary)]">
              {title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Fechar"
            className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-white/5 hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-3 max-h-[50vh] overflow-y-auto whitespace-pre-line text-xs leading-relaxed text-[var(--text-secondary)]">
          {message}
        </p>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl border border-[var(--border-color)] bg-transparent px-4 py-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-white/5 hover:text-[var(--text-primary)]"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`rounded-xl px-4 py-2 text-xs transition ${confirmColors}`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
    </ModalPortal>
  );
}
