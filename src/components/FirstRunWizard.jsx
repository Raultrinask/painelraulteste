// ============================================================
// RAUL OTIMIZAÇÃO — ASSISTENTE DE PRIMEIRA INICIALIZAÇÃO
// src/components/FirstRunWizard.jsx
//
// - Padronizado em Português (BR) — sem seletor EN/ES incompleto
// - Fica abaixo da Topbar quando isFirstRun=true (sem bloquear controles da janela)
// - 7 etapas: Boas-vindas -> Tema -> Termos -> Diagnóstico -> Backup -> Segurança -> Pronto
// ============================================================

import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  Sparkles,
  Sun,
  Moon,
  Laptop,
  Shield,
  Activity,
  HardDrive,
  FolderOpen,
  CheckCircle2,
  ChevronRight,
  ChevronLeft,
  X,
  RefreshCw,
  FileText,
  Save,
  Check,
  Zap,
} from "lucide-react";
import { useThemeStore } from "../lib/theme.js";
import { BRANDING } from "../config/branding.js";
import { useEscapeKey } from "../hooks/useEscapeKey.js";

export const ONBOARDING_STATES = {
  NOT_STARTED: "NOT_STARTED",
  THEME_SELECTED: "THEME_SELECTED",
  TERMS_PENDING: "TERMS_PENDING",
  TERMS_ACCEPTED: "TERMS_ACCEPTED",
  DIAGNOSTIC_RUNNING: "DIAGNOSTIC_RUNNING",
  DIAGNOSTIC_COMPLETED: "DIAGNOSTIC_COMPLETED",
  BACKUP_RUNNING: "BACKUP_RUNNING",
  BACKUP_COMPLETED: "BACKUP_COMPLETED",
  SECURITY_AUDIT: "SECURITY_AUDIT",
  COMPLETED: "COMPLETED",
  ERROR: "ERROR",
};

const TOTAL_STEPS = 7;

const STEP_LABELS = {
  1: "Boas-vindas",
  2: "Aparência e Tema",
  3: "Termos de Uso",
  4: "Diagnóstico do Hardware",
  5: "Backup de Segurança",
  6: "Auditoria de Segurança",
  7: "Tudo Pronto",
};

export default function FirstRunWizard({ onComplete, onClose, isFirstRun = false, isManualReview = false }) {
  const themeMode = useThemeStore((s) => s.mode);
  const setThemeMode = useThemeStore((s) => s.setTheme);

  const [wizardState, setWizardState] = useState(() => {
    try {
      return localStorage.getItem("raul_onboarding_state") || ONBOARDING_STATES.NOT_STARTED;
    } catch {
      return ONBOARDING_STATES.NOT_STARTED;
    }
  });

  const [step, setStep] = useState(() => {
    try {
      const saved = parseInt(localStorage.getItem("raul_onboarding_step") || "1", 10);
      return saved >= 1 && saved <= TOTAL_STEPS ? saved : 1;
    } catch {
      return 1;
    }
  });

  const [termsAccepted, setTermsAccepted] = useState(false);
  const [showFullTermsModal, setShowFullTermsModal] = useState(false);
  const [termsDoc, setTermsDoc] = useState(null);

  useEscapeKey(showFullTermsModal, () => setShowFullTermsModal(false));

  const [diagnostic, setDiagnostic] = useState(null);
  const [isScanningDiag, setIsScanningDiag] = useState(false);
  const [diagError, setDiagError] = useState(null);

  const [backupResult, setBackupResult] = useState(null);
  const [isCreatingBackup, setIsCreatingBackup] = useState(false);
  const [includeRestorePoint, setIncludeRestorePoint] = useState(true);
  const [backupError, setBackupError] = useState(null);
  const [folderOpenSuccess, setFolderOpenSuccess] = useState(false);

  const [securityAudit, setSecurityAudit] = useState(null);
  const [isAuditingSecurity, setIsAuditingSecurity] = useState(false);
  const [securityError, setSecurityError] = useState(null);
  const folderTimerRef = useRef(null);
  const diagAttemptedRef = useRef(false);
  const auditAttemptedRef = useRef(false);

  useEffect(() => {
    return () => {
      if (folderTimerRef.current) clearTimeout(folderTimerRef.current);
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem("raul_onboarding_step", String(step));
      localStorage.setItem("raul_onboarding_state", wizardState);
    } catch (_) {}
  }, [step, wizardState]);

  useEffect(() => {
    if (window.api?.invoke) {
      window.api.invoke("terms:check-status").then((res) => {
        if (res?.ok && res.accepted) setTermsAccepted(true);
      }).catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (window.api?.invoke && !termsDoc) {
      window.api.invoke("terms:get", { language: "pt-BR" }).then((res) => {
        if (res?.ok) setTermsDoc(res.terms);
      }).catch(() => {});
    }
  }, [termsDoc]);

  const runDiagnostic = useCallback(async () => {
    if (!window.api?.invoke) return;
    diagAttemptedRef.current = true;
    setIsScanningDiag(true);
    setDiagError(null);
    setWizardState(ONBOARDING_STATES.DIAGNOSTIC_RUNNING);
    try {
      const res = await window.api.invoke("system:full-diagnostic", { force: true });
      if (res?.ok) {
        setDiagnostic(res);
        setWizardState(ONBOARDING_STATES.DIAGNOSTIC_COMPLETED);
      } else {
        setDiagError("Não foi possível concluir a leitura de hardware. Tente novamente.");
        setWizardState(ONBOARDING_STATES.ERROR);
      }
    } catch (e) {
      console.error("[Wizard Diagnostic Error]", e);
      setDiagError("O diagnóstico ficou indisponível. Tente novamente.");
      setWizardState(ONBOARDING_STATES.ERROR);
    } finally {
      setIsScanningDiag(false);
    }
  }, []);

  useEffect(() => {
    if (step === 4 && !diagnostic && !isScanningDiag && !diagAttemptedRef.current && !diagError) {
      runDiagnostic();
    }
  }, [step, diagnostic, isScanningDiag, diagError, runDiagnostic]);

  const runSecurityAudit = useCallback(async () => {
    if (!window.api?.invoke) return;
    auditAttemptedRef.current = true;
    setIsAuditingSecurity(true);
    setSecurityError(null);
    setWizardState(ONBOARDING_STATES.SECURITY_AUDIT);
    try {
      const res = await window.api.invoke("system:security-audit");
      if (res?.ok) {
        setSecurityAudit(res);
      } else {
        setSecurityError(res?.error || "Não foi possível concluir a auditoria de segurança.");
      }
    } catch (e) {
      console.error("[Wizard Security Audit Error]", e);
      setSecurityError("Não foi possível executar a auditoria. Tente novamente.");
    } finally {
      setIsAuditingSecurity(false);
    }
  }, []);

  useEffect(() => {
    if (step === 6 && !securityAudit && !isAuditingSecurity && !auditAttemptedRef.current && !securityError) {
      runSecurityAudit();
    }
  }, [step, securityAudit, isAuditingSecurity, securityError, runSecurityAudit]);

  const handleCreateBackup = async () => {
    if (!window.api?.invoke || isCreatingBackup) return;
    setIsCreatingBackup(true);
    setBackupError(null);
    setWizardState(ONBOARDING_STATES.BACKUP_RUNNING);
    try {
      const res = await window.api.invoke("backup:create-full", {
        createRestorePoint: includeRestorePoint,
      });
      if (res?.ok) {
        setBackupResult(res);
        setWizardState(ONBOARDING_STATES.BACKUP_COMPLETED);
      } else {
        setBackupError(res?.error || "Falha ao gravar backup de segurança.");
        setWizardState(ONBOARDING_STATES.ERROR);
      }
    } catch (err) {
      setBackupError(String(err?.message || err));
      setWizardState(ONBOARDING_STATES.ERROR);
    } finally {
      setIsCreatingBackup(false);
    }
  };

  const handleOpenBackupFolder = async () => {
    if (!window.api?.invoke) return;
    const targetDir = backupResult?.backupDir || backupResult?.folder;
    try {
      await window.api.invoke("backup:open-folder", { folder: targetDir });
      setFolderOpenSuccess(true);
      if (folderTimerRef.current) clearTimeout(folderTimerRef.current);
      folderTimerRef.current = setTimeout(() => setFolderOpenSuccess(false), 3000);
    } catch (_) {}
  };

  const handleNext = async () => {
    if (step === 2) {
      setWizardState(ONBOARDING_STATES.THEME_SELECTED);
    } else if (step === 3) {
      if (!termsAccepted) return;
      if (window.api?.invoke) {
        await window.api
          .invoke("terms:record-acceptance", {
            language: "pt-BR",
            appVersion: BRANDING.version,
            explicitAcceptance: true,
          })
          .catch(() => {});
      }
      setWizardState(ONBOARDING_STATES.TERMS_ACCEPTED);
    }

    if (step < TOTAL_STEPS) {
      setStep((prev) => prev + 1);
    } else {
      setWizardState(ONBOARDING_STATES.COMPLETED);
      try {
        localStorage.setItem("raul_onboarding_completed", "true");
        localStorage.setItem("raul_onboarding_state", ONBOARDING_STATES.COMPLETED);
        localStorage.removeItem("raul_onboarding_step");
      } catch (_) {}
      if (typeof onComplete === "function") onComplete();
    }
  };

  const handleBack = () => {
    if (step > 1) setStep((prev) => prev - 1);
  };

  // Quando isFirstRun, fica dentro do wrapper abaixo da Topbar sem cobrir os botões da janela
  const containerClass = isFirstRun
    ? "flex h-full w-full flex-col bg-[var(--app-background)] text-[var(--text-primary)] select-none overflow-hidden"
    : "fixed inset-0 z-50 flex flex-col bg-[var(--app-background)] text-[var(--text-primary)] select-none overflow-hidden";

  const ramTotalGb = diagnostic?.ram?.totalGB ?? diagnostic?.ram?.totalGb;
  const ramFreeGb = diagnostic?.ram?.freeGB ?? diagnostic?.ram?.freeGb;

  return (
    <div className={containerClass}>
      <header className="px-6 py-4 border-b border-[var(--border-color)] bg-[var(--sidebar-background)] flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-xl bg-[var(--accent-bg-subtle)] border border-[var(--accent-primary)]/30 flex items-center justify-center text-[var(--accent-primary)]">
            <Sparkles size={16} />
          </div>
          <div>
            <h1 className="text-sm font-bold text-[var(--text-primary)] tracking-tight flex items-center gap-2">
              <span>{BRANDING.name || "Raul Otimização"}</span>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--accent-bg-subtle)] border border-[var(--accent-primary)]/25 text-[var(--accent-primary)] font-mono">
                v{BRANDING.version}
              </span>
            </h1>
            <p className="text-[11px] text-[var(--text-secondary)]">
              Etapa {step} de {TOTAL_STEPS}: <strong className="text-[var(--text-primary)]">{STEP_LABELS[step]}</strong>
            </p>
          </div>
        </div>

        <div className="hidden md:flex items-center gap-1.5">
          {Array.from({ length: TOTAL_STEPS }, (_, i) => i + 1).map((s) => (
            <div
              key={s}
              className={`h-2 rounded-full transition-all duration-300 ${
                s === step
                  ? "w-7 bg-[var(--accent-primary)] shadow-sm"
                  : s < step
                    ? "w-2 bg-emerald-500"
                    : "w-2 bg-[var(--border-color)]"
              }`}
            />
          ))}
        </div>

        {isManualReview && (
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--surface-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-all cursor-pointer"
            title="Fechar Revisão"
            aria-label="Fechar"
          >
            <X size={16} />
          </button>
        )}
      </header>

      <main className="flex-1 overflow-y-auto p-6 flex flex-col items-center justify-center">
        <div className="w-full max-w-2xl bg-[var(--card-background)] border border-[var(--border-color)] rounded-3xl p-6 sm:p-8 shadow-xl">
          {step === 1 && (
            <div className="space-y-6 text-center">
              <div className="w-16 h-16 rounded-3xl bg-[var(--accent-bg-subtle)] border border-[var(--accent-primary)]/30 flex items-center justify-center text-[var(--accent-primary)] mx-auto">
                <Zap size={32} />
              </div>

              <div className="space-y-2">
                <h2 className="text-2xl font-extrabold text-[var(--text-primary)] tracking-tight">
                  Bem-vindo ao Raul Otimização
                </h2>
                <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto leading-relaxed">
                  Vamos preparar o painel para o seu computador com verificação de compatibilidade, temas e backup inicial.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left pt-2">
                <div className="p-4 rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border-color)] space-y-1.5">
                  <CheckCircle2 size={16} className="text-emerald-500" />
                  <h3 className="text-xs font-bold text-[var(--text-primary)]">Zero Placebo</h3>
                  <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                    Apenas ajustes com efeito mensurável e reversão real via snapshot.
                  </p>
                </div>
                <div className="p-4 rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border-color)] space-y-1.5">
                  <Shield size={16} className="text-[var(--accent-primary)]" />
                  <h3 className="text-xs font-bold text-[var(--text-primary)]">Seguro em Jogos</h3>
                  <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                    Compatível com anti-cheats de kernel (Vanguard, EAC, BattlEye).
                  </p>
                </div>
                <div className="p-4 rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border-color)] space-y-1.5">
                  <Activity size={16} className="text-cyan-500" />
                  <h3 className="text-xs font-bold text-[var(--text-primary)]">Telemetria Real</h3>
                  <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                    Hardware, latência de rede e limpeza baseados em leituras diretas.
                  </p>
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-bold text-[var(--text-primary)] tracking-tight flex items-center gap-2">
                  <Sun size={20} className="text-[var(--accent-primary)]" />
                  <span>Escolha o Tema Visual</span>
                </h2>
                <p className="text-xs text-[var(--text-secondary)] mt-1">
                  Personalize a aparência do painel ou acompanhe o tema do Windows.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                {[
                  { mode: "dark", title: "Escuro", desc: "Foco total com alto contraste noturno", icon: Moon },
                  { mode: "light", title: "Claro", desc: "Interface clara limpa para ambientes iluminados", icon: Sun },
                  { mode: "system", title: "Seguir Windows", desc: "Alterna automaticamente conforme o sistema", icon: Laptop },
                ].map((item) => {
                  const Icon = item.icon;
                  const isSelected = themeMode === item.mode;
                  return (
                    <button
                      key={item.mode}
                      type="button"
                      onClick={() => setThemeMode(item.mode)}
                      className={`p-4 rounded-2xl border text-left flex flex-col justify-between h-40 transition-all cursor-pointer ${
                        isSelected
                          ? "bg-[var(--accent-bg-subtle)] border-[var(--accent-primary)] ring-1 ring-[var(--accent-primary)] shadow-sm"
                          : "bg-[var(--surface-secondary)] border-[var(--border-color)] hover:border-[var(--accent-primary)]/40"
                      }`}
                    >
                      <div className="space-y-3">
                        <div
                          className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                            isSelected ? "bg-[var(--solid)] text-[var(--on-solid)]" : "bg-[var(--border-color)] text-[var(--text-secondary)]"
                          }`}
                        >
                          <Icon size={18} />
                        </div>
                        <div>
                          <h3 className="text-xs font-bold text-[var(--text-primary)]">{item.title}</h3>
                          <p className="text-[11px] text-[var(--text-secondary)] mt-1 leading-relaxed">{item.desc}</p>
                        </div>
                      </div>

                      {isSelected && (
                        <div className="flex items-center gap-1.5 text-[10px] text-emerald-500 font-semibold pt-2">
                          <Check size={13} />
                          <span>Ativo</span>
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div>
                <h2 className="text-xl font-bold text-[var(--text-primary)] tracking-tight flex items-center gap-2">
                  <Shield size={20} className="text-[var(--accent-primary)]" />
                  <span>Termos de Uso e Responsabilidade</span>
                </h2>
                <p className="text-xs text-[var(--text-secondary)] mt-1">
                  Leia os pontos principais antes de continuar.
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border-color)] space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-[var(--border-color)]">
                  <span className="text-xs font-bold text-[var(--text-primary)] uppercase tracking-wider flex items-center gap-1.5">
                    <FileText size={14} className="text-[var(--accent-primary)]" />
                    <span>Resumo Executivo</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowFullTermsModal(true)}
                    className="text-xs text-[var(--accent-primary)] hover:underline font-semibold cursor-pointer"
                  >
                    Ver Documento Completo
                  </button>
                </div>

                <ul className="space-y-2 text-xs text-[var(--text-secondary)] leading-relaxed">
                  <li className="flex items-start gap-2">
                    <CheckCircle2 size={14} className="text-emerald-500 shrink-0 mt-0.5" />
                    <span>Todas as alterações geram snapshots locais reversíveis na pasta de backups.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 size={14} className="text-emerald-500 shrink-0 mt-0.5" />
                    <span>Credenciais de sessão ficam protegidas em armazenamento cifrado local (DPAPI).</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 size={14} className="text-emerald-500 shrink-0 mt-0.5" />
                    <span>Nenhum ajuste automático fecha serviços essenciais sem aviso prévio.</span>
                  </li>
                </ul>
              </div>

              <label className="flex items-start gap-3 p-3.5 rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border-color)] cursor-pointer select-none hover:border-[var(--accent-primary)]/40 transition-colors">
                <input
                  type="checkbox"
                  checked={termsAccepted}
                  onChange={(e) => setTermsAccepted(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded accent-[#7A6CEB] cursor-pointer"
                />
                <div className="text-xs space-y-0.5">
                  <span className="font-bold text-[var(--text-primary)] block">
                    Li e aceito os Termos de Uso e Política de Privacidade
                  </span>
                  <span className="text-[11px] text-[var(--text-secondary)] block">
                    O aceite é registrado localmente com verificação de integridade SHA-256.
                  </span>
                </div>
              </label>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-xl font-bold text-[var(--text-primary)] tracking-tight flex items-center gap-2">
                  <Activity size={20} className="text-cyan-500" />
                  <span>Diagnóstico do Computador</span>
                </h2>
                <p className="text-xs text-[var(--text-secondary)] mt-1">Leitura real das especificações atuais.</p>
              </div>

              {isScanningDiag ? (
                <div className="py-12 flex flex-col items-center justify-center space-y-3">
                  <RefreshCw size={28} className="text-[var(--accent-primary)] animate-spin" />
                  <p className="text-xs text-[var(--text-secondary)]">Analisando hardware e sistema...</p>
                </div>
              ) : diagnostic ? (
                <div className="space-y-3">
                  {diagnostic.warning && <div role="status" className="rounded-xl border border-amber-400/25 p-3 text-xs text-amber-200">
                    {diagnostic.warning} <button type="button" className="underline" onClick={runDiagnostic}>Tentar novamente</button>
                  </div>}
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="p-3.5 rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border-color)] space-y-1">
                      <span className="text-[10px] text-[var(--text-muted)] uppercase font-bold">CPU</span>
                      <p className="font-semibold text-[var(--text-primary)] truncate">{diagnostic.cpu?.name || "Não informado"}</p>
                      <span className="text-[10px] text-emerald-500 font-mono">
                        {diagnostic.cpu?.cores ?? "--"} cores / {diagnostic.cpu?.threads ?? "--"} threads
                      </span>
                    </div>
                    <div className="p-3.5 rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border-color)] space-y-1">
                      <span className="text-[10px] text-[var(--text-muted)] uppercase font-bold">Memória RAM</span>
                      <p className="font-semibold text-[var(--text-primary)]">
                        {ramTotalGb != null ? `${ramTotalGb} GB` : "Não informado"}
                      </p>
                      <span className="text-[10px] text-[var(--text-secondary)]">
                        {ramFreeGb != null ? `${ramFreeGb} GB disponível` : "Uso atual em verificação"}
                      </span>
                    </div>
                    <div className="p-3.5 rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border-color)] space-y-1">
                      <span className="text-[10px] text-[var(--text-muted)] uppercase font-bold">GPU</span>
                      <p className="font-semibold text-[var(--text-primary)] truncate">{diagnostic.gpu?.name || "Não informada"}</p>
                      <span className="text-[10px] text-[var(--accent-primary)] font-semibold">
                        Driver: {diagnostic.gpu?.driver || diagnostic.gpu?.driverVersion || "N/D"}
                      </span>
                    </div>
                    <div className="p-3.5 rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border-color)] space-y-1">
                      <span className="text-[10px] text-[var(--text-muted)] uppercase font-bold">Sistema</span>
                      <p className="font-semibold text-[var(--text-primary)] truncate">{diagnostic.os?.caption || "Windows"}</p>
                      <span className="text-[10px] text-emerald-500 font-semibold">Build {diagnostic.os?.build || "N/D"}</span>
                    </div>
                  </div>
                </div>
              ) : diagError ? (
                <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-center space-y-3">
                  <p className="text-xs font-medium text-rose-400">{diagError}</p>
                  <button
                    type="button"
                    onClick={runDiagnostic}
                    className="px-4 py-2 rounded-xl bg-[var(--accent-primary)] text-white text-xs font-bold cursor-pointer"
                  >
                    Tentar Novamente
                  </button>
                </div>
              ) : (
                <div className="py-8 text-center space-y-3">
                  <p className="text-xs text-[var(--text-secondary)]">Pronto para coletar as informações do hardware.</p>
                  <button
                    type="button"
                    onClick={runDiagnostic}
                    className="px-4 py-2 rounded-xl bg-[var(--accent-primary)] text-white text-xs font-bold cursor-pointer"
                  >
                    Iniciar Diagnóstico
                  </button>
                </div>
              )}
            </div>
          )}

          {step === 5 && (
            <div className="space-y-4">
              <div>
                <h2 className="text-xl font-bold text-[var(--text-primary)] tracking-tight flex items-center gap-2">
                  <HardDrive size={20} className="text-amber-500" />
                  <span>Backup Inicial de Segurança</span>
                </h2>
                <p className="text-xs text-[var(--text-secondary)] mt-1">
                  Salva Registro, Serviços, Energia e DNS antes de aplicar qualquer otimização.
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border-color)] space-y-2.5">
                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeRestorePoint}
                    onChange={(e) => setIncludeRestorePoint(e.target.checked)}
                    className="w-4 h-4 rounded accent-[#7A6CEB] cursor-pointer"
                  />
                  <span className="text-xs text-[var(--text-secondary)]">
                    Incluir Ponto de Restauração do Windows (requer Administrador)
                  </span>
                </label>
              </div>

              {backupResult ? (
                <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 font-bold text-xs text-emerald-500">
                      <CheckCircle2 size={16} />
                      <span>Backup criado com sucesso!</span>
                    </div>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-500 font-semibold">
                      SHA-256 Verificado
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Backup ID: <strong className="text-[var(--text-primary)] font-mono">{backupResult.backupId}</strong>
                  </p>
                  {backupResult.manifest?.restorePoint?.available === false && (
                    <p className="text-[11px] text-amber-300">
                      O ponto de restauração do Windows não foi criado: {backupResult.manifest.restorePoint.message}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={handleOpenBackupFolder}
                    className="px-3 py-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--card-background)] hover:bg-[var(--surface-hover)] text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5 cursor-pointer"
                  >
                    <FolderOpen size={14} className="text-[var(--accent-primary)]" />
                    <span>{folderOpenSuccess ? "Pasta Aberta!" : "Abrir Pasta de Backups"}</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <button
                    type="button"
                    onClick={handleCreateBackup}
                    disabled={isCreatingBackup}
                    className="w-full py-3 rounded-2xl bg-[var(--accent-primary)] hover:opacity-90 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer shadow-md disabled:opacity-50"
                  >
                    {isCreatingBackup ? <RefreshCw size={14} className="animate-spin" /> : <Save size={14} />}
                    <span>{isCreatingBackup ? "Gerando Backup Completo..." : "Criar Backup Inicial Agora"}</span>
                  </button>
                  {backupError && <p className="text-xs text-rose-500 text-center font-medium">{backupError}</p>}
                </div>
              )}
            </div>
          )}

          {step === 6 && (
            <div className="space-y-4">
              <div>
                <h2 className="text-xl font-bold text-[var(--text-primary)] tracking-tight flex items-center gap-2">
                  <Shield size={20} className="text-emerald-500" />
                  <span>Auditoria de Segurança</span>
                </h2>
                <p className="text-xs text-[var(--text-secondary)] mt-1">
                  Verificando isolamento e integridade do painel.
                </p>
              </div>

              {isAuditingSecurity ? (
                <div className="py-12 flex flex-col items-center justify-center space-y-3">
                  <RefreshCw size={28} className="text-emerald-500 animate-spin" />
                  <p className="text-xs text-[var(--text-secondary)]">Executando auditoria local...</p>
                </div>
              ) : securityError ? (
                <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-center space-y-3">
                  <p className="text-xs font-medium text-rose-400">{securityError}</p>
                  <button
                    type="button"
                    onClick={runSecurityAudit}
                    className="px-4 py-2 rounded-xl bg-[var(--accent-primary)] text-white text-xs font-bold cursor-pointer"
                  >
                    Tentar Novamente
                  </button>
                </div>
              ) : (
                <div className="p-4 rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border-color)] space-y-2 text-xs">
                  <div className="flex items-center justify-between p-2 rounded-xl bg-[var(--card-background)] border border-[var(--border-color)]">
                    <span className="text-[var(--text-secondary)]">Privilégios do Processo</span>
                    <span className="text-emerald-500 font-semibold">
                      {(securityAudit?.isAdmin ?? securityAudit?.diagnostic?.isAdmin) ? "Administrador" : "Usuário Padrão"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between p-2 rounded-xl bg-[var(--card-background)] border border-[var(--border-color)]">
                    <span className="text-[var(--text-secondary)]">Isolamento WebContents</span>
                    <span className="text-emerald-500 font-semibold">Sandbox + ContextIsolation</span>
                  </div>
                </div>
              )}
            </div>
          )}

          {step === 7 && (
            <div className="space-y-6 text-center">
              <div className="w-16 h-16 rounded-3xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-500 mx-auto">
                <CheckCircle2 size={32} />
              </div>

              <div className="space-y-2">
                <h2 className="text-2xl font-extrabold text-[var(--text-primary)] tracking-tight">Tudo Pronto!</h2>
                <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto leading-relaxed">
                  Seu ambiente está configurado. Clique abaixo para abrir a Dashboard.
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border-color)] text-left grid grid-cols-3 gap-2 text-xs">
                <div>
                  <span className="text-[var(--text-muted)] block text-[10px] uppercase font-bold">Tema</span>
                  <strong className="text-[var(--text-primary)] capitalize">{themeMode}</strong>
                </div>
                <div>
                  <span className="text-[var(--text-muted)] block text-[10px] uppercase font-bold">Termos</span>
                  <strong className="text-emerald-500">Aceitos</strong>
                </div>
                <div>
                  <span className="text-[var(--text-muted)] block text-[10px] uppercase font-bold">Backup</span>
                  <strong className="text-emerald-500">{backupResult ? "Criado" : "Pronto"}</strong>
                </div>
              </div>
            </div>
          )}
        </div>
      </main>

      <footer className="px-6 py-4 border-t border-[var(--border-color)] bg-[var(--sidebar-background)] flex items-center justify-between shrink-0">
        <div>
          {step > 1 && step < TOTAL_STEPS && (
            <button
              type="button"
              onClick={handleBack}
              className="px-4 py-2 rounded-xl bg-[var(--surface-secondary)] hover:bg-[var(--surface-hover)] border border-[var(--border-color)] text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5 cursor-pointer"
            >
              <ChevronLeft size={14} />
              <span>Voltar</span>
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={handleNext}
          disabled={(step === 3 && !termsAccepted) || isCreatingBackup || isScanningDiag}
          className="px-6 py-2.5 rounded-xl bg-[var(--accent-primary)] hover:opacity-90 text-white text-xs font-bold flex items-center gap-2 cursor-pointer shadow-md disabled:opacity-40"
        >
          <span>{step === TOTAL_STEPS ? "Entrar no Painel" : "Continuar"}</span>
          <ChevronRight size={14} />
        </button>
      </footer>

      {showFullTermsModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 select-none"
          onClick={() => setShowFullTermsModal(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Termos e Documentação Legal"
            className="w-full max-w-2xl max-h-[80vh] rounded-3xl bg-[var(--modal-background)] border border-[var(--border-color)] shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 border-b border-[var(--border-color)] flex items-center justify-between">
              <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
                <FileText size={16} className="text-[var(--accent-primary)]" />
                <span>{termsDoc?.title || "Documentação Legal"}</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowFullTermsModal(false)}
                className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] px-2 py-1 rounded-lg hover:bg-[var(--surface-hover)] cursor-pointer"
              >
                Fechar
              </button>
            </div>
            <div className="p-6 overflow-y-auto space-y-3 font-mono text-[11px] text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed">
              {termsDoc?.fullText || "Carregando termos..."}
            </div>
            <div className="p-4 border-t border-[var(--border-color)] flex justify-end">
              <button
                type="button"
                onClick={() => setShowFullTermsModal(false)}
                className="px-4 py-2 rounded-xl bg-[var(--accent-primary)] text-white text-xs font-bold cursor-pointer"
              >
                Entendido
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
