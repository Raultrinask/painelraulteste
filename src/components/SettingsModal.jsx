// ============================================================
// RAUL OTIMIZAÇÃO — CENTRAL DE CONFIGURAÇÕES & SEGURANÇA
// src/components/SettingsModal.jsx (Coordenador modular)
// ============================================================

import React, { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { Settings, X, Save, Cpu, ShieldCheck, FileText, ListFilter, KeyRound, Info, AlertTriangle } from "lucide-react";
import { useThemeStore } from "../lib/theme.js";
import { BRANDING } from "../config/branding.js";
import { useEscapeKey } from "../hooks/useEscapeKey.js";
import GeneralTab from "../features/settings/GeneralTab.jsx";
import BackupTab from "../features/settings/BackupTab.jsx";
import { DiagnosticsTab, CompatibilityTab } from "../features/settings/DiagnosticsCompatTab.jsx";
import { TermsTab, AuditTab, SupremacyTab, AboutTab } from "../features/settings/SupremacyTermsTab.jsx";

const TABS = [
  { id: "general", label: "Geral", icon: Settings },
  { id: "backup", label: "Backups", icon: Save },
  { id: "diagnostics", label: "Diagnóstico", icon: Cpu },
  { id: "compatibility", label: "Compatibilidade", icon: ShieldCheck },
  { id: "terms", label: "Termos", icon: FileText },
  { id: "audit", label: "Auditoria", icon: ListFilter },
  { id: "supremacy", label: "Supremacy", icon: KeyRound },
  { id: "about", label: "Sobre", icon: Info },
];

function getEffectiveReducedMotion() {
  try {
    const pref = localStorage.getItem("raul_reduced_motion");
    if (pref === "true") return true;
    if (pref === "false") return false;
    if (localStorage.getItem("raul_reduce_motion") === "true") return true;
  } catch (_) {}
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch (_) {
    return false;
  }
}

export default function SettingsModal({ isOpen, onClose, isPinned, onTogglePin, onOpenWizard }) {
  const navigate = useNavigate();
  const themeMode = useThemeStore((s) => s.mode);
  const setThemeMode = useThemeStore((s) => s.setTheme);

  const [activeTab, setActiveTab] = useState("general");
  const [reducedMotion, setReducedMotion] = useState(() => getEffectiveReducedMotion());

  const [backups, setBackups] = useState([]);
  const [isLoadingBackups, setIsLoadingBackups] = useState(false);
  const [diagnostic, setDiagnostic] = useState(null);
  const [isLoadingDiag, setIsLoadingDiag] = useState(false);
  const [compatibility, setCompatibility] = useState(null);
  const [termsDoc, setTermsDoc] = useState(null);
  const [termsHistory, setTermsHistory] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [isLoadingLogs, setIsLoadingLogs] = useState(false);
  const [tabError, setTabError] = useState(null);

  useEscapeKey(isOpen, onClose);

  const fetchBackups = useCallback(async () => {
    if (!window.api?.invoke) return;
    setIsLoadingBackups(true);
    setTabError(null);
    try {
      const res = await window.api.invoke("backup:list");
      if (res?.ok && Array.isArray(res.backups)) {
        setBackups(res.backups);
      } else if (res && res.ok === false) {
        setTabError(res.error || "Não foi possível carregar os backups.");
      }
    } catch (err) {
      setTabError(err?.message || "Falha ao carregar backups.");
    } finally {
      setIsLoadingBackups(false);
    }
  }, []);

  const fetchDiagnostic = useCallback(async () => {
    if (!window.api?.invoke) return;
    setIsLoadingDiag(true);
    setTabError(null);
    try {
      const res = await window.api.invoke("system:full-diagnostic", { force: true });
      if (res?.ok) {
        setDiagnostic(res);
      } else if (res && res.ok === false) {
        setTabError(res.error || "Não foi possível coletar o diagnóstico do sistema.");
      }
    } catch (err) {
      setTabError(err?.message || "Falha ao coletar diagnóstico.");
    } finally {
      setIsLoadingDiag(false);
    }
  }, []);

  const fetchCompatibility = useCallback(async () => {
    if (!window.api?.invoke) return;
    setTabError(null);
    try {
      const res = await window.api.invoke("tweaks:compatibility-matrix");
      if (res?.ok) {
        setCompatibility(res);
      } else if (res && res.ok === false) {
        setTabError(res.error || "Não foi possível carregar a matriz de compatibilidade.");
      }
    } catch (err) {
      setTabError(err?.message || "Falha ao verificar compatibilidade.");
    }
  }, []);

  const fetchTermsAndHistory = useCallback(async () => {
    if (!window.api?.invoke) return;
    setTabError(null);
    try {
      const [tRes, hRes] = await Promise.all([
        window.api.invoke("terms:get", { language: "pt-BR" }),
        window.api.invoke("terms:get-history"),
      ]);
      if (tRes?.ok) setTermsDoc(tRes.terms);
      if (hRes?.ok) setTermsHistory(hRes.history || []);
      if (tRes && tRes.ok === false) setTabError(tRes.error || "Falha ao carregar termos.");
    } catch (err) {
      setTabError(err?.message || "Falha ao carregar documentação legal.");
    }
  }, []);

  const fetchAuditLogs = useCallback(async () => {
    if (!window.api?.invoke) return;
    setIsLoadingLogs(true);
    setTabError(null);
    try {
      const res = await window.api.invoke("routing:get-audit-logs", { limit: 100 });
      if (res?.ok) {
        setAuditLogs(res.logs || []);
      } else if (res && res.ok === false) {
        setTabError(res.error || "Não foi possível carregar os logs de auditoria.");
      }
    } catch (err) {
      setTabError(err?.message || "Falha ao carregar logs de auditoria.");
    } finally {
      setIsLoadingLogs(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setTabError(null);
    if (activeTab === "backup") fetchBackups();
    else if (activeTab === "diagnostics") fetchDiagnostic();
    else if (activeTab === "compatibility") fetchCompatibility();
    else if (activeTab === "terms") fetchTermsAndHistory();
    else if (activeTab === "audit") fetchAuditLogs();
  }, [isOpen, activeTab, fetchBackups, fetchDiagnostic, fetchCompatibility, fetchTermsAndHistory, fetchAuditLogs]);

  const handleCreateBackup = async () => {
    if (!window.api?.invoke) return;
    setIsLoadingBackups(true);
    setTabError(null);
    try {
      const res = await window.api.invoke("backup:create-full", { createRestorePoint: true });
      await fetchBackups();
      if (!res?.ok) {
        setTabError(res?.error || "Não foi possível criar o backup completo.");
      }
    } catch (err) {
      setTabError(err?.message || "Falha ao criar backup.");
    } finally {
      setIsLoadingBackups(false);
    }
  };

  useEffect(() => {
    const syncMotion = () => setReducedMotion(getEffectiveReducedMotion());
    if (isOpen) syncMotion();
    window.addEventListener("raul:reduced-motion-change", syncMotion);
    return () => window.removeEventListener("raul:reduced-motion-change", syncMotion);
  }, [isOpen]);

  const toggleReducedMotion = () => {
    const next = !reducedMotion;
    setReducedMotion(next);
    try {
      localStorage.setItem("raul_reduced_motion", String(next));
      localStorage.setItem("raul_reduce_motion", String(next));
    } catch (_) {}
    document.documentElement.classList.toggle("reduce-motion", next);
    document.documentElement.toggleAttribute("data-tab-motion", !next);
    try {
      window.dispatchEvent(new CustomEvent("raul:reduced-motion-change", { detail: next }));
    } catch (_) {}
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-6 select-none bg-black/80"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Configurações"
        className="relative w-full max-w-4xl rounded-3xl bg-[var(--modal-background)] border border-[var(--border-color)] shadow-2xl overflow-hidden flex flex-col h-[88vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-center justify-between px-6 py-4 border-b border-[var(--border-color)] bg-[var(--card-background)]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[var(--accent-bg-subtle)] border border-[var(--accent-primary)]/30 flex items-center justify-center text-[var(--accent-primary)]">
              <Settings size={18} />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[var(--text-primary)] tracking-tight flex items-center gap-2">
                <span>Configurações do Painel</span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--accent-bg-subtle)] border border-[var(--accent-primary)]/25 text-[var(--accent-primary)] font-mono">
                  v{BRANDING.version}
                </span>
              </h2>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Preferências, Segurança, Backups e Auditoria
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar configurações"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] cursor-pointer"
          >
            <X size={16} />
          </button>
        </header>

        <nav className="flex items-center gap-1 px-4 py-2 border-b border-[var(--border-color)] bg-[var(--sidebar-background)] overflow-x-auto">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-2 whitespace-nowrap transition-all cursor-pointer ${
                  isActive
                    ? "bg-[var(--accent-primary)] text-white shadow-sm"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                }`}
              >
                <Icon size={14} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        <main className="flex-1 overflow-y-auto p-6 space-y-6 text-xs text-[var(--text-secondary)]">
          {tabError && (
            <div className="p-3 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-300 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle size={14} className="shrink-0" />
                <span className="truncate">{tabError}</span>
              </div>
              <button
                type="button"
                onClick={() => setTabError(null)}
                aria-label="Dispensar aviso"
                className="p-1 rounded hover:bg-rose-500/20 cursor-pointer shrink-0"
              >
                <X size={13} />
              </button>
            </div>
          )}
          {activeTab === "general" && (
            <GeneralTab
              themeMode={themeMode}
              setThemeMode={setThemeMode}
              isPinned={isPinned}
              onTogglePin={onTogglePin}
              reducedMotion={reducedMotion}
              onToggleReducedMotion={toggleReducedMotion}
              onOpenWizard={onOpenWizard}
              onClose={onClose}
            />
          )}
          {activeTab === "backup" && (
            <BackupTab
              backups={backups}
              isLoadingBackups={isLoadingBackups}
              onRefresh={fetchBackups}
              onCreateBackup={handleCreateBackup}
            />
          )}
          {activeTab === "diagnostics" && (
            <DiagnosticsTab diagnostic={diagnostic} isLoadingDiag={isLoadingDiag} onRefresh={fetchDiagnostic} />
          )}
          {activeTab === "compatibility" && <CompatibilityTab compatibility={compatibility} />}
          {activeTab === "terms" && <TermsTab termsDoc={termsDoc} termsHistory={termsHistory} />}
          {activeTab === "audit" && (
            <AuditTab auditLogs={auditLogs} isLoadingLogs={isLoadingLogs} onRefresh={fetchAuditLogs} />
          )}
          {activeTab === "supremacy" && <SupremacyTab />}
          {activeTab === "about" && (
            <AboutTab
              onOpenUpdates={() => {
                onClose?.();
                navigate("/panel-update");
              }}
            />
          )}
        </main>

        <footer className="px-6 py-3.5 border-t border-[var(--border-color)] bg-[var(--card-background)] flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-[var(--accent-primary)] hover:opacity-90 text-white text-xs font-bold cursor-pointer"
          >
            Concluir
          </button>
        </footer>
      </div>
    </div>
  );
}
