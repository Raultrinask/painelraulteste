import React, { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronRight, File, Folder, FolderOpen, Loader2 } from "lucide-react";
import VirtualList from "../../components/VirtualList.jsx";
import { formatBytes } from "../../lib/uninstallerView.mjs";

// Consulta do que ocupa espaço. Esta tela não apaga nada.
export default function DiskUsage({ drive }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState("");
  const [error, setError] = useState("");
  const request = useRef(0);

  const open = useCallback(async (path) => {
    const id = ++request.current;
    setLoading(path);
    setError("");
    try {
      const res = await window.api.invoke("uninstaller:disk-usage", { path });
      if (id !== request.current) return;
      if (res?.ok) setData(res);
      else setError(res?.error || "Não foi possível ler esta pasta.");
    } catch (e) {
      if (id === request.current) setError(e?.message || "Não foi possível ler esta pasta.");
    } finally {
      if (id === request.current) setLoading("");
    }
  }, []);

  useEffect(() => {
    setData(null);
    open(drive);
    return () => {
      request.current += 1;
      window.api?.invoke("uninstaller:cancel-disk-usage").catch(() => {});
    };
  }, [drive, open]);

  const biggest = data?.items?.[0]?.bytes || 1;

  return (
    <div className="space-y-3">
      <div className="flex min-h-[34px] flex-wrap items-center gap-3">
        {data?.parent && (
          <button type="button" className="btn btn-ghost flex items-center gap-1.5 px-3 py-1.5 text-xs" onClick={() => open(data.parent)}>
            <ArrowLeft size={14} /> Voltar
          </button>
        )}
        <p className="min-w-0 truncate font-mono text-xs text-steel-300">{data?.path || `${drive}\\`}</p>
        {loading && <p className="flex items-center gap-2 text-xs text-steel-400"><Loader2 size={14} className="animate-spin" /> Medindo {loading}… pode levar até 45 segundos</p>}
      </div>
      {error && <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">{error}</p>}
      {data?.partial && !loading && <p className="text-xs text-steel-400">Os itens com “+” ocupam mais do que aparece: o tempo acabou ou o Windows bloqueou parte da leitura.</p>}
      {data && !data.items.length && <p className="card p-8 text-center text-sm text-steel-400">Esta pasta está vazia.</p>}
      {data && (
        <VirtualList
          items={data.items}
          estimateSize={54}
          itemGap={6}
          maxHeight="560px"
          getItemKey={(item) => item.path}
          renderItem={(item) => (
            <div className="card flex items-center gap-3 border-ink-800 px-4 py-3">
              {item.type === "folder" ? <Folder size={16} className="shrink-0 text-steel-400" /> : <File size={16} className="shrink-0 text-steel-400" />}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-white" title={item.path}>{item.name}</p>
                <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-white/5">
                  <span className="block h-full rounded-full bg-white/60" style={{ width: `${Math.max(1, (item.bytes / biggest) * 100)}%` }} />
                </span>
              </div>
              <span className="w-20 shrink-0 text-right text-xs text-steel-300">{formatBytes(item.bytes)}{item.partial ? "+" : ""}</span>
              <button type="button" className="btn btn-ghost p-2" title="Mostrar no Explorador" aria-label={`Mostrar ${item.name} no Explorador`} onClick={() => window.api.invoke("uninstaller:show-in-folder", { path: item.path })}>
                <FolderOpen size={14} />
              </button>
              {item.type === "folder" ? (
                <button type="button" className="btn btn-ghost p-2" title="Ver dentro" aria-label={`Ver o que tem em ${item.name}`} disabled={Boolean(loading)} onClick={() => open(item.path)}>
                  <ChevronRight size={14} />
                </button>
              ) : <span className="w-[32px]" />}
            </div>
          )}
        />
      )}
    </div>
  );
}
