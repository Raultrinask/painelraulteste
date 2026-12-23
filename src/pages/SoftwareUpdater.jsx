import { panelRead, dropRead, peekPanelRead } from "../lib/panelReads.mjs";
import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import TabLoading from "../components/TabLoading.jsx";
import VirtualList from "../components/VirtualList.jsx";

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

  if (name === "download") {
    return (
      <svg {...common}>
        <path d="M12 3v12" />
        <path d="m7 10 5 5 5-5" />
        <path d="M5 21h14" />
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

  if (name === "package") {
    return (
      <svg {...common}>
        <path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z" />
        <path d="m4 7.5 8 4.5 8-4.5" />
        <path d="M12 12v9" />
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

  return null;
}

export default function SoftwareUpdater() {
  const [apps, setApps] = useState([]);
  const [scanning, setScanning] = useState(true);
  const [error, setError] = useState(null);
  const [selected, setSelected] = useState(new Set());
  const [search, setSearch] = useState("");
  const [updating, setUpdating] = useState({});
  const [message, setMessage] = useState(null);
  const isMountedRef = useRef(true);

  /*
   * Normaliza e remove duplicados retornados pelo Winget.
   *
   * Alguns componentes/runtime podem aparecer mais de uma vez
   * no resultado bruto. Como o restante da página usa app.id
   * como identificador, manter IDs duplicados causaria problemas
   * tanto no React quanto na seleção/atualização.
   */
  const normalizeApps = useCallback((list) => {
    if (!Array.isArray(list)) {
      return [];
    }

    const unique = new Map();

    for (const rawApp of list) {
      if (!rawApp || typeof rawApp !== "object") {
        continue;
      }

      const id = String(rawApp.id ?? "").trim();

      /*
       * Sem ID não temos uma forma confiável de selecionar ou
       * atualizar o aplicativo através do handler software:update.
       */
      if (!id) {
        continue;
      }

      const app = {
        ...rawApp,
        id,
        name: rawApp.name
          ? String(rawApp.name)
          : id,
        currentVersion: rawApp.currentVersion
          ? String(rawApp.currentVersion)
          : "",
        newVersion: rawApp.newVersion
          ? String(rawApp.newVersion)
          : "",
        source: rawApp.source
          ? String(rawApp.source)
          : "",
        type: rawApp.type
          ? String(rawApp.type).toLowerCase()
          : "",
      };

      /*
       * Se o mesmo ID aparecer várias vezes, mantemos somente
       * uma entrada.
       *
       * Se existir uma entrada com versão nova válida, damos
       * preferência a ela.
       */
      const existing = unique.get(id);

      if (!existing) {
        unique.set(id, app);
        continue;
      }

      const existingNewVersion = existing.newVersion?.trim();
      const currentNewVersion = app.newVersion?.trim();

      if (!existingNewVersion && currentNewVersion) {
        unique.set(id, app);
      }
    }

    return Array.from(unique.values());
  }, []);

  const scan = useCallback(async (force=true) => {
    if (!window.api?.invoke) {
      setScanning(false);
      setError("A API do aplicativo não está disponível.");
      return;
    }

    const known = force ? null : peekPanelRead("software:scan");
    setScanning(!known);
    setError(null);
    setMessage(null);
    setSelected(new Set());

    try {
      if (known) setApps(normalizeApps(Array.isArray(known) ? known : known.items || known.data));
      const resp = await panelRead("software:scan", undefined, force);

      if (resp?.ok === false) {
        throw new Error(resp.error || "O Winget nao conseguiu concluir a verificacao.");
      }

      const rawList = Array.isArray(resp)
        ? resp
        : resp?.items || resp?.data || [];

      const list = normalizeApps(rawList);

      if (!isMountedRef.current) return;
      setApps(list);

      if (list.length === 0) {
        setMessage({
          type: "success",
          text: "Todos os aplicativos estão atualizados.",
        });
      }
    } catch (e) {
      setError(
        e?.message ||
          "Erro ao verificar atualizações."
      );
    } finally {
      if (isMountedRef.current) setScanning(false);
    }
  }, [normalizeApps]);

  useEffect(() => {
    isMountedRef.current = true;
    scan(false);
    return () => {
      isMountedRef.current = false;
    };
  }, [scan]);

  const updateApp = useCallback(async (app) => {
    if (!window.api?.invoke) {
      setScanning(false);
      setMessage({
        type: "error",
        text: "A API do aplicativo não está disponível.",
      });
      return;
    }

    if (!app?.id) {
      setMessage({
        type: "error",
        text: "Aplicativo inválido: ID não encontrado.",
      });
      return;
    }

    const appId = String(app.id);

    setUpdating((prev) => ({
      ...prev,
      [appId]: "running",
    }));

    setMessage(null);

    try {
      const resp = await window.api.invoke(
        "software:update",
        appId
      );

      if (
        resp?.success === false ||
        resp?.error
      ) {
        throw new Error(
          resp?.error ||
            "Falha na atualização."
        );
      }

      setUpdating((prev) => ({
        ...prev,
        [appId]: "done",
      }));

      setMessage({
        type: "success",
        text: `${app.name || appId} atualizado com sucesso.`,
      });
    } catch (e) {
      setUpdating((prev) => ({
        ...prev,
        [appId]: "error",
      }));

      setMessage({
        type: "error",
        text: `${app.name || appId}: ${
          e?.message || "falhou"
        }`,
      });
    }
  }, []);

  const updateSelected = useCallback(async () => {
    if (selected.size === 0) {
      return;
    }

    /*
     * Transformamos o Set em array para evitar qualquer
     * alteração inesperada durante o processo assíncrono.
     */
    const ids = Array.from(selected);

    for (const id of ids) {
      const app = apps.find(
        (item) => item.id === id
      );

      if (app) {
        await updateApp(app);
      }
    }

    setSelected(new Set());

    /*
     * Dá tempo para o Winget finalizar antes de consultar
     * novamente a lista de atualizações.
     */
    dropRead("software:scan","apps:list","uninstaller:scan");
    setTimeout(() => {
      scan();
    }, 1000);
  }, [selected, apps, updateApp, scan]);

  const toggle = useCallback((id) => {
    if (!id) {
      return;
    }

    setSelected((prev) => {
      const next = new Set(prev);

      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }

      return next;
    });
  }, []);

  const filtered = useMemo(() => {
    const q = search
      .toLowerCase()
      .trim();

    if (!q) {
      return apps;
    }

    return apps.filter((app) =>
      `${app.name || ""} ${app.id || ""} ${
        app.source || ""
      }`
        .toLowerCase()
        .includes(q)
    );
  }, [apps, search]);

  const majorCount = useMemo(
    () =>
      apps.filter(
        (app) =>
          (app.type || "").toLowerCase() ===
          "major"
      ).length,
    [apps]
  );

  const minorCount = useMemo(
    () =>
      apps.filter(
        (app) =>
          (app.type || "").toLowerCase() ===
          "minor"
      ).length,
    [apps]
  );

  const patchCount = useMemo(
    () =>
      apps.filter(
        (app) =>
          (app.type || "").toLowerCase() ===
          "patch"
      ).length,
    [apps]
  );

  if(scanning) return <TabLoading heading="Software Updater" title="Verificando atualizações" message="Consultando os aplicativos disponíveis pelo Winget…"/>;
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">
            Software Updater
          </h1>

          <p className="text-steel-400 text-sm">
            Atualizações de aplicativos via Winget
          </p>
        </div>

        <div className="flex gap-3">
          <button
            type="button"
            className="panel-scan-action"
            onClick={() => scan(true)}
            disabled={scanning}
          >
            <Icon name="refresh" size={17}/> Verificar atualizações
          </button>

          <button
            type="button"
            className="btn btn-primary text-xs"
            onClick={updateSelected}
            disabled={
              scanning ||
              selected.size === 0
            }
          >
            Atualizar Selecionados (
            {selected.size})
          </button>
        </div>
      </div>

      {/* Error */}
      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 flex items-start gap-3">
          <Icon
            name="x"
            size={16}
            className="text-rose-400 mt-0.5 shrink-0"
          />

          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-rose-300">
              Falha ao verificar atualizações
            </p>

            <p className="text-xs text-rose-400/80 mt-0.5 break-words">
              {error}
            </p>
          </div>

          <button
            type="button"
            onClick={() =>
              setError(null)
            }
            className="text-rose-400 hover:text-rose-300 text-xs shrink-0"
          >
            Fechar
          </button>
        </div>
      )}

      {/* Message */}
      {message && (
        <div
          className={`rounded-xl border px-4 py-3 flex items-center gap-3 ${
            message.type === "success"
              ? "border-emerald-500/30 bg-emerald-500/10"
              : "border-rose-500/30 bg-rose-500/10"
          }`}
        >
          <Icon
            name={
              message.type === "success"
                ? "check"
                : "x"
            }
            size={16}
            className={
              message.type === "success"
                ? "text-emerald-400"
                : "text-rose-400"
            }
          />

          <p
            className={`text-sm ${
              message.type === "success"
                ? "text-emerald-300"
                : "text-rose-300"
            }`}
          >
            {message.text}
          </p>

          <button
            type="button"
            onClick={() =>
              setMessage(null)
            }
            className="ml-auto text-steel-400 hover:text-white text-xs"
          >
            Fechar
          </button>
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-3 gap-4">
        {[
          {
            label: "Major Updates",
            value: majorCount,
            color: "text-rose-500",
          },
          {
            label: "Minor Updates",
            value: minorCount,
            color: "text-amber-500",
          },
          {
            label: "Patches",
            value: patchCount,
            color: "text-emerald-500",
          },
        ].map((stat) => (
          <div
            key={stat.label}
            className="card p-4"
          >
            <p className="text-[10px] text-steel-500 uppercase tracking-wider">
              {stat.label}
            </p>

            <p
              className={`text-3xl font-bold ${stat.color} mt-1`}
            >
              {stat.value}
            </p>
          </div>
        ))}
      </div>

      {/* Search */}
      <div className="relative">
        <Icon
          name="search"
          size={14}
          className="absolute left-3 top-1/2 -translate-y-1/2 text-steel-500"
        />

        <input
          type="text"
          value={search}
          onChange={(e) =>
            setSearch(e.target.value)
          }
          placeholder="Buscar aplicativo…"
          className="w-full bg-ink-900/60 border border-ink-800 rounded-xl pl-9 pr-4 py-2.5 text-sm text-white placeholder-steel-500 focus:outline-none focus:border-blue-500/50 transition-colors"
        />
      </div>

      {/* List */}
      {filtered.length === 0 ? (
        <div className="card p-12 flex flex-col items-center justify-center gap-3">
          <Icon
            name="check"
            size={32}
            className="text-emerald-400"
          />

          <p className="text-sm text-steel-400">
            {apps.length === 0
              ? "Nenhuma atualização disponível"
              : "Nenhum resultado para a busca"}
          </p>
        </div>
      ) : (
        <VirtualList
          items={filtered}
          estimateSize={74}
          itemGap={12}
          maxHeight="560px"
          getItemKey={(app, idx) =>
            [app.id, app.name, app.currentVersion, app.newVersion, idx]
              .map((value) => String(value ?? ""))
              .join("|")
          }
          renderItem={(app) => {
            const st = updating[app.id];
            const isSelected = selected.has(app.id);

            return (
              <div
                className={`card p-4 transition-all duration-200 ${
                  isSelected
                    ? "border-blue-500/40 bg-blue-500/5"
                    : "border-ink-800"
                }`}
              >
                <div className="flex items-center gap-4">
                  {/* Selection */}
                  <button
                    type="button"
                    onClick={() => toggle(app.id)}
                    className={`w-5 h-5 rounded border flex items-center justify-center shrink-0 transition-colors ${
                      isSelected
                        ? "bg-blue-500 border-blue-500"
                        : "border-ink-700 hover:border-blue-500/50"
                    }`}
                    aria-pressed={isSelected}
                    aria-label={`Selecionar ${app.name || app.id}`}
                  >
                    {isSelected && (
                      <Icon name="check" size={12} className="text-white" />
                    )}
                  </button>

                  {/* App Icon */}
                  <div className="p-2 rounded-lg bg-ink-800 text-steel-400 shrink-0">
                    <Icon name="package" size={16} />
                  </div>

                  {/* App Information */}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-white truncate">
                      {app.name || app.id}
                    </p>

                    <p className="text-xs text-steel-500 truncate">
                      {app.currentVersion || "?"}
                      <span className="text-steel-600 mx-1">→</span>
                      <span className="text-blue-400">{app.newVersion || "?"}</span>
                      {app.source && (
                        <span className="ml-2 text-steel-600">via {app.source}</span>
                      )}
                    </p>
                  </div>

                  {/* Update Button */}
                  <button
                    type="button"
                    className={`btn text-xs py-1.5 px-3 shrink-0 ${
                      st === "done"
                        ? "btn-ghost text-emerald-400 border-emerald-500/40"
                        : st === "error"
                        ? "btn-ghost text-rose-400 border-rose-500/40"
                        : "btn-primary"
                    }`}
                    onClick={() => updateApp(app)}
                    disabled={st === "running"}
                  >
                    {st === "running" ? (
                      <svg
                        className="animate-spin h-3.5 w-3.5"
                        viewBox="0 0 24 24"
                        fill="none"
                        aria-hidden="true"
                      >
                        <circle
                          className="opacity-25"
                          cx="12"
                          cy="12"
                          r="10"
                          stroke="currentColor"
                          strokeWidth="4"
                        />
                        <path
                          className="opacity-75"
                          fill="currentColor"
                          d="M4 12a8 8 0 018-8v8H4z"
                        />
                      </svg>
                    ) : st === "done" ? (
                      <Icon name="check" size={14} />
                    ) : st === "error" ? (
                      <>
                        <Icon name="x" size={14} className="mr-1" />
                        Tentar novamente
                      </>
                    ) : (
                      <>
                        <Icon name="download" size={14} className="mr-1" />
                        Atualizar
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          }}
        />
      )}
    </div>
  );
}
