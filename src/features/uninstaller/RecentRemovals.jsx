import React, { useCallback, useEffect, useState } from "react";
import ConfirmDialog from "../../components/ConfirmDialog.jsx";

export default function RecentRemovals({ version, onMessage }) {
  const [items, setItems] = useState([]);
  const [asking, setAsking] = useState(null);
  const [running, setRunning] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await window.api.invoke("uninstaller:backups");
      setItems(res?.items || []);
    } catch (_) { setItems([]); }
  }, []);

  useEffect(() => { load(); }, [load, version]);

  const restore = async () => {
    const item = asking;
    setAsking(null);
    setRunning(true);
    try {
      const res = await window.api.invoke("uninstaller:restore-registry", { id: item.id, confirmed: true });
      if (!res?.ok) throw new Error(res?.error || "Não foi possível restaurar.");
      onMessage({ type: "success", text: `Registro de ${item.program} restaurado.` });
    } catch (e) {
      onMessage({ type: "error", text: e?.message || "Não foi possível restaurar." });
    } finally {
      setRunning(false);
      load();
    }
  };

  if (!items.length) return null;
  return (
    <section className="card border-ink-800 p-4">
      <h2 className="text-sm font-semibold text-white">Remoções recentes</h2>
      <p className="mt-1 text-xs text-steel-400">O registro volta por aqui. Pastas e atalhos voltam pela Lixeira do Windows.</p>
      <ul className="mt-3 divide-y divide-white/5">
        {items.map((item) => (
          <li key={item.id} className="flex flex-wrap items-center gap-3 py-2.5 text-xs text-steel-400">
            <span className="min-w-0 flex-1 truncate text-sm text-white">{item.program}</span>
            <span>{new Date(item.date).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</span>
            {item.restoredAt ? <span>Registro restaurado</span> : item.registry > 0 ? (
              <button type="button" className="btn btn-ghost px-3 py-1.5 text-xs" disabled={running} onClick={() => setAsking(item)}>Restaurar registro</button>
            ) : <span>Só pastas e atalhos</span>}
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={Boolean(asking)} title="Restaurar o registro?" variant="info" confirmLabel="Restaurar"
        message={`As chaves removidas de ${asking?.program || ""} voltam como estavam.`}
        onConfirm={restore} onCancel={() => setAsking(null)}
      />
    </section>
  );
}
