import React, { useState, useMemo } from "react";
import { Cpu, ShieldCheck, RefreshCw, Search } from "lucide-react";

export function DiagnosticsTab({ diagnostic, isLoadingDiag, onRefresh }) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
            <Cpu size={16} className="text-[var(--accent-primary)]" />
            <span>Diagnóstico Completo de Hardware & Sistema</span>
          </h3>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Valores reais lidos via APIs nativas do Windows
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={isLoadingDiag}
          className="px-3 py-1.5 rounded-xl bg-[var(--surface-secondary)] hover:bg-[var(--surface-hover)] border border-[var(--border-color)] text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
        >
          <RefreshCw size={12} className={isLoadingDiag ? "animate-spin text-[var(--accent-primary)]" : "text-[var(--accent-primary)]"} />
          <span>Re-examinar</span>
        </button>
      </div>

      {isLoadingDiag ? (
        <div className="p-8 text-center text-[var(--text-secondary)] space-y-2">
          <RefreshCw size={20} className="animate-spin text-[var(--accent-primary)] mx-auto" />
          <p>Coletando telemetria de hardware e segurança...</p>
        </div>
      ) : diagnostic ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
          <div className="p-3.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border-color)] space-y-1">
            <span className="text-[10px] text-[var(--text-muted)] uppercase font-bold">Sistema Operacional</span>
            <strong className="text-[var(--text-primary)] text-xs block">{diagnostic.os?.caption || "Windows"}</strong>
            <span className="text-[10.5px] text-[var(--text-secondary)] block">
              Build {diagnostic.os?.build || "N/D"} ({diagnostic.os?.arch || "x64"})
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border-color)] space-y-1">
            <span className="text-[10px] text-[var(--text-muted)] uppercase font-bold">Placa-Mãe</span>
            <strong className="text-[var(--text-primary)] text-xs block truncate" title={diagnostic.motherboard}>
              {diagnostic.motherboard || "Não informada"}
            </strong>
            <span className="text-[10.5px] text-[var(--accent-primary)] block">Firmware Nativo</span>
          </div>

          <div className="p-3.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border-color)] space-y-1">
            <span className="text-[10px] text-[var(--text-muted)] uppercase font-bold">Processador</span>
            <strong className="text-[var(--text-primary)] text-xs block truncate" title={diagnostic.cpu?.name}>
              {diagnostic.cpu?.name || "Não informado"}
            </strong>
            <span className="text-[10px] text-emerald-400 block">
              {diagnostic.cpu?.cores ?? "--"} Cores / {diagnostic.cpu?.threads ?? "--"} Threads
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border-color)] space-y-1">
            <span className="text-[10px] text-[var(--text-muted)] uppercase font-bold">Memória RAM</span>
            <strong className="text-[var(--text-primary)] text-xs block">
              {diagnostic.ram?.totalGB ?? diagnostic.ram?.totalGb ?? "--"} GB RAM
            </strong>
            <span className="text-[10px] text-[var(--accent-primary)] block">
              {diagnostic.ram?.speedMHz ? `${diagnostic.ram.speedMHz} MHz` : "Frequência não confirmada"}
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border-color)] space-y-1">
            <span className="text-[10px] text-[var(--text-muted)] uppercase font-bold">Placa Gráfica (GPU)</span>
            <strong className="text-[var(--text-primary)] text-xs block truncate" title={diagnostic.gpu?.name}>
              {diagnostic.gpu?.name || "Não informada"}
            </strong>
            <span className="text-[10px] text-[var(--text-secondary)] block">
              Driver: {diagnostic.gpu?.driver || diagnostic.gpu?.driverVersion || "N/D"}
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border-color)] space-y-1">
            <span className="text-[10px] text-[var(--text-muted)] uppercase font-bold">Segurança</span>
            <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
              <span
                className={`text-[9.5px] px-1.5 py-0.5 rounded font-semibold ${
                  diagnostic.security?.secureBoot ? "bg-emerald-500/15 text-emerald-400" : "bg-slate-500/10 text-[var(--text-muted)]"
                }`}
              >
                {diagnostic.security?.secureBoot ? "SecureBoot On" : "SecureBoot Off/N/D"}
              </span>
              <span
                className={`text-[9.5px] px-1.5 py-0.5 rounded font-semibold ${
                  diagnostic.security?.tpmPresent ? "bg-emerald-500/15 text-emerald-400" : "bg-slate-500/10 text-[var(--text-muted)]"
                }`}
              >
                {diagnostic.security?.tpmPresent ? "TPM Ativo" : "TPM N/D"}
              </span>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function CompatibilityTab({ compatibility }) {
  const [compatSearch, setCompatSearch] = useState("");
  const [compatFilter, setCompatFilter] = useState("all");

  const filteredTweaks = useMemo(() => {
    if (!compatibility?.tweaks) return [];
    return compatibility.tweaks.filter((tw) => {
      const matchesSearch =
        tw.title.toLowerCase().includes(compatSearch.toLowerCase()) ||
        tw.category.toLowerCase().includes(compatSearch.toLowerCase());
      if (!matchesSearch) return false;
      if (compatFilter === "all") return true;
      if (compatFilter === "compatible") return tw.status === "compatible";
      if (compatFilter === "admin") return tw.status === "requires_admin";
      if (compatFilter === "incompatible") return tw.status === "incompatible";
      return true;
    });
  }, [compatibility, compatSearch, compatFilter]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
            <ShieldCheck size={16} className="text-[var(--accent-primary)]" />
            <span>Matriz de Compatibilidade de Tweaks</span>
          </h3>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Verificação por versão do Windows, arquitetura de hardware e permissões.
          </p>
        </div>

        {compatibility && (
          <div className="flex items-center gap-2 text-xs">
            <span className="px-2.5 py-1 rounded-xl bg-emerald-500/15 text-emerald-400 font-bold">
              {compatibility.compatibleCount} Compatíveis
            </span>
            <span className="px-2.5 py-1 rounded-xl bg-amber-500/15 text-amber-400 font-bold">
              {compatibility.adminNeededCount} Requer Admin
            </span>
          </div>
        )}
      </div>

      <div className="flex flex-col sm:flex-row items-center gap-2">
        <div className="relative flex-1 w-full">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            value={compatSearch}
            onChange={(e) => setCompatSearch(e.target.value)}
            placeholder="Buscar otimização ou categoria..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border-color)] text-[var(--text-primary)] text-xs focus:border-[var(--accent-primary)] outline-none"
          />
        </div>

        <div className="flex items-center gap-1.5 w-full sm:w-auto">
          {["all", "compatible", "admin"].map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setCompatFilter(f)}
              className={`px-3 py-1.5 rounded-xl text-[11px] font-semibold cursor-pointer ${
                compatFilter === f
                  ? "bg-[var(--accent-primary)] text-white"
                  : "bg-[var(--surface-secondary)] text-[var(--text-secondary)]"
              }`}
            >
              {f === "all" ? "Todos" : f === "compatible" ? "Compatíveis" : "Requer Admin"}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-2xl border border-[var(--border-color)] overflow-hidden bg-[var(--surface-secondary)] max-h-72 overflow-y-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[var(--border-color)] bg-[var(--card-background)] text-[10px] font-bold uppercase text-[var(--text-muted)]">
              <th className="py-2.5 px-3">Otimização</th>
              <th className="py-2.5 px-3">Categoria</th>
              <th className="py-2.5 px-3">Status</th>
              <th className="py-2.5 px-3">Requisitos</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-color)] font-mono text-[11px]">
            {filteredTweaks.map((tw) => (
              <tr key={tw.id} className="hover:bg-white/[0.02]">
                <td className="py-2.5 px-3">
                  <strong className="text-[var(--text-primary)] block font-sans text-xs">{tw.title}</strong>
                  <span className="text-[10px] text-[var(--text-muted)] font-mono">{tw.id}</span>
                </td>
                <td className="py-2.5 px-3 text-[var(--text-secondary)] font-sans">{tw.category}</td>
                <td className="py-2.5 px-3 font-sans">
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                      tw.status === "compatible"
                        ? "bg-emerald-500/15 text-emerald-400"
                        : tw.status === "requires_admin"
                          ? "bg-amber-500/15 text-amber-400"
                          : "bg-rose-500/15 text-rose-400"
                    }`}
                  >
                    {tw.statusLabel}
                  </span>
                </td>
                <td className="py-2.5 px-3 text-[var(--text-secondary)] font-sans text-[10.5px]">
                  {tw.reasons?.[0]}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
