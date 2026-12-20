import { useEffect, useState } from "react";

export default function RenderingSettings() {
  const [mode, setMode] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    window.api?.invoke("panel:render-mode").then(r => r?.ok && setMode(r)).catch(() => setError(true));
  }, []);

  async function toggle() {
    setSaving(true);
    setError(false);
    try {
      const result = await window.api.invoke("panel:set-render-mode", !mode.lightweight);
      if (!result?.ok) throw new Error();
      setMode(result);
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  }

  if (!mode && !error) return null;
  return <section className="rounded-2xl border border-[var(--border-color)] bg-[var(--surface-secondary)] p-5 text-sm">
    <label className="flex cursor-pointer items-center justify-between gap-4 font-semibold text-[var(--text-primary)]">
      Renderização leve do painel
      <input type="checkbox" className="h-4 w-4 accent-[var(--text-primary)]" checked={!!mode?.lightweight}
        disabled={!mode || saving} onChange={toggle}/>
    </label>
    <p className="mt-2 text-xs leading-5 text-[var(--text-secondary)]">Usa a CPU para desenhar o painel e pode economizar RAM. Se a interface ficar lenta, desative esta opção. Os jogos mantêm a aceleração gráfica.</p>
    {mode && mode.active !== mode.lightweight && <p className="mt-2 text-xs text-amber-300">Feche o painel completamente e abra novamente para aplicar.</p>}
    {error && <p role="alert">Não foi possível acessar a preferência de renderização.</p>}
  </section>;
}
