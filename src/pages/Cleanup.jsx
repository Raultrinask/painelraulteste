import TabLoading from "../components/TabLoading.jsx";
import React, { useEffect, useMemo, useState } from "react";
import { useSystemStore } from "../store/systemStore";
import Check from "../components/Check.jsx";
import { formatBytes } from "../lib/formatters.js";
import { useEscapeKey } from "../hooks/useEscapeKey.js";

const LEVELS = [
  { id: "leve", title: "Leve", desc: "Limpeza básica e segura" },
  { id: "media", title: "Média", desc: "Limpeza recomendada para uso diário" },
  { id: "profunda", title: "Profunda", desc: "Limpeza mais completa" },
];

const RISK_CHIP = {
  baixo: "chip-low",
  medio: "chip-med",
  alto: "chip-high",
};

const CATEGORY_CONFIG = [
  {
    id: "sistema",
    title: "Sistema",
    description: "Temporários, caches e arquivos do Windows",
    icon: "monitor",
  },
  {
    id: "navegadores",
    title: "Navegadores",
    description: "Caches e arquivos temporários",
    icon: "globe",
  },
  {
    id: "aplicativos",
    title: "Aplicativos",
    description: "Caches e arquivos temporários de apps",
    icon: "box",
  },
  {
    id: "gaming",
    title: "Gaming",
    description: "Caches de jogos e launchers",
    icon: "gamepad",
  },
  {
    id: "lixeira",
    title: "Lixeira",
    description: "Arquivos armazenados na lixeira",
    icon: "trash",
  },
  {
    id: "troubleshooting",
    title: "Troubleshooting GPU",
    description: "Caches de shaders (uso pontual em caso de corrupção visual)",
    icon: "alert",
    warning: "Limpar caches de shaders força jogos DirectX/Vulkan/NVIDIA/AMD a recompilarem pipelines, podendo causar engasgos temporários nas primeiras partidas.",
  },
];

function Icon({ name, size = 18 }) {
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
  };

  if (name === "monitor") {
    return (
      <svg {...common}>
        <rect x="3" y="4" width="18" height="13" rx="2" />
        <path d="M8 21h8" />
        <path d="M12 17v4" />
      </svg>
    );
  }

  if (name === "globe") {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="9" />
        <path d="M3 12h18" />
        <path d="M12 3c3 3 4 6 4 9s-1 6-4 9" />
        <path d="M12 3c-3 3-4 6-4 9s1 6 4 9" />
      </svg>
    );
  }

  if (name === "box") {
    return (
      <svg {...common}>
        <path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z" />
        <path d="m4 7.5 8 4.5 8-4.5" />
        <path d="M12 12v9" />
      </svg>
    );
  }

  if (name === "gamepad") {
    return (
      <svg {...common}>
        <path d="M6 8h12a4 4 0 0 1 3.8 5.2l-1.3 4A2.5 2.5 0 0 1 16 18.7l-2.4-2.2h-3.2L8 18.7a2.5 2.5 0 0 1-4.5-1.5l-1.3-4A4 4 0 0 1 6 8Z" />
        <path d="M7 11v4" />
        <path d="M5 13h4" />
        <circle cx="16.5" cy="12.5" r=".8" />
        <circle cx="18.5" cy="14.5" r=".8" />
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

  if (name === "check") {
    return (
      <svg {...common}>
        <path d="m5 12 4 4L19 6" />
      </svg>
    );
  }

  if (name === "trash") {
    return (
      <svg {...common}>
        <path d="M3 6h18" />
        <path d="M8 6V4h8v2" />
        <path d="M19 6v14H5V6" />
        <path d="M10 11v5" />
        <path d="M14 11v5" />
      </svg>
    );
  }

  if (name === "file") {
    return (
      <svg {...common}>
        <path d="M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10Z" />
        <path d="M13 3v7h7M8 14h8M8 17h6" />
      </svg>
    );
  }

  if (name === "alert") {
    return (
      <svg {...common}>
        <path d="m10.29 3.86-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.71-3.14l-8-14a2 2 0 0 0-3.42 0Z" />
        <path d="M12 9v4" />
        <path d="M12 17h.01" />
      </svg>
    );
  }

  return null;
}

function summarize(items) {
  return { items, totalItems: items.length,
    totalFiles: items.reduce((sum, item) => sum + item.files, 0),
    totalBytes: items.reduce((sum, item) => sum + item.bytes, 0) };
}

export default function Cleanup({ api = window.api } = {}) {

  const scanData = useSystemStore((state) => state.scanData || {});
  const setScanData = useSystemStore((state) => state.setScanData);
  const [tasks, setTasks] = useState([]);
  const [byLevel, setByLevel] = useState({ leve: [], media: [], profunda: [] });
  const [level, setLevel] = useState("media");

  // ============================================================
  // FONTE ÚNICA de SELEÇÃO — Set de taskIds (IDs reais das tarefas
  // do cleanup.ps1). Checkbox, contador, payload e modal leem
  // EXCLUSIVAMENTE daqui. Nenhuma pré-seleção automática: o usuário
  // seleciona explicitamente (ou usa "Marcar encontrados").
  // ============================================================
  const [selected, setSelected] = useState(new Set());

  const [running, setRunning] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [showLogDock, setShowLogDock] = useState(false);

  useEscapeKey(showConfirm, () => setShowConfirm(false));
  const logContainerRef = React.useRef(null);
  const [log, setLog] = useState("");
  const [error, setError] = useState(null);

  useEffect(() => {
    if (logContainerRef.current) {
      logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight;
    }
  }, [log]);

  const [activeCategory, setActiveCategory] = useState("sistema");
  const [scanning, setScanning] = useState(false);
  const [scanFailed, setScanFailed] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    if (!api) {
      setError("API indisponível");
      return;
    }

    let isMounted = true;

    useSystemStore
      .getState()
      .fetchCachedResource(
        "cleanup:list",
        () => api.invoke("cleanup:list"),
        { ttlMs: 10 * 60_000 }
      )
      .then((resp) => {
        if (!isMounted) return;

        const t = resp?.tasks || [];
        const bl = resp?.byLevel || { leve: [], media: [], profunda: [] };

        setTasks(t);
        setByLevel(bl);
        // NOTA: sem pré-seleção — o contador começa em 0 e reflete
        // apenas o que o usuário marcar explicitamente.
      })
      .catch((err) => {
        if (!isMounted) return;
        const msg = err?.message || String(err);
        setError("Falha ao listar tarefas: " + msg);
        console.error("cleanup:list falhou:", err);
      });

    return () => {
      isMounted = false;
    };
  }, [api]);

  useEffect(() => {
    if (!api) return;

    const off = api.on("cleanup:run:progress", (p) => {
      if (!p) return;

      if (p.phase === "task:start") {
        setLog((l) => l + `\n[${p.id}] iniciando...`);
      }

      if (p.phase === "task:done") {
        setLog((l) => l + `\n[${p.id}] exit=${p.code}`);
      }

      if (p.phase === "task:log") {
        setLog((l) => l + (p.text || ""));
      }

      if (p.phase === "done") {
        setRunning(false);
        if (p.error) {
          setError("Execução interrompida: " + p.error);
        } else if (Array.isArray(p.results)) {
          const done = new Set(p.results.filter(result => result.ok).map(result => result.id));
          setSelected(prev => new Set([...prev].filter(id => !done.has(id))));
          setScanData(prev => Object.fromEntries(Object.entries(prev).map(([key, group]) =>
            [key, summarize(group.items.filter(item => !done.has(item.taskId)))])));
          const failed = p.results.filter((result) => !result.ok);
          if (api.cancel && failed.length) {
            setScanData({});
            setSelected(new Set());
            setScanFailed(true);
            setError("Limpeza parcial. Consulte o registro e escaneie novamente.");
          } else if (failed.length) setError(`${p.results.length - failed.length} tarefa(s) concluída(s), ${failed.length} com falha: ${failed.map((result) => result.label || result.id).join(", ")}`);
        }
      }
    });

    return () => {
      if (typeof off === "function") off();
    };
  }, [api]);

  const isCustomSelection = useMemo(() => {
    const currentPreset = new Set(byLevel[level] || []);

    if (selected.size === 0) return false;
    if (currentPreset.size !== selected.size) return true;

    for (const id of selected) {
      if (!currentPreset.has(id)) return true;
    }

    return false;
  }, [selected, level, byLevel]);

  // Espaço selecionado — calculado EXCLUSIVAMENTE dos itens marcados
  // (procura o item em todas as categorias escaneadas pelo taskId)
    const selectedItemsList = useMemo(() => {
    const allItems = Object.values(scanData).flatMap((c) => c?.items || []);
    return [...selected].map((id) => {
      const found = allItems.find((it) => it.taskId === id || it.id === id);
      const task = tasks.find((t) => t.id === id);
      return {
        id,
        label: found?.label || found?.name || task?.label || id,
        path: found?.path || "",
        sizeBytes: found?.sizeBytes ?? found?.bytes ?? 0,
      };
    });
  }, [selected, scanData, tasks]);

const selectedBytes = useMemo(() => {
    let total = 0;
    if (!scanData) return 0;

    for (const id of selected) {
      for (const cat of Object.keys(scanData)) {
        const categoryItems = scanData[cat]?.items || [];
        const found = categoryItems.find(
          (it) => it.taskId === id || it.id === id
        );
        if (found) {
          total += Number(found.sizeBytes ?? found.bytes ?? 0);
          break;
        }
      }
    }
    return total;
  }, [selected, scanData]);

  const activeCategoryData = useMemo(
    () =>
      CATEGORY_CONFIG.find((item) => item.id === activeCategory) ||
      CATEGORY_CONFIG[0],
    [activeCategory]
  );

  const activeResult = scanData[activeCategory];
  const activeScan = scanning ? "scanning" : activeResult ? "done" : scanFailed ? "error" : null;

  const filteredActiveItems = useMemo(() => {
    const list = activeResult?.items || [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter((item) => {
      const hay = `${item?.label || ""} ${item?.name || ""} ${item?.path || ""} ${item?.taskId || ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [activeResult, searchQuery]);

  async function scan() {
    if (scanning || running) return;
    setScanning(true);
    setScanFailed(false);
    setError(null);
    setSelected(new Set());
    setScanData({});
    setSearchQuery("");
    try {
      const result = await api.invoke("cleanup:scan", { category: "complete" });
      if (!result?.ok || !Array.isArray(result.items)) {
        throw new Error(result?.error || "Resposta de análise inválida.");
      }
      const grouped = {};
      for (const { id } of CATEGORY_CONFIG) {
        grouped[id] = summarize(result.items.filter(item => item.category === id));
      }
      setScanData(grouped);
      if (result.skipped) setError(`${result.skipped} entrada(s) ignorada(s) durante a análise.`);
    } catch (err) {
      setScanFailed(true);
      setError(err?.message || String(err || "Falha na análise."));
    } finally {
      setScanning(false);
    }
  }

  const handleCategoryChange = (category) => {
    setActiveCategory(category);
    setSearchQuery("");
  };

  function toggle(id) {
    if (running) return;
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  const handleSelectLevel = (lvlId) => {
    setLevel(lvlId);
  };

  function run() {
    if (!api) return;
    if (selected.size === 0) {
      setError("Selecione pelo menos um item para executar a limpeza.");
      return;
    }
    setShowConfirm(true);
  }

  async function confirmRun() {
    setShowConfirm(false);
    const selectedIds = [...selected];
    if (selectedIds.length === 0) return;

    setRunning(true);
    setShowLogDock(true);
    setLog(`=== Início da limpeza (${selectedIds.length} tarefas selecionadas) ===\n`);
    setError(null);

    try {
      const r = await api.invoke("cleanup:run", {
        level,
        selected: selectedIds,
      });

      if (!r?.ok) {
        setError("Execução retornou erro: " + (r?.error || "desconhecido"));
        setRunning(false);
      }
    } catch (err) {
      const msg = err?.message || String(err);
      if (api.cancel) {
        setScanData({});
        setSelected(new Set());
        setScanFailed(true);
        setError(msg + " Arquivos já removidos não serão restaurados. Escaneie novamente.");
      } else setError("Falha ao executar: " + msg);
      console.error("cleanup:run falhou:", err);
      setRunning(false);
    }
  }

  const cancelButton = api?.cancel && (
    <button className="btn-ghost" onClick={() => api.cancel().catch(err => setError(String(err)))}>
      Cancelar operação
    </button>
  );
  if (scanning) {
    return <TabLoading title="Escaneando todas as áreas" message="Verificando sistema, navegadores, aplicativos, jogos, lixeira e caches de GPU…">{cancelButton}</TabLoading>;
  }

  const scanButton = (
    <button type="button" className={activeResult ? "panel-scan-action" : "panel-scan-action panel-scan-main"} onClick={scan} disabled={running}>
      <Icon name={activeResult ? "refresh" : "search"} size={18} />
      {activeResult ? "Escanear tudo novamente" : "Escanear tudo"}
    </button>
  );

  return (
    <div className="cleanup-page animate-fade-in">
      <div className="cleanup-header">
        <div className="flex-1">
          <div className="cleanup-heading">
            <div className="flex-1">
              <h1 className="text-2xl font-semibold text-white">Limpeza</h1>
              <p className="mt-1 text-sm text-steel-400">
                Remova arquivos desnecessários e libere espaço no seu PC.
              </p>
            </div>
            {activeResult && activeScan === "done" && (
              <span className="cleanup-scan-badge">
                <Icon name="check" size={13} />
                Análise concluída
              </span>
            )}
          </div>
        </div>

        <div className="cleanup-header-tools">
          <div className="relative flex items-center">
            <div className="absolute inset-y-0 left-3 flex items-center pointer-events-none">
              <Icon name="search" size={14} className="text-steel-500 group-focus-within:text-accent-400 transition-colors" />
            </div>
            <input
              type="text"
              value={searchQuery}
              placeholder="Buscar item..."
              aria-label="Buscar item na lista de limpeza"
              className="bg-ink-900 border border-ink-800 text-xs text-white rounded-lg pl-9 pr-3 py-2 w-40 focus:outline-none focus:border-accent-500/50 transition-all placeholder:text-steel-600"
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <select
            value={level}
            onChange={(e) => handleSelectLevel(e.target.value)}
            disabled={running || activeScan === "scanning"}
            className="cleanup-level-select"
            aria-label="Selecionar perfil de limpeza"
          >
            {LEVELS.map((item) => (
              <option key={item.id} value={item.id}>
                Limpeza {item.title}
              </option>
            ))}
          </select>

          {activeResult && scanButton}
        </div>
      </div>

      {error && (
        <div className="cleanup-error">
          <div className="flex items-center justify-between gap-4">
            <span className="text-sm text-rose-300">{error}</span>
            <button className="btn-ghost text-xs" onClick={() => setError(null)}>
              Fechar
            </button>
          </div>
        </div>
      )}

      <div className="cleanup-workspace">
        <aside className="cleanup-sidebar">
          <div className="cleanup-sidebar-label">
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-steel-500">
              Áreas de análise
            </p>
          </div>

          <div className="cleanup-categories">
            {CATEGORY_CONFIG.map((category) => {
              const active = activeCategory === category.id;
              const result = scanData[category.id];

              return (
                <button
                  key={category.id}
                  onClick={() => handleCategoryChange(category.id)}
                  className={`cleanup-category group ${
                    active
                      ? "is-active"
                      : ""
                  }`}
                  aria-current={active ? "page" : undefined}
                >
                  {active && (
                    <span className="cleanup-category-indicator" aria-hidden="true" />
                  )}

                  <span className="cleanup-category-icon">
                    <Icon name={category.icon} />
                  </span>

                  <span className="min-w-0 flex-1">
                    <span className="cleanup-category-title">
                      {category.title}
                    </span>
                    <span className="cleanup-category-description">
                      {category.description}
                    </span>
                  </span>

                  {result && (
                    <span className="cleanup-category-count">
                      {result.totalItems ?? result.items?.length ?? 0}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="cleanup-profile">
            <div className="cleanup-sidebar-label">
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-steel-500">
                Perfil
              </p>
            </div>

            <div className="cleanup-profile-list">
              {LEVELS.map((preset) => {
                const active = level === preset.id;

                return (
                  <button
                    key={preset.id}
                    onClick={() => handleSelectLevel(preset.id)}
                    disabled={running}
                    className={`cleanup-profile-option ${active ? "is-active" : ""}`}
                    aria-pressed={active}
                  >
                    <span className="cleanup-profile-copy">
                      <span className="cleanup-profile-title">{preset.title}</span>
                      <span className="cleanup-profile-description">{preset.desc}</span>
                    </span>
                    <span className={`cleanup-profile-state ${active ? "is-visible" : ""}`}>
                      {active ? (isCustomSelection ? "Personalizado" : "Ativo") : ""}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>

        <main className="cleanup-main">
          <div className="cleanup-main-header">
            <div className="flex items-center gap-3">
              <div className="cleanup-main-icon">
                <Icon name={activeCategoryData.icon} />
              </div>

              <div>
                <h2 className="text-base font-semibold text-white">
                  {activeCategoryData.title}
                </h2>
                <p className="mt-0.5 text-xs text-steel-500">
                  {activeCategoryData.description}
                </p>
              </div>
            </div>

            <div className="cleanup-main-count">
              {activeResult
                ? `${activeResult.totalItems ?? activeResult.items?.length ?? 0} itens encontrados`
                : "Aguardando análise"}
            </div>
          </div>

          {activeCategoryData.warning && (
            <div className="mx-5 mt-4 flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
              <span className="mt-0.5 shrink-0 text-amber-400">
                <Icon name="alert" size={16} />
              </span>
              <p className="leading-relaxed">{activeCategoryData.warning}</p>
            </div>
          )}

          {!activeScan && (
            <div className="cleanup-state panel-scan-start">
              <Icon name="search" size={34} className="text-violet-400" />
              <h3>Pronto para analisar</h3>
              <p>Confira as seis áreas de uma vez. Nenhum arquivo será removido sem sua confirmação.</p>
              {scanButton}
            </div>
          )}

          {activeScan === "done" && activeResult && (
            <div className="cleanup-results">
              <div className="cleanup-stats">
                <div className="cleanup-stat">
                  <span className="cleanup-stat-icon"><Icon name="search" size={16} /></span>
                  <div className="cleanup-stat-label">Itens encontrados</div>
                  <div className="cleanup-stat-value">
                    {activeResult.totalItems ?? activeResult.items?.length ?? 0}
                  </div>
                </div>

                <div className="cleanup-stat">
                  <span className="cleanup-stat-icon"><Icon name="box" size={16} /></span>
                  <div className="cleanup-stat-label">
                    Espaço encontrado
                  </div>
                  <div className="cleanup-stat-value">
                    {formatBytes(activeResult.totalBytes)}
                  </div>
                </div>

                <div className="cleanup-stat">
                  <span className="cleanup-stat-icon"><Icon name="check" size={16} /></span>
                  <div className="cleanup-stat-label">
                    Perfil
                  </div>
                  <div className="cleanup-stat-value">
                    {LEVELS.find((x) => x.id === level)?.title || level}
                  </div>
                </div>
              </div>

              <div className="cleanup-file-card">
                <div className="cleanup-list-header">
                  <div>
                    <div className="cleanup-list-title">
                      Arquivos encontrados
                    </div>
                    <div className="cleanup-list-subtitle">
                      Selecione os itens que deseja remover.
                    </div>
                  </div>

                  <div className="cleanup-list-controls">
                    <button
                      className="btn-ghost cleanup-small-button" disabled={running}
                      onClick={() => {
                        setSelected((prev) => {
                          const next = new Set(prev);
                          for (const item of filteredActiveItems) {
                            if (item.taskId) next.add(item.taskId);
                          }
                          return next;
                        });
                      }}
                    >
                      Marcar encontrados
                    </button>
                    <button
                      className="btn-ghost cleanup-small-button" disabled={running}
                      onClick={() => setSelected(new Set())}
                    >
                      Desmarcar
                    </button>
                  </div>
                </div>

                {filteredActiveItems.length ? (
                  <div className="cleanup-file-list">
                    {filteredActiveItems.map((item, index) => (
                      <div
                        key={item.id || item.taskId || index}
                        className="cleanup-file-row"
                      >
                        <div className="cleanup-checkbox">
                          {item.taskId ? (
                            <Check
                              checked={selected.has(item.taskId)}
                              onChange={() => toggle(item.taskId)}
                              label=""
                              hint=""
                              chip={null}
                            />
                          ) : (
                            <span className="text-steel-600">•</span>
                          )}
                        </div>

                        <span className="cleanup-file-icon">
                          <Icon name="file" size={17} />
                        </span>

                        <div className="min-w-0 flex-1">
                          <p className="cleanup-file-name">
                            {item.label || item.name || item.path}
                          </p>
                          {item.path && (
                            <p className="cleanup-file-path" title={item.path}>
                              {item.path}
                            </p>
                          )}
                        </div>

                        <div className="cleanup-file-size">
                          <div>
                            {formatBytes(item.sizeBytes ?? item.bytes)}
                          </div>
                          {item.taskId && item.risk && (
                            <span className={RISK_CHIP[item.risk] || "chip-info"}>
                              impacto {item.risk}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : activeResult.items?.length ? (
                  <div className="cleanup-empty">
                    <div className="cleanup-empty-icon">
                      <Icon name="search" />
                    </div>
                    <p className="mt-4 text-sm font-medium text-steel-300">
                      Nenhum item corresponde à busca &ldquo;{searchQuery.trim()}&rdquo;.
                    </p>
                    <p className="mt-1 text-xs text-steel-500">
                      Limpe ou ajuste o filtro para visualizar os itens encontrados.
                    </p>
                  </div>
                ) : (
                  <div className="cleanup-empty">
                    <div className="cleanup-empty-icon">
                      <Icon name="check" />
                    </div>
                    <p className="mt-4 text-sm font-medium text-steel-300">
                      Nenhum arquivo encontrado
                    </p>
                    <p className="mt-1 text-xs text-steel-500">
                      Esta categoria não possui espaço relevante para liberar.
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeScan === "error" && (
            <div className="cleanup-state cleanup-state-error">
              <div className="max-w-md">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-rose-500/20 bg-rose-500/[0.05] text-rose-400">
                  !
                </div>
                <h3 className="mt-4 text-base font-semibold text-white">
                  Não foi possível concluir o Scan
                </h3>
                <p className="mt-2 text-sm leading-6 text-steel-500">
                  Verifique a mensagem de erro e use “Escanear tudo” para tentar de novo.
                </p>
                {scanButton}
              </div>
            </div>
          )}
        </main>
      </div>

      <div className="cleanup-actions-bar">
        <div className="cleanup-selection-summary">
          <span className="font-semibold text-white">{selected.size}</span>{" "}
          {selected.size === 1 ? "item selecionado" : "itens selecionados"}
          {selectedBytes > 0 && (
            <span className="ml-2 text-[11px] text-steel-400">
              • {formatBytes(selectedBytes)} selecionados
            </span>
          )}
          {isCustomSelection && (
            <span className="ml-2 text-[11px] text-accent-400">
              • configuração personalizada
            </span>
          )}
        </div>

        <div className="cleanup-action-buttons">
          {running && cancelButton}
          <button
            className="btn-ghost"
            onClick={() => setSelected(new Set())}
            disabled={selected.size === 0 || running}
          >
            Limpar seleção
          </button>

          <button
            className="btn-primary cleanup-run-button"
            disabled={running || selected.size === 0}
            onClick={run}
          >
            {running ? "Executando..." : "Executar Limpeza"}
          </button>
        </div>
      </div>

      {/* PAINEL DE EXECUÇÃO E LOG EM TEMPO REAL (NÃO-BLOQUEANTE) */}
      {showLogDock && (
        <div className="rounded-2xl border border-white/10 bg-[#0c0a15] p-4 shadow-2xl space-y-3 mt-4 animate-fade-in">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                {running ? (
                  <span className="flex h-3 w-3 relative">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-violet-400 opacity-75" />
                    <span className="relative inline-flex rounded-full h-3 w-3 bg-violet-500" />
                  </span>
                ) : (
                  <span className="h-3 w-3 rounded-full bg-emerald-400" />
                )}
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-white">
                    {running ? "Limpeza em Andamento (Segundo Plano Ativo)" : "Limpeza Finalizada"}
                  </h4>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {running
                      ? "A limpeza está sendo executada. Você pode navegar normalmente por outras abas."
                      : "Todas as tarefas selecionadas foram processadas."}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText?.(log || "")?.catch?.(() => {});
                  }}
                  className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-slate-300 hover:text-white transition"
                  title="Copiar log para a área de transferência"
                >
                  Copiar Log
                </button>

                {!running && (
                  <button
                    type="button"
                    onClick={() => setShowLogDock(false)}
                    className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-slate-300 hover:text-white transition"
                  >
                    Fechar Painel
                  </button>
                )}
              </div>
            </div>

            {/* Container do Log com Cores Diferenciadas */}
            <div
              ref={logContainerRef}
              className="max-h-48 overflow-y-auto rounded-xl border border-white/[0.08] bg-[#07060c] p-3 text-[11px] font-mono leading-relaxed select-text scrollbar-thin"
            >
              {log ? (
                log.split("\n").map((line, idx) => {
                  let colorClass = "text-slate-300";
                  if (line.includes("[OK]")) colorClass = "text-emerald-400 font-semibold";
                  else if (line.includes("[AVISO]") || line.includes("[!]")) colorClass = "text-amber-300";
                  else if (line.includes("[ERRO]") || line.includes("FALHA")) colorClass = "text-rose-400 font-semibold";
                  else if (line.includes("[>]") || line.includes("[INFO]")) colorClass = "text-cyan-300";
                  return (
                    <div key={idx} className={colorClass}>
                      {line}
                    </div>
                  );
                })
              ) : (
                <span className="text-slate-500 italic">Aguardando saída dos scripts de limpeza...</span>
              )}
            </div>
          </div>
      )}

      {/* MODAL DE CONFIRMAÇÃO ESTILIZADO COM CHECKLIST */}
      {showConfirm && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/80 animate-fade-in p-4"
          onClick={() => setShowConfirm(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Confirmar Limpeza"
            className="w-full max-w-lg rounded-2xl border border-white/10 bg-[#0f0e18] p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
              <div className="flex items-start gap-4 mb-4">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-600/20 text-violet-300 border border-violet-500/30 shrink-0">
                  <Icon name="trash" size={24} />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-lg font-bold text-white">Confirmar Limpeza</h3>
                  {api.cancel && <p className="mt-2 text-xs text-amber-300">
                    A exclusão é permanente. Cancelar interrompe apenas o trabalho restante.
                    {selected.has("recycle_bin") && " A Lixeira inteira de todas as unidades será esvaziada, inclusive itens adicionados até a confirmação do Windows."}
                    {selected.has("windows_update") && " O painel tentará parar temporariamente o Windows Update e o BITS e reiniciá-los ao concluir."}
                  </p>}
                  {selected.has("gpu_cache") && <p className="mt-2 text-xs text-amber-300">Os shaders serão recompilados nos próximos jogos, o que pode causar engasgos temporários.</p>}
                  <p className="mt-0.5 text-xs text-slate-400">
                    Verifique os itens selecionados abaixo que serão removidos do sistema.
                  </p>
                </div>
              </div>

              {/* Checklist dos itens selecionados */}
              <div className="my-4 rounded-xl border border-white/[0.08] bg-[#090810] p-3 max-h-56 overflow-y-auto divide-y divide-white/[0.05] scrollbar-thin">
                {selectedItemsList.map((item) => (
                  <div key={item.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="h-4 w-4 rounded-full bg-violet-500/20 border border-violet-500/40 flex items-center justify-center text-violet-300 shrink-0">
                        <Icon name="check" size={10} />
                      </span>
                      <span className="text-slate-200 truncate font-medium">{item.label}</span>
                    </div>
                    <span className="text-slate-400 font-mono text-[11px] shrink-0">
                      {formatBytes(item.sizeBytes)}
                    </span>
                  </div>
                ))}
              </div>

              {/* Resumo de espaço */}
              <div className="mb-4 flex items-center justify-between rounded-xl bg-white/[0.03] px-3.5 py-2.5 text-xs">
                <span className="text-slate-400">Total selecionado: <strong className="text-white">{selected.size} item(ns)</strong></span>
                <span className="font-semibold text-emerald-400 font-mono text-sm">{formatBytes(selectedBytes)}</span>
              </div>

              <p className="text-[11px] text-slate-400 leading-relaxed">
                Arquivos temporários e dados em cache serão liberados. Arquivos atualmente em uso por processos do Windows serão preservados com segurança.
              </p>

              <div className="mt-6 flex justify-end gap-2.5">
                <button 
                  type="button"
                  className="rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-xs font-semibold text-slate-300 hover:bg-white/10 hover:text-white transition" 
                  onClick={() => setShowConfirm(false)}
                >
                  Cancelar
                </button>
                <button 
                  type="button"
                  className="rounded-xl bg-violet-600 px-5 py-2.5 text-xs font-semibold text-white shadow-lg shadow-violet-600/30 hover:bg-violet-500 transition active:scale-95" 
                  onClick={confirmRun}
                >
                  Confirmar e Limpar Agora
                </button>
              </div>
            </div>
          </div>
      )}

      <style>{`
        @keyframes scanPulse {
          0%, 100% { transform: translateX(-120%); opacity: .35; }
          50% { transform: translateX(220%); opacity: 1; }
        }
      `}</style>
    </div>
  );
}
