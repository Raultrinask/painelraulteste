import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, FolderOpen, Loader2, X } from "lucide-react";
import ModalPortal from "../../components/ModalPortal.jsx";
import { VipFeatureLock } from "../../components/VipFeatureLock.jsx";
import { formatBytes, formatKb } from "../../lib/uninstallerView.mjs";

const GROUPS = [
  { id: "files", title: "Pastas e atalhos", match: (item) => item.kind === "folder" || item.kind === "file" },
  { id: "registry", title: "Registro do Windows", match: (item) => item.kind === "key" || item.kind === "value" },
];

const itemLabel = (item) => (item.kind === "value" ? `${item.path} → ${item.name}` : item.path);
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

// Etapas: confirmar → desinstalar → procurar → escolher → confirmar de novo → resultado.
export default function UninstallFlow({ program, onClose, onChanged }) {
  const [step, setStep] = useState("confirm");
  const [restorePoint, setRestorePoint] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [canScan, setCanScan] = useState(false);
  const [scan, setScan] = useState(null);
  const [selected, setSelected] = useState(() => new Set());
  const [result, setResult] = useState(null);
  const alive = useRef(true);
  const dialog = useRef(null);
  const working = step === "uninstalling" || step === "scanning" || step === "removing";

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  useEffect(() => { dialog.current?.focus(); }, [step]);

  useEffect(() => {
    const onKey = (event) => { if (event.key === "Escape" && !working) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [working, onClose]);

  const findLeftovers = useCallback(async () => {
    setStep("scanning");
    setError("");
    try {
      const res = await window.api.invoke("uninstaller:leftovers", { key: program.key });
      if (!alive.current) return;
      if (!res?.ok) throw new Error(res?.error || "Não foi possível procurar as sobras.");
      setScan(res);
      setSelected(new Set());
      setStep("choose");
    } catch (e) {
      if (!alive.current) return;
      setError(e?.message || "Não foi possível procurar as sobras.");
      setStep("stopped");
    }
  }, [program.key]);

  const uninstall = async () => {
    setStep("uninstalling");
    setError("");
    try {
      const res = await window.api.invoke("uninstaller:uninstall", { key: program.key, confirmed: true, restorePoint });
      onChanged();
      if (!alive.current) return;
      if (res?.success) {
        setNotice(res.needsRestart ? "Programa desinstalado. O Windows pediu para reiniciar o PC." : "Programa desinstalado.");
        await findLeftovers();
        return;
      }
      setCanScan(res?.status === "broken");
      setError(res?.error || "A desinstalação não terminou.");
      setStep(res?.restorePointFailed ? "confirm" : "stopped");
    } catch (e) {
      if (!alive.current) return;
      setError(e?.message || "A desinstalação não terminou.");
      setStep("stopped");
    }
  };

  const chosen = useMemo(() => (scan?.items || []).filter((item) => selected.has(item.id)), [scan, selected]);

  const remove = async () => {
    setStep("removing");
    try {
      const res = await window.api.invoke("uninstaller:remove-leftovers", { scanId: scan.scanId, ids: chosen.map((item) => item.id), confirmed: true });
      onChanged();
      if (!alive.current) return;
      if (!Array.isArray(res?.results)) throw new Error(res?.error || "Não foi possível remover as sobras.");
      setResult(res);
      setStep("done");
    } catch (e) {
      if (!alive.current) return;
      setError(e?.message || "Não foi possível remover as sobras.");
      setStep("stopped");
    }
  };

  const available = (item) => scan?.isAdmin || !item.needsAdmin;
  const toggle = (id) => setSelected((previous) => {
    const next = new Set(previous);
    if (!next.delete(id)) next.add(id);
    return next;
  });

  const files = chosen.filter(GROUPS[0].match);
  const registry = chosen.filter(GROUPS[1].match);
  const bytes = files.reduce((sum, item) => sum + (item.bytes || 0), 0);
  const blocked = (scan?.items || []).filter((item) => !available(item)).length;

  const titles = {
    confirm: `Desinstalar ${program.name}?`, uninstalling: `Desinstalando ${program.name}`, scanning: "Procurando sobras",
    choose: scan?.items?.length ? "O que ficou para trás" : "Nenhuma sobra encontrada", review: "Remover estes itens?",
    removing: "Removendo as sobras", done: "Limpeza concluída", stopped: canScan ? "Desinstalador não encontrado" : "Não terminou",
  };
  const wide = step === "choose" || step === "review" || step === "done";
  const button = "rounded-xl px-4 py-2 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-40";
  const secondary = `${button} border border-[var(--border-color)] text-[var(--text-secondary)] hover:bg-white/5`;
  const danger = `${button} bg-red-600 text-white hover:bg-red-500`;

  return (
    <ModalPortal>
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/70 p-4">
      <div
        ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="uninstall-flow-title"
        className={`flex max-h-[86vh] w-full flex-col rounded-2xl border border-[var(--border-color)] bg-[var(--card-background)] p-5 text-[var(--text-primary)] shadow-2xl outline-none ${wide ? "max-w-3xl" : "max-w-lg"}`}
      >
        <div className="flex items-start justify-between gap-3">
          <h3 id="uninstall-flow-title" className="min-w-0 break-words text-base font-semibold">{titles[step]}</h3>
          {!working && (
            <button type="button" onClick={onClose} aria-label="Fechar" className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-white/5"><X size={16} /></button>
          )}
        </div>

        <div className="mt-4 min-h-0 flex-1 space-y-4 overflow-y-auto pr-1 text-sm text-[var(--text-secondary)]">
          {step === "confirm" && (
            <>
              {error && <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-rose-300">{error}</p>}
              <dl className="grid grid-cols-[90px_1fr] gap-x-3 gap-y-1.5 text-xs">
                <dt>Fabricante</dt><dd className="text-[var(--text-primary)]">{program.publisher || "Não informado"}</dd>
                <dt>Versão</dt><dd className="text-[var(--text-primary)]">{program.version || "Não informada"}</dd>
                <dt>Tamanho</dt><dd className="text-[var(--text-primary)]">{formatKb(program.size)}</dd>
                <dt>Pasta</dt><dd className="break-all text-[var(--text-primary)]">{program.folder || "Não informada pelo programa"}</dd>
              </dl>
              {program.warning && (
                <p className="flex gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-amber-300"><AlertTriangle size={16} className="mt-0.5 shrink-0" />{program.warning}</p>
              )}
              <p>O painel abre o desinstalador do programa. Depois procura o que sobrou e mostra a lista para você decidir.</p>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-primary)]">
                <input type="checkbox" checked={restorePoint} onChange={(event) => setRestorePoint(event.target.checked)} />
                Criar um ponto de restauração do Windows antes
              </label>
            </>
          )}

          {working && (
            <p className="flex items-center gap-3 py-6">
              <Loader2 size={18} className="shrink-0 animate-spin" />
              {step === "uninstalling" ? "Se o desinstalador abrir uma janela, responda nela para continuar."
                : step === "scanning" ? "Conferindo pastas, atalhos e registro. Nada é apagado nesta etapa."
                  : "Copiando o registro e enviando as pastas para a Lixeira."}
            </p>
          )}

          {step === "choose" && (
            <>
              {notice && <p className="flex items-center gap-2"><CheckCircle2 size={16} className="shrink-0 text-emerald-400" />{notice}</p>}
              {scan.items.length === 0 && <p>O painel não achou pastas, atalhos nem registros ligados a este programa.</p>}
              {blocked > 0 && (
                <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-300">
                  {plural(blocked, "item precisa", "itens precisam")} de permissão. Para remover, abra o painel com “Executar como administrador”.
                </p>
              )}
              {scan.items.length > 0 && <p>Nada vem marcado. Marque o que você quer remover.</p>}
              {GROUPS.map((group) => {
                const items = scan.items.filter(group.match);
                if (!items.length) return null;
                return (
                  <section key={group.id}>
                    <h4 className="mb-2 text-xs font-semibold text-[var(--text-primary)]">{group.title} ({items.length})</h4>
                    <ul className="divide-y divide-[var(--border-color)] rounded-xl border border-[var(--border-color)]">
                      {items.map((item) => (
                        <li key={item.id} className="flex items-start gap-3 p-3">
                          <input
                            id={`leftover-${item.id}`} type="checkbox" className="mt-1 shrink-0"
                            checked={selected.has(item.id)} disabled={!available(item)} onChange={() => toggle(item.id)}
                          />
                          <label htmlFor={`leftover-${item.id}`} className="min-w-0 flex-1 cursor-pointer">
                            <span className="block break-all font-mono text-xs text-[var(--text-primary)]">{itemLabel(item)}</span>
                            <span className={`mt-1 block text-xs ${item.safe ? "" : "text-amber-300"}`}>{item.reason}</span>
                          </label>
                          {item.kind === "folder" && <span className="shrink-0 text-xs">{formatBytes(item.bytes)}{item.partial ? "+" : ""}</span>}
                          {group.id === "files" && (
                            <button type="button" className="shrink-0 rounded-lg p-1 hover:bg-white/5" title="Mostrar no Explorador" aria-label="Mostrar no Explorador" onClick={() => window.api.invoke("uninstaller:show-in-folder", { path: item.path })}>
                              <FolderOpen size={14} />
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  </section>
                );
              })}
              {scan.items.length > 0 && !scan.canRemove && (
                <VipFeatureLock compact title="Remover sobras" benefit="Limpa as pastas e os registros que você marcar." />
              )}
            </>
          )}

          {step === "review" && (
            <>
              {files.length > 0 && <p>{plural(files.length, "pasta ou atalho vai", "pastas e atalhos vão")} para a Lixeira ({formatBytes(bytes)}). Pastas grandes podem não caber nela e sair de vez.</p>}
              {registry.length > 0 && <p>{plural(registry.length, "registro será copiado e removido", "registros serão copiados e removidos")}. Dá para restaurar em “Remoções recentes”.</p>}
              {files.some((item) => item.userData) && (
                <p className="flex gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-amber-300"><AlertTriangle size={16} className="mt-0.5 shrink-0" />A lista inclui dados do programa, como configurações, contas ou saves.</p>
              )}
              <ul className="space-y-1.5 rounded-xl border border-[var(--border-color)] p-3">
                {chosen.map((item) => <li key={item.id} className="break-all font-mono text-xs text-[var(--text-primary)]">{itemLabel(item)}</li>)}
              </ul>
            </>
          )}

          {step === "done" && (
            <>
              <p>{plural(result.removed, "item removido", "itens removidos")}{result.failed.length ? ` e ${plural(result.failed.length, "não saiu", "não saíram")}` : ""}.</p>
              {result.trashed > 0 && <p>As pastas e os atalhos estão na Lixeira do Windows.</p>}
              {result.failed.length > 0 && (
                <ul className="space-y-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3">
                  {result.failed.map((item) => <li key={item.id} className="text-xs"><span className="break-all font-mono text-[var(--text-primary)]">{itemLabel({ kind: item.name ? "value" : "", ...item })}</span><br />{item.error}</li>)}
                </ul>
              )}
            </>
          )}

          {step === "stopped" && <p className="text-rose-300">{error}</p>}
        </div>

        {!working && (
          <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
            {step === "confirm" && (<><button type="button" className={secondary} onClick={onClose}>Cancelar</button><button type="button" className={danger} onClick={uninstall}>Desinstalar</button></>)}
            {step === "choose" && scan.items.length > 0 && (
              <>
                <button type="button" className={`${secondary} mr-auto`} onClick={() => setSelected(selected.size ? new Set() : new Set(scan.items.filter((item) => item.safe && available(item)).map((item) => item.id)))}>
                  {selected.size ? "Desmarcar tudo" : "Marcar só os seguros"}
                </button>
                <button type="button" className={secondary} onClick={onClose}>Manter tudo</button>
                <button type="button" className={danger} disabled={!chosen.length || !scan.canRemove} onClick={() => setStep("review")}>Remover marcados ({chosen.length})</button>
              </>
            )}
            {step === "review" && (<><button type="button" className={secondary} onClick={() => setStep("choose")}>Voltar</button><button type="button" className={danger} onClick={remove}>Remover {plural(chosen.length, "item", "itens")}</button></>)}
            {step === "stopped" && canScan && <button type="button" className={danger} onClick={() => { setCanScan(false); findLeftovers(); }}>Procurar sobras</button>}
            {(step === "done" || step === "stopped" || (step === "choose" && !scan.items.length)) && <button type="button" className={secondary} onClick={onClose}>Fechar</button>}
          </div>
        )}
      </div>
    </div>
    </ModalPortal>
  );
}
