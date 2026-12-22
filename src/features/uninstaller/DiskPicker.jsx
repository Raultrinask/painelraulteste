import React from "react";
import { HardDrive, LayoutGrid, HelpCircle } from "lucide-react";
import { NO_DRIVE } from "../../lib/uninstallerView.mjs";

const count = (value) => `${value || 0} ${value === 1 ? "programa" : "programas"}`;

export default function DiskPicker({ disks, counts, total, value, onChange }) {
  const option = (id, content) => (
    <button
      key={id}
      type="button"
      aria-pressed={value === id}
      onClick={() => onChange(id)}
      className={`card min-w-[190px] flex-1 p-4 text-left transition-colors ${value === id ? "" : "border-ink-800 hover:border-ink-700"}`}
      style={value === id ? { borderColor: "var(--text-primary)", boxShadow: "inset 0 0 0 1px var(--text-primary)" } : undefined}
    >
      {content}
    </button>
  );

  return (
    <div className="flex flex-wrap gap-3" role="group" aria-label="Escolher disco">
      {option("all", (
        <>
          <span className="flex items-center gap-2 text-sm font-semibold text-white"><LayoutGrid size={16} /> Todos os discos</span>
          <span className="mt-2 block text-xs text-steel-400">{count(total)}</span>
        </>
      ))}
      {disks.map((disk) => {
        const id = String(disk.DeviceID || "").toUpperCase();
        const size = Number(disk.SizeGB) || 0;
        const used = Math.max(0, size - (Number(disk.FreeGB) || 0));
        const percent = size ? Math.min(100, Math.round((used / size) * 100)) : 0;
        return option(id, (
          <>
            <span className="flex items-center gap-2 text-sm font-semibold text-white">
              <HardDrive size={16} className="shrink-0" /> <span className="truncate">{disk.VolumeName || "Disco local"} ({id})</span>
            </span>
            <span className="mt-3 block h-1.5 overflow-hidden rounded-full bg-white/10">
              <span className="block h-full rounded-full" style={{ width: `${percent}%`, background: percent >= 90 ? "#ef4444" : "#e5e5e5" }} />
            </span>
            <span className="mt-2 block text-xs text-steel-400">
              {(Number(disk.FreeGB) || 0).toLocaleString("pt-BR")} GB livres de {size.toLocaleString("pt-BR")} GB
            </span>
            <span className="mt-1 block text-xs text-steel-400">{count(counts[id])}</span>
          </>
        ));
      })}
      {counts[NO_DRIVE] > 0 && option(NO_DRIVE, (
        <>
          <span className="flex items-center gap-2 text-sm font-semibold text-white"><HelpCircle size={16} /> Disco não informado</span>
          <span className="mt-2 block text-xs text-steel-400">{count(counts[NO_DRIVE])}</span>
        </>
      ))}
    </div>
  );
}
