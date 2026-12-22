import React, { useState, useRef, useEffect } from "react";
import { Save, RefreshCw, Eye, RotateCcw, Trash2, X } from "lucide-react";
import ConfirmDialog from "../../components/ConfirmDialog.jsx";

export default function BackupTab({ backups, isLoadingBackups, onRefresh, onCreateBackup }) {
  const [selectedBackupManifest, setSelectedBackupManifest] = useState(null);
  const [confirmRestoreBackup, setConfirmRestoreBackup] = useState(null);
  const [confirmDeleteFolder, setConfirmDeleteFolder] = useState(null);
  const [isRestoring, setIsRestoring] = useState(false);
  const [restoreFeedback, setRestoreFeedback] = useState(null);
  const restoreTimerRef = useRef(null);

  useEffect(() => () => {
    if (restoreTimerRef.current) clearTimeout(restoreTimerRef.current);
  }, []);

  const handleExecuteRestore = async (backupFolder) => {
    if (!window.api?.invoke) return;
    setIsRestoring(true);
    setRestoreFeedback(null);
    try {
      const res = await window.api.invoke("backup:restore-full", { folder: backupFolder });
      setRestoreFeedback({
        type: res?.ok ? "success" : "error",
        message: res?.error || res?.message || (res?.ok ? "Restauração concluída com sucesso." : "Falha na restauração."),
      });
      if (restoreTimerRef.current) clearTimeout(restoreTimerRef.current);
      if (res?.ok) {
        restoreTimerRef.current = setTimeout(() => setConfirmRestoreBackup(null), 1400);
      }
    } catch (e) {
      setRestoreFeedback({ type: "error", message: String(e?.message || e) });
    } finally {
      setIsRestoring(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteFolder || !window.api?.invoke) return;
    const folder = confirmDeleteFolder;
    setConfirmDeleteFolder(null);
    try {
      await window.api.invoke("backup:delete", { folder });
      await onRefresh();
    } catch (_) {}
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
            <Save size={16} className="text-[var(--accent-primary)]" />
            <span>Backups do Sistema & Snapshots</span>
          </h3>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Backups integrais com manifesto assinado e validação SHA-256 antes da restauração.
          </p>
        </div>

        <button
          type="button"
          onClick={onCreateBackup}
          disabled={isLoadingBackups}
          className="px-3 py-1.5 rounded-xl bg-[var(--accent-primary)] hover:opacity-90 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <Save size={13} />
          <span>Criar Novo Backup</span>
        </button>
      </div>

      {isLoadingBackups ? (
        <div className="p-8 text-center text-[var(--text-secondary)] space-y-2">
          <RefreshCw size={20} className="animate-spin text-[var(--accent-primary)] mx-auto" />
          <p>Lendo backups salvos no disco...</p>
        </div>
      ) : backups.length === 0 ? (
        <div className="p-8 rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border-color)] text-center text-[var(--text-secondary)]">
          Nenhum backup completo encontrado no disco.
        </div>
      ) : (
        <div className="space-y-3">
          {backups.map((bk) => (
            <div
              key={bk.id}
              className="p-4 rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border-color)] space-y-3"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-[var(--text-primary)] text-xs font-mono">{bk.id}</span>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded font-semibold ${
                        bk.integrity?.valid ? "bg-emerald-500/15 text-emerald-400" : "bg-rose-500/15 text-rose-400"
                      }`}
                    >
                      {bk.integrity?.valid ? "Assinatura e SHA-256 válidas" : "Backup não autenticado"}
                    </span>
                  </div>
                  <span className="text-[11px] text-[var(--text-secondary)] block mt-0.5">
                    Criado em: {new Date(bk.timestamp).toLocaleString("pt-BR")} · Versão v{bk.panelVersion}
                  </span>
                  {!bk.integrity?.valid && (
                    <span className="text-[11px] text-amber-300 block mt-1">
                      Mantido para consulta. Crie um novo backup autenticado antes de excluir esta cópia antiga.
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedBackupManifest(bk)}
                    className="px-2.5 py-1.5 rounded-lg bg-[var(--card-background)] border border-[var(--border-color)] text-[var(--text-primary)] text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Eye size={12} />
                    <span>Manifesto</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      clearTimeout(restoreTimerRef.current);
                      setRestoreFeedback(null);
                      setConfirmRestoreBackup(bk);
                    }}
                    disabled={!bk.integrity?.valid}
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-400 text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <RotateCcw size={12} />
                    <span>Restaurar</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setConfirmDeleteFolder(bk.folder)}
                    title="Excluir backup"
                    className="p-1.5 rounded-lg hover:bg-rose-500/15 text-[var(--text-muted)] hover:text-rose-400 transition-colors cursor-pointer"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {selectedBackupManifest && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/80 select-none">
          <div className="w-full max-w-lg rounded-3xl bg-[var(--card-background)] border border-[var(--border-color)] shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--border-color)] pb-3">
              <h4 className="text-sm font-bold text-[var(--text-primary)] font-mono">
                Manifesto: {selectedBackupManifest.id}
              </h4>
              <button
                type="button"
                onClick={() => setSelectedBackupManifest(null)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            <div className="space-y-2 max-h-64 overflow-y-auto text-[11px]">
              <span className="text-[var(--text-muted)] block text-[10px] font-bold uppercase">
                Arquivos Validados com Hash SHA-256:
              </span>
              {selectedBackupManifest.integrity?.verifiedFiles?.map((f, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between p-2 rounded-lg bg-[var(--surface-secondary)] border border-[var(--border-color)]"
                >
                  <span className="text-[var(--text-primary)] font-mono truncate">{f}</span>
                  <span className="text-emerald-400 font-bold text-[10px]">Validado</span>
                </div>
              ))}
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedBackupManifest(null)}
                className="px-4 py-2 rounded-xl bg-[var(--surface-secondary)] text-[var(--text-primary)] text-xs font-semibold cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmRestoreBackup && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/80 select-none">
          <div className="w-full max-w-md rounded-3xl bg-[var(--card-background)] border border-emerald-500/30 shadow-2xl p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 shrink-0">
                <RotateCcw size={20} />
              </div>
              <div>
                <h4 className="text-sm font-bold text-[var(--text-primary)]">Confirmar Restauração do Sistema</h4>
                <p className="text-[11px] text-[var(--text-secondary)]">Backup #{confirmRestoreBackup.id}</p>
              </div>
            </div>

            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              Esta ação importará o registro, restaurará plano de energia e configurações de DNS capturadas neste snapshot.
            </p>

            {restoreFeedback && (
              <div
                className={`p-3 rounded-xl border text-xs ${
                  restoreFeedback.type === "success"
                    ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-400"
                    : "bg-rose-500/15 border-rose-500/30 text-rose-400"
                }`}
              >
                {restoreFeedback.message}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmRestoreBackup(null)}
                disabled={isRestoring || restoreFeedback?.type === "success"}
                className="px-4 py-2 rounded-xl bg-[var(--surface-secondary)] text-[var(--text-primary)] text-xs font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => handleExecuteRestore(confirmRestoreBackup.folder)}
                disabled={isRestoring || restoreFeedback?.type === "success"}
                className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-black text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                {isRestoring ? <RefreshCw size={13} className="animate-spin" /> : <RotateCcw size={13} />}
                <span>{isRestoring ? "Restaurando..." : "Restaurar Agora"}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmDeleteFolder)}
        title="Excluir Backup"
        message="Deseja excluir permanentemente este backup e seus snapshots?"
        confirmLabel="Excluir"
        variant="danger"
        onConfirm={handleConfirmDelete}
        onCancel={() => setConfirmDeleteFolder(null)}
      />
    </div>
  );
}
