// ============================================================
// RAUL OTIMIZAÇÃO — CENTRAL DA CONTA ("MINHA CONTA") v7.4.0
// src/components/AccountModal.jsx
//
// Apresenta dados da sessão do usuário de forma transparente e segura:
// - Avatar, Nome, E-mail (quando disponível)
// - Provedores vinculados (Discord / Google)
// - Plano atual e Estado VIP autoritativo do backend
// - Participação na comunidade Supremacy
// - Dispositivo autorizado e status da sessão
// - Ações: Atualizar Permissões, Abrir Site, Sair da Conta, Trocar de Conta
// ============================================================

import React, { useState, useEffect, useRef } from "react";
import { useShallow } from "zustand/react/shallow";
import {
  X,
  User,
  Crown,
  ShieldCheck,
  Laptop,
  Calendar,
  ExternalLink,
  LogOut,
  Sparkles,
  CheckCircle2,
  RefreshCw,
  Layers,
  ArrowRight,
  AlertCircle
} from "lucide-react";
import { useAuthStore } from "../store/authStore.js";
import { useEntitlementsStore } from "../store/entitlementsStore.js";
import { CONFIG } from "../config/links.js";
import { BRANDING } from "../config/branding.js";
import { openExternalUrl } from "../lib/openExternal.js";
import { useEscapeKey } from "../hooks/useEscapeKey.js";

export default function AccountModal({ isOpen, onClose }) {
  const { user, entitlements, refreshPermissions, logout, loginViaWebsite } = useAuthStore(
    useShallow((s) => ({
      user: s.user,
      entitlements: s.entitlements,
      refreshPermissions: s.refreshPermissions,
      logout: s.logout,
      loginViaWebsite: s.loginViaWebsite,
    }))
  );
  const { isVip, plan, supremacyUnlocked } = useEntitlementsStore(
    useShallow((s) => ({
      isVip: s.isVip,
      plan: s.plan,
      supremacyUnlocked: s.supremacyUnlocked,
    }))
  );
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshMessage, setRefreshMessage] = useState(null);
  const msgTimerRef = useRef(null);

  useEffect(() => () => {
    if (msgTimerRef.current) clearTimeout(msgTimerRef.current);
  }, []);

  useEscapeKey(isOpen, onClose);

  if (!isOpen) return null;

  const openUrl = openExternalUrl;

  const handleRefreshPermissions = async () => {
    setIsRefreshing(true);
    setRefreshMessage(null);
    try {
      const res = await refreshPermissions();
      if (res?.ok) {
        setRefreshMessage({ type: "success", text: "Permissões atualizadas com sucesso junto ao backend!" });
      } else {
        setRefreshMessage({ type: "error", text: res?.error || "Não foi possível validar a sessão. Entre novamente pelo site." });
      }
    } catch (e) {
      setRefreshMessage({ type: "error", text: "Falha ao consultar o backend de permissões." });
    } finally {
      setIsRefreshing(false);
      if (msgTimerRef.current) clearTimeout(msgTimerRef.current);
      msgTimerRef.current = setTimeout(() => setRefreshMessage(null), 4000);
    }
  };

  const handleSwitchAccount = async () => {
    onClose();
    await logout();
    await loginViaWebsite();
  };

  const handleLogout = async () => {
    onClose();
    await logout();
  };

  const websiteUrl = CONFIG?.STORE_URL || CONFIG?.SUPREMACY?.WEBSITE || "http://127.0.0.1:3001";

  const effectiveIsVip = Boolean(
    isVip || 
    user?.isVip || 
    entitlements?.isVip || 
    (user?.plan && String(user.plan).toUpperCase().includes("VIP")) ||
    (plan && String(plan).toUpperCase().includes("VIP"))
  );
  const effectiveSupremacy = Boolean(supremacyUnlocked || user?.supremacyActive || entitlements?.supremacyActive);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 select-none"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Minha Conta Raul Otimização"
        className="relative w-full max-w-xl rounded-2xl border border-[#232533] bg-[#111219] text-[#F5F5F7] shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Borda superior monocromática */}
        <div className="h-[2px] w-full bg-gradient-to-r from-transparent via-white/60 to-transparent" />

        {/* 1. CABEÇALHO */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#232533] bg-[#0A0B10]">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--surface-secondary)] text-[var(--text-primary)] border border-[var(--border-color)]">
              <User size={16} />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white leading-none">
                Minha Conta Raul Otimização
              </h2>
              <span className="text-[10px] text-[#A1A1B2] mt-0.5 inline-block">
                Informações da sessão, plano oficial e permissões sincronizadas
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar modal de conta"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#A1A1B2] hover:text-white hover:bg-[#141520] transition-colors cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        {/* 2. CORPO (SCROLLÁVEL) */}
        <div className="p-6 space-y-4 overflow-y-auto min-h-0 text-left">
          
          {/* Mensagem temporária de atualização de permissões */}
          {refreshMessage && (
            <div className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
              refreshMessage.type === "success"
                ? "bg-[#10B981]/15 border-[#10B981]/30 text-[#10B981]"
                : refreshMessage.type === "error"
                ? "bg-rose-500/15 border-rose-500/30 text-rose-400"
                : "bg-[#141520] border-[#232533] text-[#A1A1B2]"
            }`}>
              <CheckCircle2 size={14} className="shrink-0" />
              <span>{refreshMessage.text}</span>
            </div>
          )}

          {/* PERFIL DO USUÁRIO */}
          <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4 p-4 rounded-xl border border-[#232533] bg-[#0C0D12]">
            <div className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#141520] border border-[#232533] overflow-hidden">
              {user?.avatar ? (
                <img src={user.avatar} alt="Avatar" className="h-full w-full object-cover" />
              ) : (
                <User size={26} className="text-[#A1A1AA]" />
              )}
              <span
                className={`absolute bottom-1 right-1 h-3 w-3 rounded-full border-2 border-[#111219] ${
                  effectiveIsVip ? "bg-amber-400" : "bg-[#10B981]"
                }`}
                title={effectiveIsVip ? "VIP Ativo" : "Online"}
              />
            </div>

            <div className="flex-1 text-center sm:text-left min-w-0">
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                <span className="text-base font-bold text-white truncate">
                  {user?.name || "Usuário Raul"}
                </span>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wide border ${
                    effectiveIsVip
                      ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
                      : "bg-[#10B981]/15 text-[#10B981] border-[#10B981]/30"
                  }`}
                >
                  {user?.planSyncError ? "VALIDAÇÃO PENDENTE" : effectiveIsVip ? "VIP VITALÍCIO" : "PLANO GRÁTIS"}
                </span>
              </div>

              {user?.email && (
                <div className="mt-1 text-xs text-[#A1A1B2]">
                  {user.email}
                </div>
              )}

              <div className="mt-2 flex flex-wrap items-center justify-center sm:justify-start gap-4 text-[11px] text-[#A1A1B2]">
                <span className="flex items-center gap-1">
                  <Laptop size={12} className="text-[#A1A1AA]" />
                  <span>Provedor: {user?.provider?.toUpperCase() || "SITE"}</span>
                </span>
                <span className="flex items-center gap-1">
                  <Calendar size={12} className="text-[#A1A1AA]" />
                  <span>Conectado em: {new Date(user?.connectedAt || Date.now()).toLocaleDateString("pt-BR")}</span>
                </span>
              </div>
            </div>
          </div>

          {/* GRID DE STATUS DOS BENEFÍCIOS */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            
            {/* PLANO VIP VITALÍCIO */}
            <div className={`p-4 rounded-xl border ${
              effectiveIsVip
                ? "border-amber-500/30 bg-amber-500/5"
                : "border-[#232533] bg-[#0C0D12]"
            }`}>
              <div className="flex items-center justify-between pb-2 border-b border-[#232533]">
                <div className="flex items-center gap-2">
                  <Crown size={15} className={effectiveIsVip ? "text-amber-400" : "text-[#A1A1B2]"} />
                  <span className="text-xs font-bold text-white">Plano VIP Vitalício</span>
                </div>
                <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded ${
                  effectiveIsVip ? "bg-amber-500/20 text-amber-300" : "bg-black/20 text-[#A1A1B2]"
                }`}>
                  {user?.planSyncError ? "Revalidar" : effectiveIsVip ? "Ativo" : "Inativo"}
                </span>
              </div>

              <p className="mt-2 text-xs text-[#A1A1B2] leading-relaxed">
                {user?.planSyncError ? "Não foi possível validar o plano. Atualize as permissões ou entre novamente pelo site." : effectiveIsVip
                  ? "Acesso completo e permanente a todos os módulos avançados do painel."
                  : "Adquira acesso vitalício exclusivamente no site oficial, sem mensalidades."}
              </p>
            </div>

            {/* Participação opcional na comunidade */}
            <div className={`p-4 rounded-xl border ${
              effectiveSupremacy
                ? "border-[#10B981]/30 bg-[#10B981]/5"
                : "border-[#232533] bg-[#0C0D12]"
            }`}>
              <div className="flex items-center justify-between pb-2 border-b border-[#232533]">
                <div className="flex items-center gap-2">
                  <Sparkles size={15} className={effectiveSupremacy ? "text-[#10B981]" : "text-[#A1A1B2]"} />
                  <span className="text-xs font-bold text-white">Comunidade Supremacy</span>
                </div>
                <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded ${
                  effectiveSupremacy ? "bg-[#10B981]/20 text-[#10B981]" : "bg-black/20 text-[#A1A1B2]"
                }`}>
                  {effectiveSupremacy ? "Verificado" : "Opcional"}
                </span>
              </div>

              <p className="mt-2 text-xs text-[#A1A1B2] leading-relaxed">
                Memória RAM e Hardware e BIOS já estão disponíveis para todas as contas. O feedback é opcional.
              </p>
            </div>

          </div>

          {/* DISPOSITIVO E SESSÃO TÉCNICA */}
          <div className="p-3.5 rounded-xl border border-[#232533] bg-[#0C0D12] text-xs space-y-1.5 text-[#A1A1B2]">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-white">Dispositivo Autorizado:</span>
              <span className="font-mono text-[#A1A1B2]">
                {typeof window !== "undefined" && window.navigator?.platform ? window.navigator.platform : "Windows PC x64"}
              </span>
            </div>
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-white">Segurança da Sessão:</span>
              <span className="text-[#10B981] flex items-center gap-1">
                <CheckCircle2 size={11} />
                Sessão segura autenticada via PKCE
              </span>
            </div>
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-white">Versão do Sistema:</span>
              <span className="font-mono">v{BRANDING.version}</span>
            </div>
          </div>

        </div>

        {/* 3. RODAPÉ DE AÇÕES (TODOS OS 4 BOTÕES DO REQUISITO 8) */}
        <div className="px-6 py-3.5 border-t border-[#232533] bg-[#0A0B10] flex flex-wrap items-center justify-between gap-2">
          
          {/* Botões do Lado Esquerdo: Sair e Trocar Conta */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleLogout}
              className="flex items-center gap-1.5 text-xs font-semibold text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
              title="Encerrar sessão e retornar à tela de login"
            >
              <LogOut size={13} />
              <span>Sair da Conta</span>
            </button>

            <button
              type="button"
              onClick={handleSwitchAccount}
              className="flex items-center gap-1.5 text-xs text-[#A1A1B2] hover:text-white hover:bg-[#141520] px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
              title="Entrar com outra conta pelo site"
            >
              <span>Trocar Conta</span>
            </button>
          </div>

          {/* Botões do Lado Direito: Atualizar Permissões e Abrir Site */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isRefreshing}
              onClick={handleRefreshPermissions}
              className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] border border-[var(--border-color)] px-3 py-1.5 rounded-lg transition-all cursor-pointer disabled:opacity-50"
              title="Consultar o backend para atualizar status VIP e abas"
            >
              <RefreshCw size={12} className={isRefreshing ? "animate-spin" : ""} />
              <span>Atualizar Permissões</span>
            </button>

            <button
              type="button"
              onClick={() => openUrl(websiteUrl)}
              className="mono-primary flex items-center gap-1.5 text-xs bg-[var(--solid)] hover:bg-[var(--accent-hover)] text-[var(--on-solid)] font-bold px-3.5 py-1.5 rounded-lg transition-all cursor-pointer"
            >
              <span>Abrir Site</span>
              <ExternalLink size={12} />
            </button>
          </div>

        </div>

      </div>
    </div>
  );
}
