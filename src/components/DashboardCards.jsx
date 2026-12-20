import React from "react";
import { Activity, Cpu, HardDrive, Wifi } from "lucide-react";
import { usageLevel } from "../lib/usageLevel.mjs";

// ============================================================================
// CURVA SPARKLINE SUAVE COM INTERPOLAÇÃO CÚBICA BEZIER
// ============================================================================
const SparklineCurve = React.memo(function SparklineCurve({ data = [], strokeColor = "#38bdf8" }) {
  if (!data.length) return null;

  const width = 180;
  const height = 24;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;

  const points = data.map((val, idx) => {
    const x = data.length === 1 ? width / 2 : (idx / (data.length - 1)) * width;
    const y = height - ((val - min) / range) * (height - 6) - 3;
    return { x, y };
  });

  if (points.length === 1) {
    return (
      <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} className="overflow-visible">
        <line x1={0} y1={points[0].y} x2={width} y2={points[0].y} stroke={strokeColor} strokeWidth="2" strokeLinecap="round" opacity="0.45" />
        <circle cx={points[0].x} cy={points[0].y} r="3" className="sem-accent-fill" />
      </svg>
    );
  }

  // Gera o caminho cúbico suavizado (Spline Bezier)
  let pathD = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i++) {
    const curr = points[i];
    const next = points[i + 1];
    const cpX = (curr.x + next.x) / 2;
    pathD += ` C ${cpX} ${curr.y}, ${cpX} ${next.y}, ${next.x} ${next.y}`;
  }

  return (
    <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} className="overflow-visible">
      <path
        d={pathD}
        className="sem-accent-stroke"
        fill="none"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
});


export default function DashboardCards({
  cpuLoad, memoryLoad, totalMem, freeMem, ramGB, diskTotal, diskFree, diskUsedPercent,
  cpuHistory, pingHistory, pingMs, pingOffline, showDisk = true, diskUnavailable = false, compact = false, unit = "GB",
}) {
  return (
    <section className="space-y-2">
      <h2 className="text-[10px] font-bold uppercase tracking-wider text-[#696979]">
        AO VIVO
      </h2>

      <div className={compact ? "grid grid-cols-2 lg:grid-cols-4 gap-3.5" : showDisk ? "grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5" : "grid grid-cols-1 md:grid-cols-3 gap-3.5"}>
        {/* Card 1: CPU */}
        <div className="rounded-2xl bg-[#0e0f14] border border-[#1c1e26] p-3.5 flex flex-col justify-between h-[116px]">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded-lg bg-sky-500/10 border border-sky-500/25 flex items-center justify-center text-[#38bdf8]">
                <Cpu size={14} />
              </div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#A1A1B2]">CPU</span>
            </div>
            <span className="text-2xl font-black text-white font-mono">
              {cpuLoad == null ? "--" : Math.round(cpuLoad)}%
            </span>
          </div>

          {/* Sparkline Curva Suave da CPU */}
          <div className="space-y-0.5 mt-auto">
            <div className="h-6 w-full flex items-end">
              <SparklineCurve data={cpuHistory} strokeColor="#38bdf8" />
            </div>
            <div className="text-[9.5px] font-mono text-[#696979]">
              {cpuHistory.length > 0 ? `${Math.min(...cpuHistory)} - ${Math.max(...cpuHistory)}%` : "Monitorando..."}
            </div>
          </div>
        </div>

        {/* Card 2: MEMÓRIA */}
        <div className="rounded-2xl bg-[#0e0f14] border border-[#1c1e26] p-3.5 flex flex-col justify-between h-[116px]">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded-lg bg-[var(--surface-secondary)] border border-[var(--border-color)] flex items-center justify-center text-[var(--text-primary)]">
                <Activity size={14} />
              </div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#A1A1B2]">MEMÓRIA</span>
            </div>
            <span className="text-2xl font-black text-white font-mono">
              {memoryLoad == null ? "--" : Math.round(memoryLoad)}%
            </span>
          </div>

          {/* Barra de Progresso Gradiente */}
          <div className="space-y-0.5 mt-auto">
            <div className="h-1.5 w-full bg-[#1b1c24] rounded-full overflow-hidden">
              <div
                className="usage-bar h-full rounded-full transition-all duration-500"
                data-level={usageLevel(memoryLoad)}
                style={{ width: `${memoryLoad ?? 0}%` }}
              />
            </div>
            <div className="text-[9.5px] font-mono text-[#696979]">
              {totalMem
                ? `${((totalMem - (freeMem || 0)) / 1024 / 1024 / 1024).toFixed(1)} ${unit} / ${ramGB} ${unit}`
                : "Lendo..."}
            </div>
          </div>
        </div>

        {showDisk && (
        <div className="rounded-2xl bg-[#0e0f14] border border-[#1c1e26] p-3.5 flex flex-col justify-between h-[116px]">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded-lg bg-teal-500/10 border border-teal-500/25 flex items-center justify-center text-teal-400">
                <HardDrive size={14} />
              </div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#A1A1B2]">DISCO</span>
            </div>
            <span className="text-2xl font-black text-white font-mono">
              {diskTotal > 0 ? `${diskUsedPercent}%` : "--"}
            </span>
          </div>

          {/* Barra de Progresso do Disco */}
          <div className="space-y-0.5 mt-auto">
            <div className="h-1.5 w-full bg-[#1b1c24] rounded-full overflow-hidden">
              <div
                className="usage-bar h-full rounded-full transition-all duration-500"
                data-level={usageLevel(diskUsedPercent)}
                style={{ width: `${diskUsedPercent}%` }}
              />
            </div>
            <div className="text-[9.5px] font-mono text-[#696979]">
              {diskTotal > 0 ? `${diskFree.toFixed(1)} ${unit} livres de ${diskTotal.toFixed(1)} ${unit}` : diskUnavailable ? "Sem leitura" : "Lendo disco..."}
            </div>
          </div>
        </div>

        )}

        {/* Card 4: PING */}
        <div className="rounded-2xl bg-[#0e0f14] border border-[#1c1e26] p-3.5 flex flex-col justify-between h-[116px]">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded-lg bg-violet-500/10 border border-violet-500/25 flex items-center justify-center text-[#8B7CFF]">
                <Wifi size={14} />
              </div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#A1A1B2]">PING</span>
            </div>
            <span className="text-2xl font-black text-white font-mono">
              {pingOffline ? "Offline" : pingMs != null ? pingMs : "--"}{" "}
              {!pingOffline && <span className="text-sm text-[#696979] font-sans font-bold">ms</span>}
            </span>
          </div>

          {/* Sparkline Curva Suave de Latência */}
          <div className="space-y-0.5 mt-auto">
            <div className="h-6 w-full flex items-end">
              <SparklineCurve data={pingHistory} strokeColor="#8B7CFF" />
            </div>
            <div className="text-[9.5px] font-mono text-[#696979]">
              0 - {Math.max(...pingHistory, 10)} ms
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
