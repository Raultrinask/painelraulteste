// ============================================================
// RAUL OTIMIZAÇÃO — COMPONENTE DE PROTEÇÃO VIP DISCRETO
// src/components/VipFeatureLock.jsx
// ============================================================

import React from "react";
import { Lock, Crown, ArrowRight } from "lucide-react";
import { CONFIG } from "../config/links.js";
import { openExternalUrl } from "../lib/openExternal.js";

export function VipFeatureLock({
  entitlementKey,
  title = "Recurso Exclusivo VIP",
  description = "Esta ferramenta avançada é exclusiva para assinantes VIP do Raul Otimização.",
  benefit = "Maior controle técnico, menor latência e diagnósticos aprofundados.",
  compact = false,
  className = "",
  onUpgrade = null,
}) {
  const handleOpenStore = () => {
    if (typeof onUpgrade === "function") {
      onUpgrade();
      return;
    }
    const url = CONFIG?.STORE_URL || CONFIG?.SUPREMACY?.WEBSITE || "https://supremacyhub.site/";
    openExternalUrl(url);
  };

  if (compact) {
    return (
      <div className={`p-3 rounded-xl border border-amber-500/25 bg-amber-500/5 text-[var(--text-primary)] flex items-center justify-between gap-3 ${className}`}>
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400 border border-amber-500/30">
            <Lock size={13} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold truncate text-[var(--text-primary)]">{title}</span>
              <span className="px-1.5 py-0.2 rounded text-[9px] font-extrabold uppercase bg-amber-500/20 text-amber-300 border border-amber-500/35">
                VIP
              </span>
            </div>
            <p className="text-[10.5px] text-[var(--text-secondary)] truncate">{benefit}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleOpenStore}
          className="shrink-0 px-2.5 py-1 rounded-lg bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black font-extrabold text-[10.5px] flex items-center gap-1 shadow-sm transition-all cursor-pointer"
        >
          <span>Upgrade</span>
          <ArrowRight size={11} />
        </button>
      </div>
    );
  }

  return (
    <div className={`p-5 rounded-2xl border border-amber-500/25 bg-[var(--card-background)] shadow-sm relative overflow-hidden ${className}`}>
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="space-y-2 max-w-xl">
          <div className="flex items-center gap-2">
            <div className="flex h-6 w-6 items-center justify-center rounded-md bg-amber-500/15 text-amber-400 border border-amber-500/30">
              <Lock size={12} />
            </div>
            <span className="px-2 py-0.5 rounded text-[9.5px] font-extrabold uppercase tracking-wider bg-amber-500/15 text-amber-300 border border-amber-500/30">
              Recurso Exclusivo VIP
            </span>
          </div>

          <h3 className="text-sm font-bold text-[var(--text-primary)] tracking-tight">{title}</h3>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{description}</p>

          <div className="pt-1 flex items-start gap-2 text-xs">
            <span className="font-semibold text-amber-400 shrink-0">Benefício VIP:</span>
            <span className="text-[var(--text-secondary)]">{benefit}</span>
          </div>
        </div>

        <div className="flex flex-col gap-2 shrink-0 sm:items-end">
          <button
            type="button"
            onClick={handleOpenStore}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black font-extrabold text-xs flex items-center justify-center gap-2 shadow-sm transition-all active:scale-[0.99] cursor-pointer"
          >
            <Crown size={13} className="text-black" />
            <span>Fazer Upgrade VIP</span>
            <ArrowRight size={12} />
          </button>
        </div>
      </div>

      <div className="mt-4 pt-3 border-t border-[var(--border-color)] flex items-center justify-between text-[10.5px] text-[var(--text-muted)]">
        <span>Os diagnósticos essenciais, aplicação de DNS e limpeza de cache permanecem gratuitos nesta tela.</span>
        <span className="font-mono text-[10px] text-amber-400/80">{entitlementKey}</span>
      </div>
    </div>
  );
}

export function VipBadge({ className = "" }) {
  return (
    <span
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wide bg-amber-500/15 text-amber-300 border border-amber-500/30 ${className}`}
      title="Recurso exclusivo para assinantes VIP"
    >
      <Crown size={10} />
      <span>VIP</span>
    </span>
  );
}

export default VipFeatureLock;
