import React, {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { usePageActive } from "../lib/pageActive.js";
import TabLoading from "../components/TabLoading.jsx";
import VirtualList from "../components/VirtualList.jsx";

/* =========================================================
   CATEGORIAS
   ========================================================= */

const CATEGORIES = [
  {
    id: "startup",
    name: "Inicialização",
    desc: "Programas encontrados nas fontes de inicialização",
    icon: "zap",
  },
  {
    id: "security",
    name: "Segurança",
    desc: "UAC, Defender, Firewall e Secure Boot",
    icon: "shield",
  },
  {
    id: "performance",
    name: "Performance",
    desc: "Espaço livre, energia e processos pesados",
    icon: "wrench",
  },
];

/* =========================================================
   STATUS
   ========================================================= */

const STATUS_META = {
  idle: {
    label: "Aguardando",
    className: "text-steel-500",
    icon: "•",
  },

  scanning: {
    label: "Analisando...",
    className: "text-accent-300",
    icon: "●",
  },

  running: {
    label: "Executando...",
    className: "text-accent-300",
    icon: "●",
  },

  done: {
    label: "Concluído",
    className: "text-emerald-400",
    icon: "✓",
  },

  error: {
    label: "Erro",
    className: "text-rose-400",
    icon: "✕",
  },

  cancelled: {
    label: "Cancelado",
    className: "text-amber-300",
    icon: "!",
  },
};

/* =========================================================
   ICON
   ========================================================= */

function Icon({ name, size = 18, className = "" }) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": true,
    className,
  };

  if (name === "database") {
    return (
      <svg {...common}>
        <ellipse cx="12" cy="5" rx="8" ry="3" />
        <path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5" />
        <path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" />
      </svg>
    );
  }

  if (name === "search") {
    return (
      <svg {...common}>
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-4-4" />
      </svg>
    );
  }

  if (name === "check") {
    return (
      <svg {...common}>
        <path d="m5 12 4 4L19 6" />
      </svg>
    );
  }

  if (name === "x") {
    return (
      <svg {...common}>
        <path d="M18 6 6 18" />
        <path d="m6 6 12 12" />
      </svg>
    );
  }

  if (name === "alert") {
    return (
      <svg {...common}>
        <path d="M12 3 2 20h20L12 3Z" />
        <path d="M12 10v4" />
        <path d="M12 17.5h.01" />
      </svg>
    );
  }

  if (name === "wrench") {
    return (
      <svg {...common}>
        <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
      </svg>
    );
  }

  if (name === "shield") {
    return (
      <svg {...common}>
        <path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3Z" />
        <path d="m9 12 2 2 4-4" />
      </svg>
    );
  }

  if (name === "zap") {
    return (
      <svg {...common}>
        <path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z" />
      </svg>
    );
  }

  if (name === "save") {
    return (
      <svg {...common}>
        <path d="M5 3h12l2 2v16H5z" />
        <path d="M8 3v6h8V3" />
        <path d="M8 21v-7h8v7" />
      </svg>
    );
  }

  if (name === "refresh") {
    return (
      <svg {...common}>
        <path d="M20 11a8.1 8.1 0 0 0-14.8-4L3 9" />
        <path d="M3 4v5h5" />
        <path d="M4 13a8.1 8.1 0 0 0 14.8 4L21 15" />
        <path d="M21 20v-5h-5" />
      </svg>
    );
  }

  if (name === "trash") {
    return (
      <svg {...common}>
        <path d="M4 7h16" />
        <path d="M10 11v6" />
        <path d="M14 11v6" />
        <path d="M5 7l1 14h12l1-14" />
        <path d="M9 7V4h6v3" />
      </svg>
    );
  }

  if (name === "info") {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 10v6" />
        <path d="M12 7h.01" />
      </svg>
    );
  }

  return null;
}

/* =========================================================
   HELPERS
   ========================================================= */

function formatValue(value) {
  if (
    value === null ||
    value === undefined ||
    value === ""
  ) {
    return "Indisponível";
  }

  return String(value);
}

function getRiskClass(risk) {
  const value = String(risk || "").toLowerCase();

  if (value === "alto") {
    return "chip-high";
  }

  if (value === "medio" || value === "médio") {
    return "chip-med";
  }

  return "chip-low";
}

/* =========================================================
   MAIN
   ========================================================= */

export default function RegistrySystem() {
  const pageActive = usePageActive();
  const [scanning, setScanning] = useState(false);

  const [stages, setStages] = useState({});

  const [results, setResults] = useState(null);

  const [selected, setSelected] = useState(
    () => new Set()
  );

  const [expanded, setExpanded] = useState(
    "registry"
  );

  const [error, setError] = useState(null);

  const [message, setMessage] = useState(null);

  const [log, setLog] = useState([]);

  const [backupFile, setBackupFile] =
    useState(null);

  const [confirmingIssues, setConfirmingIssues] =
    useState(null);

  const [confirmingRestore, setConfirmingRestore] =
    useState(false);

  const [search, setSearch] = useState("");

  const [fixing, setFixing] = useState(false);

  /* =======================================================
     PROGRESS EVENT
     ======================================================= */

  useEffect(() => {
    if (
      !window.api ||
      typeof window.api.on !== "function"
    ) {
      return undefined;
    }

    const off = window.api.on(
      "registry:progress",
      (event) => {
        if (!event) {
          return;
        }

        if (event.phase === "stage") {
          setStages((current) => ({
            ...current,
            [event.category]:
              event.status,
          }));

          if (event.status === "error") {
            setError(
              event.error ||
                `Falha em ${event.category}`
            );
          }
        }

        /*
         * Não encerramos o scan apenas pelo evento "done".
         * O invoke principal continua sendo a autoridade do fluxo.
         */
      }
    );

    return () => {
      if (typeof off === "function") {
        off();
      }
    };
  }, []);

  /* =======================================================
     SCAN
     ======================================================= */

  const scan = useCallback(async () => {
    if (
      !window.api ||
      typeof window.api.invoke !== "function"
    ) {
      setError(
        "API do Electron indisponível."
      );
      return;
    }

    if (scanning) {
      return;
    }

    setScanning(true);
    setResults(null);
    setSelected(new Set());
    setError(null);
    setMessage(null);
    setLog([]);
    setSearch("");

    setStages(
      Object.fromEntries(
        CATEGORIES.map((category) => [
          category.id,
          "scanning",
        ])
      )
    );

    try {
      const response =
        await window.api.invoke(
          "registry:scan"
        );

      if (response?.cancelled) {
        setMessage({
          type: "info",
          text: "Scan cancelado pelo usuário.",
        });

        setStages(
          Object.fromEntries(
            CATEGORIES.map((category) => [
              category.id,
              "cancelled",
            ])
          )
        );

        return;
      }

      if (!response?.ok) {
        throw new Error(
          response?.error ||
            "Falha no diagnóstico."
        );
      }

      setResults(response);

      setLog(
        Array.isArray(response.log)
          ? response.log
          : []
      );

      setStages(
        Object.fromEntries(
          CATEGORIES.map((category) => [
            category.id,
            "done",
          ])
        )
      );
    } catch (scanError) {
      setError(
        scanError?.message ||
          String(scanError)
      );

      setStages(
        Object.fromEntries(
          CATEGORIES.map((category) => [
            category.id,
            "error",
          ])
        )
      );
    } finally {
      setScanning(false);
    }
  }, [scanning]);

  /* =======================================================
     CANCELAR SCAN
     ======================================================= */

  const cancelScan = useCallback(async () => {
    if (
      !window.api ||
      typeof window.api.invoke !== "function"
    ) {
      return;
    }

    try {
      await window.api.invoke(
        "registry:cancel"
      );
    } catch (cancelError) {
      setError(
        cancelError?.message ||
          String(cancelError)
      );
    }
  }, []);

  /* =======================================================
     BACKUP
     ======================================================= */

  const createBackup = useCallback(async () => {
    if (
      !window.api ||
      typeof window.api.invoke !== "function"
    ) {
      setError(
        "API do Electron indisponível."
      );
      return;
    }

    setMessage(null);
    setError(null);

    try {
      const response =
        await window.api.invoke(
          "registry:backup"
        );

      if (!response?.ok) {
        throw new Error(
          response?.error ||
            "Não foi possível criar o backup."
        );
      }

      if (response.manifest) {
        setBackupFile(
          response.manifest
        );
      }

      setMessage({
        type: "success",
        text:
          response.message ||
          "Backup do Registro criado com sucesso.",
      });
    } catch (backupError) {
      setMessage({
        type: "error",
        text:
          backupError?.message ||
          String(backupError),
      });
    }
  }, []);

  /* =======================================================
     RESTORE
     ======================================================= */

  const requestRestore = useCallback(() => {
    if (!backupFile) {
      return;
    }

    setConfirmingRestore(true);
  }, [backupFile]);

  const restoreLatestBackup =
    useCallback(async () => {
      if (
        !backupFile ||
        !window.api ||
        typeof window.api.invoke !==
          "function"
      ) {
        return;
      }

      setConfirmingRestore(false);
      setMessage(null);
      setError(null);

      try {
        const response =
          await window.api.invoke(
            "registry:restore",
            { backupFile }
          );

        if (!response?.ok) {
          throw new Error(
            response?.error ||
              "Não foi possível restaurar o backup."
          );
        }

        setMessage({
          type: "success",
          text:
            response.message ||
            "Backup do Registro restaurado com sucesso.",
        });
      } catch (restoreError) {
        setMessage({
          type: "error",
          text:
            restoreError?.message ||
            String(restoreError),
        });
      }
    }, [backupFile]);

  /* =======================================================
     ISSUES
     ======================================================= */

  const allIssues = useMemo(() => {
    const issues = [];

    for (const category of CATEGORIES) {
      const items =
        results?.byCategory?.[
          category.id
        ]?.items || [];

      items.forEach((issue, index) => {
        if (!issue) {
          return;
        }

        /*
         * Chave visual independente do issue.id.
         *
         * Isso evita "same key" caso o backend entregue
         * dois problemas com o mesmo ID.
         */
        const uiKey = [
          category.id,
          issue.id ||
            issue.path ||
            issue.title ||
            "issue",
          index,
        ].join(":");

        issues.push({
          ...issue,
          uiKey,
          categoryId: category.id,
          categoryName: category.name,
        });
      });
    }

    return issues;
  }, [results]);

  /* =======================================================
     SEARCH
     ======================================================= */

  const filteredIssues = useMemo(() => {
    const query = search
      .trim()
      .toLowerCase();

    if (!query) {
      return allIssues;
    }

    return allIssues.filter((issue) => {
      const content = [
        issue.title,
        issue.reason,
        issue.path,
        issue.publisher,
        issue.source,
        issue.recommendation,
        issue.categoryName,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      return content.includes(query);
    });
  }, [allIssues, search]);

  const fixableIssues = useMemo(
    () =>
      allIssues.filter(
        (issue) => issue.fixable === true
      ),
    [allIssues]
  );

  const filteredFixableIssues = useMemo(
    () =>
      filteredIssues.filter(
        (issue) => issue.fixable === true
      ),
    [filteredIssues]
  );

  const selectedIssues = useMemo(
    () =>
      allIssues.filter((issue) =>
        selected.has(issue.uiKey)
      ),
    [allIssues, selected]
  );

  const selectedCount = selectedIssues.length;

  const securityInfo =
    results?.byCategory?.security?.info ||
    {};

  const performanceInfo =
    results?.byCategory?.performance?.info ||
    {};

  /* =======================================================
     SELEÇÃO
     ======================================================= */

  const toggle = useCallback((issue) => {
    if (!issue?.fixable) {
      return;
    }

    setSelected((current) => {
      return current.has(issue.uiKey)
        ? new Set()
        : new Set([issue.uiKey]);
    });
  }, []);

  const clearSelection = useCallback(() => {
    setSelected(new Set());
  }, []);

  /* =======================================================
     FIX
     ======================================================= */

  const fixSelected = useCallback(() => {
    const issues = allIssues.filter(
      (issue) =>
        issue.fixable === true &&
        selected.has(issue.uiKey)
    );

    if (!issues.length) {
      setMessage({
        type: "info",
        text: "Nenhum item corrigível foi selecionado.",
      });

      return;
    }

    setConfirmingIssues(issues);
  }, [allIssues, selected]);

  const applySelectedFixes =
    useCallback(async () => {
      const issues = confirmingIssues || [];

      setConfirmingIssues(null);

      if (!issues.length) {
        return;
      }

      if (
        !window.api ||
        typeof window.api.invoke !==
          "function"
      ) {
        setError(
          "API do Electron indisponível."
        );
        return;
      }

      setFixing(true);
      setMessage(null);
      setError(null);

      try {
        const response =
          await window.api.invoke(
            "registry:fix",
            {
              issues,
            }
          );

        if (Array.isArray(response?.results)) {
          setLog((current) => [
            ...current,
            ...response.results,
          ]);
        }

        if (!response?.ok) {
          throw new Error(
            response?.message ||
              response?.error ||
              "Nenhuma alteração segura foi aplicada."
          );
        }

        setMessage({
          type: "success",
          text:
            response.message ||
            "Alterações aplicadas com sucesso.",
        });

        const generatedBackup =
          response.results?.find(
            (item) => item?.backupFile
          )?.backupFile;

        if (generatedBackup) {
          setBackupFile(
            generatedBackup
          );
        }

        setSelected(new Set());

        /*
         * Atualiza o diagnóstico após a correção.
         */
        await scan();
      } catch (fixError) {
        setMessage({
          type: "error",
          text:
            fixError?.message ||
            String(fixError),
        });
      } finally {
        setFixing(false);
      }
    }, [confirmingIssues, scan]);

  /* =======================================================
     CONTADORES
     ======================================================= */

  const totalIssues = allIssues.length;

  const totalFixable =
    fixableIssues.length;

  const totalInformational =
    totalIssues - totalFixable;

  /* =======================================================
     RENDER
     ======================================================= */

  if (scanning) {
    return (
      <TabLoading title="Analisando sistema" message="Verificando Registro, inicialização, segurança e desempenho…">
        <button type="button" onClick={cancelScan} className="btn btn-ghost">Cancelar análise</button>
      </TabLoading>
    );
  }

  const analyzeButton = (
    <button type="button" className={results ? "panel-scan-action" : "panel-scan-action panel-scan-main"} onClick={scan} disabled={fixing}>
      <Icon name={results ? "refresh" : "search"} size={18} />
      {results ? "Analisar novamente" : "Analisar sistema"}
    </button>
  );

  return (
    <div className="space-y-6 animate-fade-in pb-12">
      {/* HEADER */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">
            Registro e Sistema
          </h1>

          <p className="mt-1 text-sm text-steel-400">
            Mostra somente alertas importantes. O Registro não é limpo em massa; entradas de inicialização quebradas podem ser desativadas individualmente com backup.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn btn-ghost text-xs"
            onClick={createBackup}
            disabled={
              scanning || fixing
            }
          >
            <Icon
              name="save"
              size={14}
            />

            Criar backup
          </button>

          {results && analyzeButton}

          {results && (
          <button
            type="button"
            className="btn btn-primary text-xs"
            onClick={fixSelected}
            disabled={
              scanning ||
              fixing ||
              selectedCount !== 1
            }
          >
            <Icon
              name="wrench"
              size={14}
            />

            Corrigir item ({selectedCount})
          </button>
          )}
        </div>
      </div>

      {/* MENSAGENS */}
      {error && (
        <Notice
          type="error"
          text={error}
          onClose={() =>
            setError(null)
          }
        />
      )}

      {message && (
        <Notice
          type={message.type}
          text={message.text}
          onClose={() =>
            setMessage(null)
          }
        />
      )}

      {/* BACKUP */}
      {backupFile && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-ink-800 bg-ink-950/50 px-4 py-3 text-[11px] text-steel-500">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Icon
              name="save"
              size={14}
              className="shrink-0 text-emerald-400"
            />

            <span className="min-w-0">
              Backup mais recente:
              <span className="ml-1 break-all text-steel-300">
                {backupFile}
              </span>
            </span>
          </div>

          <button
            type="button"
            className="btn btn-ghost px-3 py-1.5 text-[10px]"
            onClick={requestRestore}
            disabled={
              scanning || fixing
            }
          >
            Restaurar backup
          </button>
        </div>
      )}

      {/* STATS GERAIS */}
      {results && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <StatCard
            label="Itens encontrados"
            value={totalIssues}
            tone="text-white"
          />

          <StatCard
            label="Corrigíveis"
            value={totalFixable}
            tone="text-accent-300"
          />

          <StatCard
            label="Informativos"
            value={totalInformational}
            tone="text-steel-400"
          />
        </div>
      )}

      {/* CATEGORIAS */}
      {results && (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {CATEGORIES.map((category) => {
          const currentStage =
            stages[category.id] ||
            (results
              ? "done"
              : "idle");

          const status =
            STATUS_META[
              currentStage
            ] ||
            STATUS_META.idle;

          const data =
            results?.byCategory?.[
              category.id
            ];

          const count =
            data?.count ?? 0;

          return (
            <button
              key={category.id}
              type="button"
              onClick={() =>
                setExpanded(
                  expanded ===
                    category.id
                    ? null
                    : category.id
                )
              }
              className={`card p-5 text-left transition ${
                expanded ===
                category.id
                  ? "border-accent-500/40"
                  : "hover:border-accent-500/30"
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <span className="rounded-xl bg-accent-500/10 p-2.5 text-accent-300">
                  <Icon
                    name={category.icon}
                  />
                </span>

                <span
                  className={`text-[10px] ${status.className}`}
                >
                  {status.icon}{" "}
                  {status.label}
                </span>
              </div>

              <p className="mt-3 text-sm font-medium text-white">
                {category.name}
              </p>

              <p className="mt-1 text-xs text-steel-500">
                {category.desc}
              </p>

              <p className="mt-3 text-2xl font-bold text-white">
                {count}
              </p>

              <p className="text-[10px] text-steel-600">
                {category.id ===
                "startup"
                  ? "programas detectados"
                  : count === 0
                  ? "nenhum alerta"
                  : "item(ns) requer atenção"}
              </p>
            </button>
          );
        })}
      </div>
      )}

      {/* INFORMAÇÕES */}
      {results && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <InfoPanel
            title="Segurança verificada"
            icon="shield"
            values={[
              [
                "Windows Defender",
                formatValue(
                  securityInfo.defender
                ),
              ],
              [
                "Proteção em tempo real",
                formatValue(
                  securityInfo.realTime
                ),
              ],
              [
                "Firewall",
                formatValue(
                  securityInfo.firewall
                ),
              ],
              [
                "UAC",
                formatValue(
                  securityInfo.uac
                ),
              ],
              [
                "Secure Boot",
                formatValue(
                  securityInfo.secureBoot
                ),
              ],
            ]}
          />

          <InfoPanel
            title="Performance verificada"
            icon="zap"
            values={[
              [
                "Unidade do sistema",
                formatValue(
                  performanceInfo.systemDrive
                ),
              ],
              [
                "Espaço livre",
                performanceInfo.freeGb !==
                undefined
                  ? `${performanceInfo.freeGb} GB / ${performanceInfo.totalGb} GB (${performanceInfo.freePercent}%)`
                  : "Indisponível",
              ],
              [
                "Plano de energia",
                formatValue(
                  performanceInfo.powerPlan
                ),
              ],
              [
                "Processos monitorados",
                performanceInfo
                  .topProcesses
                  ?.length
                  ? performanceInfo.topProcesses
                      .map(
                        (item) =>
                          item.name
                      )
                      .join(", ")
                  : "Indisponível",
              ],
            ]}
          />
        </div>
      )}

      {/* RESULTADOS */}
      {results && (
        <div className="card overflow-hidden">
          <div className="border-b border-ink-800 px-5 py-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Resultados do diagnóstico
                </h2>

                <p className="mt-1 text-xs text-steel-500">
                  Revise os itens antes de aplicar
                  qualquer alteração.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-steel-400">
                  {selectedCount} selecionado(s)
                </span>

                <button
                  type="button"
                  onClick={clearSelection}
                  disabled={
                    selectedCount === 0 ||
                    fixing
                  }
                  className="btn btn-ghost px-3 py-1.5 text-[10px]"
                >
                  Desmarcar
                </button>
              </div>
            </div>

            {/* BUSCA */}
            <div className="relative mt-4">
              <Icon
                name="search"
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-steel-600"
              />

              <input
                type="text"
                value={search}
                onChange={(event) =>
                  setSearch(
                    event.target.value
                  )
                }
                placeholder="Pesquisar resultado..."
                className="w-full rounded-xl border border-ink-800 bg-ink-950/60 py-2.5 pl-9 pr-4 text-xs text-white outline-none transition placeholder:text-steel-600 focus:border-accent-500/40"
              />
            </div>
          </div>

          <div className="divide-y divide-ink-800/70">
            {CATEGORIES.map(
              (category) => {
                const items =
                  filteredIssues.filter(
                    (issue) =>
                      issue.categoryId ===
                      category.id
                  );

                if (!items.length) {
                  return null;
                }

                const open =
                  expanded ===
                  category.id;

                return (
                  <section
                    key={category.id}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setExpanded(
                          open
                            ? null
                            : category.id
                        )
                      }
                      className="flex w-full items-center justify-between px-5 py-3 text-left transition hover:bg-ink-900/60"
                    >
                      <span className="text-xs font-semibold uppercase tracking-wider text-steel-300">
                        {category.name}
                      </span>

                      <span className="text-xs text-steel-500">
                        {items.length} item(ns){" "}
                        {open
                          ? "−"
                          : "+"}
                      </span>
                    </button>

                    {open && (
                      <div className="px-5 pb-5">
                        <VirtualList
                          items={items}
                          estimateSize={88}
                          itemGap={8}
                          maxHeight="460px"
                          getItemKey={(issue) => issue.uiKey}
                          renderItem={(issue) => (
                            <IssueRow
                              issue={issue}
                              checked={selected.has(issue.uiKey)}
                              onToggle={() => toggle(issue)}
                            />
                          )}
                        />
                      </div>
                    )}
                  </section>
                );
              }
            )}

            {filteredIssues.length ===
              0 && (
              <div className="flex flex-col items-center justify-center px-5 py-12 text-center">
                <Icon
                  name="search"
                  size={28}
                  className="text-steel-600"
                />

                <p className="mt-3 text-sm text-steel-400">
                  Nenhum resultado encontrado.
                </p>

                <p className="mt-1 text-xs text-steel-600">
                  Tente outro termo de pesquisa.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {!results && (
        <div className="card panel-scan-start" style={{ minHeight: "clamp(320px, calc(100dvh - 310px), 690px)" }}>
          <Icon name="database" size={34} className="text-violet-400" />
          <h2 className="text-xl font-semibold">Diagnóstico do Windows</h2>
          <p>Identifique problemas de Registro, inicialização, segurança e desempenho antes de escolher o que corrigir.</p>
          {analyzeButton}
        </div>
      )}


      {/* LOG */}
      <div className="card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-white">
            Log da operação
          </h2>

          <span className="text-[10px] uppercase tracking-wider text-steel-600">
            diagnóstico e alterações locais
          </span>
        </div>

        {log.length ? (
          <div className="mt-3 max-h-[420px] space-y-2 overflow-y-auto pr-1">
            {log.map(
              (entry, index) => {
                const logKey = [
                  entry?.id ||
                    entry?.operation ||
                    "log",
                  entry?.category ||
                    entry?.path ||
                    "item",
                  index,
                ].join(":");

                const isError =
                  entry?.result ===
                    "error" ||
                  entry?.ok === false;

                return (
                  <div
                    key={logKey}
                    className="grid gap-1 rounded-lg border border-ink-800 bg-ink-950/60 px-3 py-2 text-[11px] sm:grid-cols-[1fr_auto_auto]"
                  >
                    <span className="min-w-0 break-words text-steel-300">
                      {entry?.operation ||
                        "scan"}

                      {entry?.category
                        ? ` - ${entry.category}`
                        : entry?.path
                        ? ` - ${entry.path}`
                        : ""}
                    </span>

                    <span
                      className={
                        isError
                          ? "text-rose-400"
                          : "text-emerald-400"
                      }
                    >
                      {entry?.result ||
                        (entry?.ok === false
                          ? "erro"
                          : "ok")}
                    </span>

                    <span className="text-steel-600">
                      {entry?.durationMs !==
                      undefined
                        ? `${entry.durationMs}ms`
                        : "-"}

                      {entry?.code !==
                      undefined
                        ? ` code ${entry.code}`
                        : ""}
                    </span>

                    {entry?.error && (
                      <span className="break-all text-rose-400 sm:col-span-3">
                        {entry.error}
                      </span>
                    )}
                  </div>
                );
              }
            )}
          </div>
        ) : (
          <p className="mt-3 text-xs text-steel-600">
            Nenhuma operação executada nesta
            sessão.
          </p>
        )}
      </div>

      {/* MODAL DE CORREÇÃO */}
      {pageActive && confirmingIssues &&
        createPortal(
          <ConfirmFixModal
            issues={
              confirmingIssues
            }
            fixing={fixing}
            onCancel={() =>
              setConfirmingIssues(
                null
              )
            }
            onConfirm={
              applySelectedFixes
            }
          />,
          document.body
        )}

      {/* MODAL DE RESTAURAÇÃO */}
      {pageActive && confirmingRestore &&
        createPortal(
          <ConfirmRestoreModal
            backupFile={
              backupFile
            }
            onCancel={() =>
              setConfirmingRestore(
                false
              )
            }
            onConfirm={
              restoreLatestBackup
            }
          />,
          document.body
        )}
    </div>
  );
}

/* =========================================================
   NOTICE
   ========================================================= */

function Notice({
  type,
  text,
  onClose,
}) {
  const tone =
    type === "success"
      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
      : type === "info"
      ? "border-accent-500/30 bg-accent-500/10 text-accent-200"
      : "border-rose-500/30 bg-rose-500/10 text-rose-300";

  return (
    <div
      className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-sm animate-fade-in ${tone}`}
    >
      <span className="flex-1 break-words">
        {text}
      </span>

      {onClose && (
        <button
          type="button"
          className="text-xs opacity-80 transition hover:opacity-100"
          onClick={onClose}
        >
          Fechar
        </button>
      )}
    </div>
  );
}

/* =========================================================
   STAT CARD
   ========================================================= */

function StatCard({
  label,
  value,
  tone,
}) {
  return (
    <div className="card p-4">
      <p className="text-[10px] uppercase tracking-wider text-steel-600">
        {label}
      </p>

      <p
        className={`mt-1 text-2xl font-bold ${tone}`}
      >
        {value}
      </p>
    </div>
  );
}

/* =========================================================
   INFO PANEL
   ========================================================= */

function InfoPanel({
  title,
  icon,
  values,
}) {
  return (
    <div className="card p-5">
      <div className="flex items-center gap-2 text-sm font-semibold text-white">
        <Icon
          name={icon}
          size={16}
        />

        {title}
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {values.map(
          ([label, value]) => (
            <div
              key={label}
              className="min-w-0"
            >
              <p className="text-[10px] uppercase tracking-wider text-steel-600">
                {label}
              </p>

              <p
                className="mt-1 truncate text-xs text-steel-300"
                title={String(value)}
              >
                {value}
              </p>
            </div>
          )
        )}
      </div>
    </div>
  );
}

/* =========================================================
   ISSUE ROW
   ========================================================= */

function IssueRow({
  issue,
  checked,
  onToggle,
}) {
  const informational =
    !issue.fixable;

  return (
    <div
      className={`rounded-xl border p-4 transition ${
        checked
          ? "border-accent-500/30 bg-accent-500/[0.04]"
          : "border-ink-800 bg-ink-950/50"
      }`}
    >
      <div className="flex items-start gap-3">
        <button
          type="button"
          role="checkbox"
          aria-checked={checked}
          aria-label={`Selecionar ${
            issue.title ||
            "item"
          }`}
          onClick={onToggle}
          disabled={informational}
          className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition ${
            checked
              ? "border-accent-400 bg-accent-500 text-white"
              : "border-ink-600 bg-ink-900"
          } ${
            informational
              ? "cursor-not-allowed opacity-40"
              : "hover:border-accent-400"
          }`}
        >
          {checked && (
            <Icon
              name="check"
              size={11}
            />
          )}
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-medium text-white">
              {issue.title ||
                "Item sem título"}
            </p>

            <span
              className={getRiskClass(
                issue.risk
              )}
            >
              {issue.risk ||
                "informativo"}
            </span>

            <span className="chip-info">
              {issue.impact ||
                "Revisão"}
            </span>
          </div>

          {issue.publisher && (
            <p className="mt-1 text-[11px] text-steel-500">
              Editor:{" "}
              {issue.publisher}
            </p>
          )}

          {issue.reason && (
            <p className="mt-2 text-xs text-steel-300">
              {issue.reason}
            </p>
          )}

          {issue.path && (
            <p className="mt-1 break-all text-[11px] text-steel-600">
              {issue.path}
            </p>
          )}

          <p className="mt-2 text-[11px] text-steel-500">
            Origem:{" "}
            {issue.source ||
              "Registro"}
            {issue.recommendation
              ? ` - Recomendação: ${issue.recommendation}`
              : ""}
          </p>
        </div>

        <span
          className={`shrink-0 text-[10px] ${
            informational
              ? "text-steel-600"
              : "text-accent-300"
          }`}
        >
          {informational
            ? "Informativo"
            : "Corrigível"}
        </span>
      </div>
    </div>
  );
}

/* =========================================================
   CONFIRM FIX MODAL
   ========================================================= */

function ConfirmFixModal({
  issues,
  fixing,
  onCancel,
  onConfirm,
}) {
  return (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-[#02040a]/80 p-5 animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="registry-confirm-title"
      aria-describedby="registry-confirm-description"
    >
      <div
        className="w-full max-w-3xl overflow-hidden rounded-2xl border border-ink-600/80 bg-ink-900 shadow-[0_24px_90px_-28px_rgba(0,0,0,0.95)]"
      >
        <div className="border-b border-ink-800 bg-gradient-to-r from-amber-500/[0.12] via-ink-900 to-accent-500/[0.04] px-6 py-5">
          <div className="flex items-start gap-4">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-300">
              <Icon
                name="alert"
                size={21}
              />
            </div>

            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-amber-300">
                Confirmação necessária
              </p>

              <h2
                id="registry-confirm-title"
                className="mt-1 text-lg font-semibold text-white"
              >
                Revisar alterações
              </h2>

              <p
                id="registry-confirm-description"
                className="mt-1 text-sm text-steel-400"
              >
                Confira os itens selecionados
                antes de continuar.
              </p>
            </div>

            <button
              type="button"
              onClick={onCancel}
              disabled={fixing}
              className="ml-auto rounded-lg p-2 text-steel-500 transition hover:bg-ink-800 hover:text-white disabled:opacity-40"
              aria-label="Fechar confirmação"
            >
              <Icon
                name="x"
                size={18}
              />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 border-b border-ink-800 bg-ink-950/25 px-6 py-4 sm:grid-cols-3">
          <ConfirmStat
            label="Selecionados"
            value={`${issues.length} ${
              issues.length === 1
                ? "entrada"
                : "entradas"
            }`}
            tone="text-accent-300"
          />

          <ConfirmStat
            label="Ação"
            value="Correção"
            tone="text-amber-300"
          />

          <ConfirmStat
            label="Revisão"
            value="Manual"
            tone="text-emerald-400"
          />
        </div>

        <div className="max-h-[min(46vh,420px)] overflow-y-auto px-6 py-5">
          <div className="mb-3 flex items-center justify-between gap-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-steel-500">
              Itens selecionados
            </p>

            <span className="text-[11px] text-steel-600">
              {issues.length} selecionado(s)
            </span>
          </div>

          <div className="space-y-2">
            {issues.map(
              (issue) => (
                <div
                  key={
                    issue.uiKey ||
                    issue.id ||
                    issue.path ||
                    issue.title
                  }
                  className="rounded-xl border border-ink-700/80 bg-ink-950/70 px-4 py-3"
                >
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent-500/15 text-accent-300">
                      <Icon
                        name="check"
                        size={12}
                      />
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-medium text-white">
                          {issue.title ||
                            "Item sem título"}
                        </p>

                        <span
                          className={getRiskClass(
                            issue.risk
                          )}
                        >
                          {issue.risk ||
                            "baixo"}
                        </span>
                      </div>

                      <p className="mt-1 text-[11px] text-steel-500">
                        Categoria:{" "}
                        {issue.categoryName ||
                          "Sistema"}
                      </p>

                      {issue.publisher && (
                        <p className="mt-1 text-[11px] text-steel-400">
                          {issue.publisher}
                        </p>
                      )}

                      {issue.path && (
                        <p className="mt-1 break-all text-[11px] text-steel-600">
                          {issue.path}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              )
            )}
          </div>
        </div>

        <div className="flex flex-col gap-4 border-t border-ink-800 bg-ink-950/50 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2 text-xs leading-5 text-steel-500">
            <Icon
              name="info"
              size={14}
            />

            <p>
              As alterações serão executadas
              somente após a confirmação.
            </p>
          </div>

          <div className="flex gap-2 sm:shrink-0">
            <button
              type="button"
              onClick={onCancel}
              disabled={fixing}
              className="btn btn-ghost text-xs"
            >
              Cancelar
            </button>

            <button
              type="button"
              onClick={onConfirm}
              disabled={fixing}
              className="btn btn-primary text-xs"
            >
              {fixing ? (
                <>
                  <Icon
                    name="refresh"
                    size={14}
                    className="animate-spin"
                  />

                  Aplicando...
                </>
              ) : (
                <>
                  <Icon
                    name="wrench"
                    size={14}
                  />

                  Continuar
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* =========================================================
   CONFIRM RESTORE MODAL
   ========================================================= */

function ConfirmRestoreModal({
  backupFile,
  onCancel,
  onConfirm,
}) {
  return (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-[#02040a]/80 p-5 animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="restore-title"
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-ink-600/80 bg-ink-900 shadow-[0_24px_90px_-28px_rgba(0,0,0,0.95)]"
      >
        <div className="border-b border-ink-800 px-6 py-5">
          <div className="flex items-start gap-4">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-300">
              <Icon
                name="save"
                size={20}
              />
            </div>

            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-amber-300">
                Restauração
              </p>

              <h2
                id="restore-title"
                className="mt-1 text-lg font-semibold text-white"
              >
                Restaurar backup do Registro?
              </h2>

              <p className="mt-1 text-sm leading-5 text-steel-400">
                Os valores armazenados no backup
                serão enviados ao sistema pelo
                processo de restauração.
              </p>
            </div>

            <button
              type="button"
              onClick={onCancel}
              className="ml-auto rounded-lg p-2 text-steel-500 transition hover:bg-ink-800 hover:text-white"
              aria-label="Fechar"
            >
              <Icon
                name="x"
                size={18}
              />
            </button>
          </div>
        </div>

        <div className="px-6 py-5">
          <div className="rounded-xl border border-ink-800 bg-ink-950/60 p-4">
            <p className="text-[10px] uppercase tracking-wider text-steel-600">
              Backup selecionado
            </p>

            <p className="mt-2 break-all text-xs text-steel-300">
              {backupFile}
            </p>
          </div>

          <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-500/20 bg-amber-500/5 p-3">
            <Icon
              name="alert"
              size={14}
              className="mt-0.5 shrink-0 text-amber-300"
            />

            <p className="text-[11px] leading-5 text-amber-300/80">
              Certifique-se de que este é o backup
              que você deseja restaurar antes de
              continuar.
            </p>
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-ink-800 bg-ink-950/50 px-6 py-4">
          <button
            type="button"
            onClick={onCancel}
            className="btn btn-ghost text-xs"
          >
            Cancelar
          </button>

          <button
            type="button"
            onClick={onConfirm}
            className="btn btn-primary text-xs"
          >
            <Icon
              name="refresh"
              size={14}
            />

            Restaurar backup
          </button>
        </div>
      </div>
    </div>
  );
}

/* =========================================================
   CONFIRM STAT
   ========================================================= */

function ConfirmStat({
  label,
  value,
  tone,
}) {
  return (
    <div className="rounded-xl border border-ink-800 bg-ink-950/50 px-3 py-2.5">
      <p className="text-[10px] uppercase tracking-wider text-steel-600">
        {label}
      </p>

      <p
        className={`mt-1 text-sm font-semibold ${tone}`}
      >
        {value}
      </p>
    </div>
  );
}
