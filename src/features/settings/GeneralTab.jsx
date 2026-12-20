import RenderingSettings from "./RenderingSettings.jsx";
import MenuSettings from "./MenuSettings.jsx";
import React from "react";
import { Sun, Moon, Laptop, Check } from "lucide-react";

export default function GeneralTab({
  themeMode,
  setThemeMode,
  isPinned,
  onTogglePin,
  reducedMotion,
  onToggleReducedMotion,
  onOpenWizard,
  onClose,
}) {
  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <h3 className="text-xs font-bold text-[var(--text-primary)] uppercase tracking-wider flex items-center gap-1.5">
          <Sun size={14} className="text-[var(--accent-primary)]" />
          <span>Aparência e Tema</span>
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {[
            { mode: "dark", title: "Escuro (Dark)", icon: Moon, desc: "Visual escuro de alto contraste" },
            { mode: "light", title: "Claro (Light)", icon: Sun, desc: "Interface clara otimizada" },
            { mode: "system", title: "Seguir Windows", icon: Laptop, desc: "Adaptação automática" },
          ].map((item) => {
            const Icon = item.icon;
            const isSelected = themeMode === item.mode;
            return (
              <button
                key={item.mode}
                type="button"
                onClick={() => setThemeMode(item.mode)}
                className={`p-3.5 rounded-2xl border text-left flex items-center justify-between transition-all cursor-pointer ${
                  isSelected
                    ? "bg-[var(--accent-bg-subtle)] border-[var(--accent-primary)] text-[var(--text-primary)]"
                    : "bg-[var(--surface-secondary)] border-[var(--border-color)] hover:border-[var(--accent-primary)]/40"
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <Icon size={16} className={isSelected ? "text-[var(--accent-primary)]" : "text-[var(--text-secondary)]"} />
                  <div>
                    <span className="font-bold text-[var(--text-primary)] block">{item.title}</span>
                    <span className="text-[10px] text-[var(--text-secondary)]">{item.desc}</span>
                  </div>
                </div>
                {isSelected && <Check size={14} className="text-emerald-400" />}
              </button>
            );
          })}
        </div>
      </section>
      <RenderingSettings />
      <MenuSettings />

      <section className="space-y-3 pt-3 border-t border-[var(--border-color)]">
        <h3 className="text-xs font-bold text-[var(--text-primary)] uppercase tracking-wider">
          Interface & Desempenho Visual
        </h3>

        <div className="space-y-2.5">
          <div className="flex items-center justify-between p-3.5 rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border-color)]">
            <div>
              <p className="font-semibold text-[var(--text-primary)]">Fixar barra lateral</p>
              <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                Mantém o menu lateral sempre expandido ao lado do conteúdo.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={isPinned}
              onClick={onTogglePin}
              aria-label="Alternar fixação da barra lateral"
              className={`mono-switch relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer ${
                isPinned ? "bg-[var(--solid)]" : "bg-[var(--border-color)]"
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
                  isPinned
                    ? "translate-x-6 bg-[var(--on-solid)]"
                    : "translate-x-1 bg-[var(--card-background)] border border-[var(--border-color)]"
                }`}
              />
            </button>
          </div>

          <div className="flex items-center justify-between p-3.5 rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border-color)]">
            <div>
              <p className="font-semibold text-[var(--text-primary)]">Reduzir animações</p>
              <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                Desligue para animar a troca de abas mesmo com os efeitos do Windows desativados.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={reducedMotion}
              onClick={onToggleReducedMotion}
              aria-label="Alternar redução de animações"
              className={`mono-switch relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer ${
                reducedMotion ? "bg-[var(--solid)]" : "bg-[var(--border-color)]"
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
                  reducedMotion
                    ? "translate-x-6 bg-[var(--on-solid)]"
                    : "translate-x-1 bg-[var(--card-background)] border border-[var(--border-color)]"
                }`}
              />
            </button>
          </div>
        </div>
      </section>

      {typeof onOpenWizard === "function" && (
        <section className="pt-3 border-t border-[var(--border-color)]">
          <div className="p-4 rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border-color)] flex items-center justify-between gap-3">
            <div>
              <h4 className="font-bold text-[var(--text-primary)]">Assistente de Primeira Inicialização</h4>
              <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                Reabrir as etapas de boas-vindas, termos de uso e diagnóstico inicial.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenWizard();
              }}
              className="px-3.5 py-2 rounded-xl bg-[var(--card-background)] hover:bg-[var(--surface-hover)] border border-[var(--border-color)] text-[var(--text-primary)] text-xs font-semibold cursor-pointer"
            >
              Executar Assistente
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
