import React from "react";
import { Gauge, Network, RefreshCw, RotateCcw, ShieldCheck, SlidersHorizontal, Trash2 } from "lucide-react";
import { NETWORK_KEYS } from "../../store/entitlementsStore.js";
import RouterGuide from "./RouterGuide.jsx";
import NetworkProof from "./NetworkProof.jsx";
import { VipFeatureLock } from "../../components/VipFeatureLock.jsx";

export default function NetworkToolsTab({
  isFlushingDns,
  isRenewingIp,
  isResettingWinsock,
  isResettingTcpip,
  isTestingMtu,
  mtuResult,
  hasEntitlement,
  onFlushDns,
  onRenewIp,
  onResetWinsock,
  onResetTcpip,
  onTestMtu,
  notice,
}) {
  const busy = isFlushingDns || isRenewingIp || isResettingWinsock || isResettingTcpip;
  return (
    <div className="space-y-4">
      <NetworkProof />
      <RouterGuide />
      <div className="rounded-2xl bg-[#0e0f14] border border-[#1c1e26] p-5 shadow-xl space-y-4">
        <div>
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <SlidersHorizontal size={16} className="text-[#8B7CFF]" />
            <span>Utilitários de Diagnóstico e Reparo de Conexão</span>
          </h3>
          <p className="text-xs text-[#A1A1B2] mt-0.5">
            Comandos do próprio Windows. Quando ele pedir a permissão de administrador, clique em Sim.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          <div className="p-4 rounded-xl bg-[#13141c] border border-[#1f212c] flex flex-col justify-between space-y-3">
            <div>
              <div className="flex items-center gap-2">
                <Trash2 size={16} className="text-[#8B7CFF]" />
                <span className="text-xs font-bold text-white">Esvaziar Cache DNS</span>
              </div>
              <p className="text-xs text-[#A1A1B2] mt-1">Apaga os endereços guardados. Ajuda quando um site ou jogo não conecta.</p>
            </div>
            <button
              type="button"
              onClick={onFlushDns}
              disabled={busy}
              className="w-fit px-3.5 py-1.5 rounded-xl border border-[#232533] bg-[#14151e] hover:bg-[#1a1c28] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <RotateCcw size={12} className={isFlushingDns ? "animate-spin" : ""} />
              <span>{isFlushingDns ? "Limpando…" : "Limpar Cache DNS"}</span>
            </button>
          </div>

          <div className="p-4 rounded-xl bg-[#13141c] border border-[#1f212c] flex flex-col justify-between space-y-3">
            <div>
              <div className="flex items-center gap-2">
                <RefreshCw size={16} className="text-sky-400" />
                <span className="text-xs font-bold text-white">Renovar Conexão IP</span>
              </div>
              <p className="text-xs text-[#A1A1B2] mt-1">Pede um endereço novo ao roteador. A internet pode cair por alguns segundos.</p>
            </div>
            <button
              type="button"
              onClick={onRenewIp}
              disabled={busy}
              className="w-fit px-3.5 py-1.5 rounded-xl border border-[#232533] bg-[#14151e] hover:bg-[#1a1c28] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <RefreshCw size={12} className={isRenewingIp ? "animate-spin" : ""} />
              <span>{isRenewingIp ? "Renovando…" : "Renovar IP"}</span>
            </button>
          </div>

          <div className="p-4 rounded-xl bg-[#13141c] border border-[#1f212c] flex flex-col justify-between space-y-3">
            <div>
              <div className="flex items-center gap-2">
                <ShieldCheck size={16} className="text-emerald-400" />
                <span className="text-xs font-bold text-white">Redefinir Catálogo Winsock</span>
              </div>
              <p className="text-xs text-[#A1A1B2] mt-1">Repara a comunicação dos programas com a rede. Exige reiniciar o PC.</p>
            </div>
            <button
              type="button"
              onClick={onResetWinsock}
              disabled={busy}
              className="w-fit px-3.5 py-1.5 rounded-xl border border-[#232533] bg-[#14151e] hover:bg-[#1a1c28] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <RotateCcw size={12} className={isResettingWinsock ? "animate-spin" : ""} />
              <span>{isResettingWinsock ? "Redefinindo…" : "Redefinir Winsock"}</span>
            </button>
          </div>

          <div className="p-4 rounded-xl bg-[#13141c] border border-[#1f212c] flex flex-col justify-between space-y-3">
            <div>
              <div className="flex items-center gap-2">
                <Network size={16} className="text-amber-400" />
                <span className="text-xs font-bold text-white">Redefinir Pilha TCP/IP</span>
              </div>
              <p className="text-xs text-[#A1A1B2] mt-1">Volta o TCP/IP ao padrão do Windows. Exige reiniciar o PC e pode apagar IP fixo.</p>
            </div>
            <button
              type="button"
              onClick={onResetTcpip}
              disabled={busy}
              className="w-fit px-3.5 py-1.5 rounded-xl border border-[#232533] bg-[#14151e] hover:bg-[#1a1c28] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <RotateCcw size={12} className={isResettingTcpip ? "animate-spin" : ""} />
              <span>{isResettingTcpip ? "Redefinindo…" : "Redefinir TCP/IP"}</span>
            </button>
          </div>
        </div>
        {/* O aviso do topo da página fica fora da tela aqui embaixo. */}
        {notice && (
          <p role="status" className={`text-xs leading-relaxed ${notice.type === "success" ? "sem-ok-text" : notice.type === "error" ? "text-rose-300" : "sem-warn-text"}`}>
            <strong>{notice.title}.</strong> {notice.message}
          </p>
        )}
      </div>

      <div className="rounded-2xl bg-[#0e0f14] border border-[#1c1e26] p-5 shadow-xl space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Gauge size={16} className="text-[#38bdf8]" />
                <span>Diagnóstico de MTU</span>
              </h3>
              <p className="text-xs text-[#A1A1B2] mt-0.5">
                Procura o maior pacote sem fragmentação e compara o ping de pacotes pequenos e grandes.
              </p>
            </div>
            <button
              type="button"
              onClick={onTestMtu}
              disabled={isTestingMtu}
              className="px-4 py-2 rounded-xl bg-[#141520] hover:bg-[#1a1c28] border border-[#25283c] text-white text-xs font-bold flex items-center gap-2 cursor-pointer disabled:opacity-40"
            >
              <Gauge size={14} className={isTestingMtu ? "animate-spin text-[#38bdf8]" : "text-[#38bdf8]"} />
              <span>{isTestingMtu ? "Testando MTU..." : "Calibrar MTU"}</span>
            </button>
          </div>

          {mtuResult && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 pt-2 border-t border-[#1a1c24]">
              <div className="p-3.5 rounded-xl bg-[#13141c] border border-[#1f212c] space-y-1">
                <span className="text-xs text-[#A1A1B2] font-semibold">MTU Ideal</span>
                <div className="text-lg font-black text-white font-mono">
                  {mtuResult.mtu?.optimalMtu != null ? `${mtuResult.mtu.optimalMtu} MTU` : "--"}
                </div>
                <p className="text-[11px] text-[#696979]">{mtuResult.mtu?.recommendation}</p>
              </div>
              <div className="p-3.5 rounded-xl bg-[#13141c] border border-[#1f212c] space-y-1">
                <span className="text-xs text-[#A1A1B2] font-semibold">Ping com pacote grande</span>
                <div className={"text-lg font-black font-mono "+(mtuResult.bufferbloat?.bloatColor||"text-slate-200")}>
                  Nota {mtuResult.bufferbloat?.bloatGrade}
                </div>
                <p className="text-[11px] text-[#696979]">{mtuResult.bufferbloat?.bloatDesc}</p>
              </div>
            </div>
          )}
        </div>
    </div>
  );
}
