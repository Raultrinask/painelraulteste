import React from "react";
import { createPortal } from "react-dom";
import { Activity, CheckCircle2, Network, RefreshCw, RotateCcw, ShieldCheck, Trash2, X, Zap } from "lucide-react";
import { NETWORK_KEYS } from "../../store/entitlementsStore.js";
import { VipFeatureLock, VipBadge } from "../../components/VipFeatureLock.jsx";
import DnsRanking from "./DnsRanking.jsx";
import { BlurredIp } from "./constants.jsx";

export default function DnsBenchmarkTab({
  networkDetails,
  hideIp = true,
  benchmarkList,
  isBenchmarking,
  test,
  selectedProviderId,
  setSelectedProviderId,
  recommendedProvider,
  activeSelectedProvider,
  isSelectedCurrentlyApplied,
  flushDnsAfterApply,
  setFlushDnsAfterApply,
  renewIpAfterApply,
  setRenewIpAfterApply,
  isFlushingDns,
  isApplyingDns,
  isRestoringDns,
  showConfirmModal,
  setShowConfirmModal,
  hasEntitlement,
  onRunDnsBenchmark,
  onFlushDns,
  onRestoreAutoDns,
  onRestorePreviousDns,
  onApplyDns,
}) {
  return (
    <div className="space-y-4">
      <section className="rounded-2xl bg-[#0e0f14] border border-[#1c1e26] p-4 flex flex-col md:flex-row md:items-center justify-between gap-3.5">
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-[#141522] border border-[#23253b] flex items-center justify-center text-emerald-400 shrink-0">
            <Network size={20} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold text-white">DNS Ativo no Windows</span>
              <span
                className={`text-[9.5px] font-bold px-2 py-0.5 rounded-full ${
                  networkDetails.isDhcp
                    ? "bg-blue-500/15 text-blue-300 border border-blue-500/30"
                    : "bg-purple-500/15 text-purple-300 border border-purple-500/30"
                }`}
              >
                {networkDetails.isDhcp ? "DHCP (Automático)" : "Estático / Manual"}
              </span>
              {networkDetails.adapterName && (
                <span className="text-[10px] text-[#696979]">
                  Interface: <strong className="text-[#A1A1B2]">{networkDetails.adapterName}</strong>
                </span>
              )}
            </div>
            <div className="text-xs font-mono text-emerald-400/90 font-bold mt-0.5 truncate">
              {networkDetails.dnsServers?.length > 0
                ? <BlurredIp ip={networkDetails.dnsServers.join(" · ")} hideAll={hideIp} />
                : "Obtido automaticamente via roteador (DHCP)"}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onRestoreAutoDns}
          disabled={isRestoringDns || isBenchmarking || isApplyingDns}
          className="px-3.5 py-1.5 rounded-xl bg-[#151724] hover:bg-[#1e2030] border border-[#252738] text-xs font-semibold text-[#A1A1B2] hover:text-white cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
        >
          <RotateCcw size={12} className={isRestoringDns ? "animate-spin text-[#8B7CFF]" : "text-[#7A6CEB]"} />
          <span>Restaurar DHCP</span>
        </button>
      </section>

      <section className="rounded-2xl bg-[#0e0f14] border border-[#1c1e26] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-[#151622] border border-[#23253a] flex items-center justify-center text-[#7A6CEB] shrink-0">
            <Trash2 size={19} />
          </div>
          <div>
            <h3 className="text-sm font-bold text-white leading-tight">Limpar cache do resolvedor DNS</h3>
            <p className="text-xs text-[#A1A1B2] mt-0.5">Esvazia o cache local de DNS (`ipconfig /flushdns`).</p>
          </div>
        </div>

        <button
          type="button"
          onClick={onFlushDns}
          disabled={isFlushingDns || isBenchmarking}
          className="shrink-0 px-4 py-2 rounded-xl bg-[#181a24] hover:bg-[#222434] border border-[#262838] text-white font-bold text-xs flex items-center gap-2 cursor-pointer disabled:opacity-50"
        >
          <RotateCcw size={14} className={isFlushingDns ? "animate-spin text-[#8B7CFF]" : "text-[#A1A1B2]"} />
          <span>{isFlushingDns ? "Limpando..." : "Limpar Cache Agora"}</span>
        </button>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.95fr)_minmax(0,1.05fr)] gap-4 items-start">
        <div className="rounded-2xl bg-[#0e0f14] border border-[#1c1e26] p-5 shadow-xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div>
              <div className="flex items-center gap-2 text-white font-bold text-sm">
                <Activity size={17} className="text-[#8B7CFF]" />
                <span>Ranking dos Provedores DNS Públicos</span>
              </div>
              <p className="text-xs text-[#A1A1B2] mt-0.5">
                Teste completo · 20 consultas por IPv4, primário e secundário. Mede a resolução de nomes, não o ping da partida.
              </p>
            </div>

            <button
              type="button"
              onClick={onRunDnsBenchmark}
              disabled={isApplyingDns || isRestoringDns}
              className="shrink-0 px-4 py-2 rounded-xl bg-[#171822] hover:bg-[#202230] border border-[#262838] text-xs font-bold text-white flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Zap size={14} className={isBenchmarking ? "animate-spin text-[#8B7CFF]" : "text-[#7A6CEB]"} />
              <span>{isBenchmarking ? "Cancelar teste" : "Testar estabilidade"}</span>
            </button>
          </div>

          <DnsRanking test={test} list={benchmarkList} selected={selectedProviderId}
            select={setSelectedProviderId} current={networkDetails.dnsServers || []} />
        </div>

        <div className="space-y-4">
          <div className="rounded-2xl bg-[#0e0f14] border border-[#1c1e26] p-5 shadow-xl space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-white font-bold text-xs sm:text-sm">
                <ShieldCheck size={16} className="text-[#8B7CFF]" />
                <span>DNS Selecionado</span>
              </div>
              {isSelectedCurrentlyApplied && (
                <span className="text-[9.5px] font-bold text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 rounded-full">
                  ATIVO
                </span>
              )}
            </div>

            <div className="text-center py-2">
              <div className="text-3xl font-black text-white font-mono">
                {activeSelectedProvider.median != null ? activeSelectedProvider.median.toLocaleString("pt-BR") + " ms" : "—"}
                <span className="block text-[10px] font-normal text-slate-400">Mediana DNS · IPv4</span>
              </div>
              <h4 className="text-sm font-bold text-white mt-1">{activeSelectedProvider.name}</h4>
              <div className="text-[11px] text-[#A1A1B2] font-mono">
                {activeSelectedProvider.primary} / {activeSelectedProvider.secondary}
              </div>
            </div>

            {recommendedProvider && recommendedProvider.id !== activeSelectedProvider.id && (
              <div className="p-2 rounded-xl bg-[#141520] border border-[#232536] flex items-center justify-between text-xs">
                <span className="text-[10.5px] text-[#A1A1B2] truncate">
                  Recomendado: <strong className="text-white">{recommendedProvider.name}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedProviderId(recommendedProvider.id)}
                  className="text-[10px] text-[#8B7CFF] font-bold cursor-pointer hover:underline"
                >
                  Usar
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowConfirmModal(true)}
              disabled={isApplyingDns || isBenchmarking || isRestoringDns}
              className="w-full py-2.5 rounded-xl bg-gradient-to-r from-[#2563eb] to-[#7A6CEB] text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Zap size={14} className={isApplyingDns ? "animate-spin" : ""} />
              <span>{isApplyingDns ? "Aplicando..." : "Aplicar este DNS"}</span>
            </button>
          </div>

          <div className="rounded-2xl bg-[#0e0f14] border border-[#1c1e26] p-5 space-y-3">
            <h4 className="text-sm font-bold text-white">Opções & Restauração</h4>

            <label className="flex items-center justify-between p-2.5 rounded-xl bg-[#13141d] border border-[#1e202d] cursor-pointer">
              <span className="text-xs font-bold text-white">Limpar cache DNS após aplicar</span>
              <input
                type="checkbox"
                checked={flushDnsAfterApply}
                onChange={(e) => setFlushDnsAfterApply(e.target.checked)}
                className="w-4 h-4 accent-[#7A6CEB]"
              />
            </label>

            <label className="flex items-center justify-between p-2.5 rounded-xl bg-[#13141d] border border-[#1e202d] cursor-pointer">
              <span className="text-xs font-bold text-white">Renovar IP após aplicar</span>
              <input
                type="checkbox"
                checked={renewIpAfterApply}
                onChange={(e) => setRenewIpAfterApply(e.target.checked)}
                className="w-4 h-4 accent-[#7A6CEB]"
              />
            </label>

            <button
              type="button"
              onClick={onRestoreAutoDns}
              disabled={isRestoringDns || isBenchmarking || isApplyingDns}
              className="w-full py-2 px-3 rounded-xl bg-[#141520] border border-[#232536] text-xs font-semibold text-[#A1A1B2] hover:text-white flex items-center justify-center gap-2 cursor-pointer"
            >
              <RotateCcw size={13} />
              <span>Restaurar DNS automático (DHCP)</span>
            </button>

            <button
              type="button"
              onClick={onRestorePreviousDns}
              disabled={isRestoringDns || isBenchmarking || isApplyingDns}
              className="w-full py-1.5 px-3 rounded-xl text-[11px] font-medium text-[#7A6CEB] hover:text-[#9b8ff5] flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <ShieldCheck size={13} />
              <span>Reverter para backup anterior</span>
            </button>
          </div>
        </div>
      </div>

      {typeof document !== "undefined" &&
        showConfirmModal &&
        createPortal(
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/80">
            <div className="w-full max-w-md rounded-2xl bg-[#11121a] border border-[#262838] p-5 shadow-2xl space-y-4">
              <div className="flex items-center justify-between border-b border-[#1f2130] pb-3">
                <div className="flex items-center gap-2 text-white font-bold text-sm">
                  <ShieldCheck size={18} className="text-[#8B7CFF]" />
                  <span>Confirmar Aplicação de DNS</span>
                </div>
                <button type="button" onClick={() => setShowConfirmModal(false)} className="text-[#696979] hover:text-white cursor-pointer">
                  <X size={16} />
                </button>
              </div>

              <div className="space-y-2 text-xs text-[#A1A1B2]">
                <div className="rounded-xl bg-[#151722] border border-[#202230] p-3 space-y-1.5">
                  <div className="flex justify-between">
                    <span>Provedor:</span>
                    <strong className="text-white">{activeSelectedProvider.name}</strong>
                  </div>
                  <div className="flex justify-between font-mono">
                    <span>Endereços:</span>
                    <span className="text-[#8B7CFF]">
                      {activeSelectedProvider.primary} / {activeSelectedProvider.secondary}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Adaptador:</span>
                    <span className="text-white">{networkDetails.adapterName}</span>
                  </div>
                </div>
                <div className="text-[11px] text-emerald-400 flex items-center gap-1.5">
                  <CheckCircle2 size={13} />
                  <span>Backup automático salvo antes da alteração.</span>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#1f2130]">
                <button
                  type="button"
                  onClick={() => setShowConfirmModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-[#A1A1B2] hover:text-white cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => onApplyDns(activeSelectedProvider)}
                  className="px-5 py-2 rounded-xl bg-[var(--solid)] hover:bg-[var(--accent-hover)] text-[var(--on-solid)] font-bold text-xs cursor-pointer"
                >
                  Confirmar e Aplicar
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
