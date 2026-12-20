const { runPowerShell } = require("./_runner.cjs");

// ==========================================================
// TAREFAS DE LIMPEZA
// ==========================================================

const TASKS = {
  temp_user: {
    id: "temp_user",
    label: "Temp do usuário",
    category: "leve",
    risk: "baixo"
  },

  temp_windows: {
    id: "temp_windows",
    label: "Temp do Windows (C:\\Windows\\Temp)",
    category: "leve",
    risk: "baixo"
  },

  gpu_cache: {
    id: "gpu_cache",
    label: "Cache de Shaders da GPU (Troubleshooting)",
    category: "troubleshooting",
    troubleshooting: true,
    warning: "Limpar Shader Cache pode causar travamentos (stuttering) temporários enquanto os jogos recompilam shaders.",
    risk: "medio"
  },

  recycle_bin: {
    id: "recycle_bin",
    label: "Esvaziar Lixeira",
    category: "leve",
    risk: "medio"
  },

  thumbnail_cache: {
    id: "thumbnail_cache",
    label: "Cache de miniaturas",
    category: "media",
    risk: "baixo"
  },

  dns_cache: {
    id: "dns_cache",
    label: "Cache DNS",
    category: "media",
    risk: "baixo"
  },

  windows_update: {
    id: "windows_update",
    label: "Cache Windows Update",
    category: "media",
    risk: "medio"
  },

  recent_files: {
    id: "recent_files",
    label: "Arquivos recentes",
    category: "media",
    risk: "baixo"
  },

  error_reports: {
    id: "error_reports",
    label: "Relatórios de erros (WER)",
    category: "media",
    risk: "baixo"
  },

  event_logs: {
    id: "event_logs",
    label: "Logs de Eventos do Windows",
    category: "profunda",
    risk: "medio"
  },

  delivery_optim: {
    id: "delivery_optim",
    label: "Cache Delivery Optimization",
    category: "profunda",
    risk: "medio"
  },

  driverstore_old: {
    id: "driverstore_old",
    label: "DriverStore antigos (análise)",
    category: "profunda",
    risk: "alto"
  },

  dism_cleanup: {
    id: "dism_cleanup",
    label: "DISM /Component Cleanup",
    category: "profunda",
    risk: "alto"
  },

  // ========================================================
  // NAVEGADORES
  // IDs alinhados com as tarefas REAIS do cleanup.ps1
  // ========================================================

  chrome_cache: {
    id: "browser_chrome_cache",
    label: "Google Chrome — Cache",
    category: "media",
    risk: "baixo"
  },

  edge_cache: {
    id: "browser_edge_cache",
    label: "Microsoft Edge — Cache",
    category: "media",
    risk: "baixo"
  },

  firefox_cache: {
    id: "browser_firefox_cache",
    label: "Mozilla Firefox — Cache",
    category: "media",
    risk: "baixo"
  },

  // ========================================================
  // APLICATIVOS
  // ========================================================

  discord_cache: {
    id: "app_discord_cache",
    label: "Discord — Cache",
    category: "media",
    risk: "baixo"
  },

  discord_ptb_cache: {
    id: "app_discord_ptb_cache",
    label: "Discord PTB — Cache",
    category: "media",
    risk: "baixo"
  },

  steam_htmlcache: {
    id: "app_steam_cache",
    label: "Steam — Cache Web",
    category: "media",
    risk: "baixo"
  },

  // ========================================================
  // GAMING
  // ========================================================

  epic_webcache: {
    id: "app_epic_cache",
    label: "Epic Games Launcher — Web Cache",
    category: "media",
    risk: "baixo"
  },

  dx_shader_cache: {
    id: "gpu_cache",
    label: "DirectX Shader Cache (Troubleshooting)",
    category: "troubleshooting",
    troubleshooting: true,
    warning: "Limpar Shader Cache pode causar stutters temporários durante recompilação de shaders.",
    risk: "medio"
  },

  // ========================================================
  // ALIASES — IDs retornados pelo scan-cleanup.ps1 que
  // correspondem a tarefas reais do cleanup.ps1
  // ========================================================

  nvidia_cache: {
    id: "gpu_cache",
    label: "Cache NVIDIA (DX/GL/Compute — Troubleshooting)",
    category: "troubleshooting",
    troubleshooting: true,
    risk: "medio"
  },

  amd_cache: {
    id: "gpu_cache",
    label: "Cache AMD (DX/GL/VK — Troubleshooting)",
    category: "troubleshooting",
    troubleshooting: true,
    risk: "medio"
  },

  thumbnails: {
    id: "thumbnail_cache",
    label: "Cache de miniaturas",
    category: "media",
    risk: "baixo"
  },

  win_update: {
    id: "windows_update",
    label: "Cache do Windows Update",
    category: "media",
    risk: "medio"
  },

  teams_cache: {
    id: "app_teams_cache",
    label: "Microsoft Teams — Cache",
    category: "media",
    risk: "baixo"
  },

  brave_cache: {
    id: "browser_brave_cache",
    label: "Brave — Cache",
    category: "media",
    risk: "baixo"
  },

  opera_cache: {
    id: "browser_opera_cache",
    label: "Opera — Cache",
    category: "media",
    risk: "baixo"
  }
};

const TASKS_BY_ID = Object.fromEntries(
  Object.values(TASKS).map((task) => [task.id, task])
);

const activeRuns = new Set();
const activeScans = new Set();

function normalizeSelectionIds(ids = []) {
  const seen = new Set();
  const result = [];

  for (const raw of ids || []) {
    const value = String(raw ?? "").trim();
    if (!value) continue;

    const direct = TASKS_BY_ID[value];
    if (direct && !seen.has(direct.id)) {
      seen.add(direct.id);
      result.push(direct.id);
      continue;
    }

    const byKey = TASKS[value];
    if (byKey && !seen.has(byKey.id)) {
      seen.add(byKey.id);
      result.push(byKey.id);
      continue;
    }

    const aliasMatch = Object.values(TASKS).find(
      (task) => task.id === value || task.label === value
    );

    if (aliasMatch && !seen.has(aliasMatch.id)) {
      seen.add(aliasMatch.id);
      result.push(aliasMatch.id);
    }
  }

  return result;
}

// ==========================================================
// PERFIS
// ==========================================================

function tasksForLevel(level) {
  switch (String(level || "leve").toLowerCase()) {
    case "media":
      return Object.values(TASKS).filter((task) =>
        ["leve", "media"].includes(task.category)
      );

    case "profunda":
      return Object.values(TASKS).filter(
        (task) => task.category !== "troubleshooting"
      );

    case "leve":
    default:
      return Object.values(TASKS).filter(
        (task) => task.category === "leve"
      );
  }
}

// ==========================================================
// NORMALIZAÇÃO DO RESULTADO DO SCAN
// ==========================================================

// Normaliza um item do scan para o formato completo esperado pela UI:
// id, label, files, bytes + aliases (sizeBytes, fileCount, taskId, path)
function normalizeScanItem(item) {
  const id = String(item?.id || item?.Id || "");
  const files = Number(item?.files ?? item?.Files ?? item?.fileCount ?? item?.count ?? 0);
  const bytes = Number(item?.bytes ?? item?.Bytes ?? item?.sizeBytes ?? item?.size ?? 0);

  return {
    id,
    label: String(item?.label || item?.Label || "Item"),
    files,
    bytes,
    // Aliases para compatibilidade com a UI existente
    sizeBytes: bytes,
    fileCount: files,
    category: item?.category,
    taskId: normalizeSelectionIds([item?.taskId || item?.TaskId || id])[0] || null,
    path: item?.path || item?.Path || "",
    risk: item?.risk || null
  };
}

function normalizeScanResult(parsed, category) {
  // O PowerShell normalmente deve retornar um objeto.
  // Mantemos suporte a array para compatibilidade.
  if (Array.isArray(parsed)) {
    const items = parsed.map(normalizeScanItem);

    const totalFiles = items.reduce(
      (sum, item) => sum + item.files,
      0
    );

    const totalBytes = items.reduce(
      (sum, item) => sum + item.bytes,
      0
    );

    const result = {
      ok: true,
      category,
      totalItems: items.length,
      totalFiles,
      totalBytes,
      items
    };

    // Campo data esperado pela UI (Cleanup.jsx usa result.data)
    result.data = {
      items,
      totalItems: items.length,
      totalFiles,
      totalBytes
    };

    return result;
  }

  const rawItems = Array.isArray(parsed?.items)
    ? parsed.items
    : [];

  const items = rawItems.map(normalizeScanItem);

  const result = {
    ok: parsed?.ok !== false,
    category: String(parsed?.category || category),
    totalItems: Number(parsed?.totalItems ?? items.length),
    totalFiles: Number(
      parsed?.totalFiles ??
        items.reduce((sum, item) => sum + item.files, 0)
    ),
    totalBytes: Number(
      parsed?.totalBytes ??
        items.reduce((sum, item) => sum + item.bytes, 0)
    ),
    items
  };

  // Campo data esperado pela UI (Cleanup.jsx usa result.data)
  result.data = {
    items: result.items,
    totalItems: result.totalItems,
    totalFiles: result.totalFiles,
    totalBytes: result.totalBytes
  };

  return result;
}

// ==========================================================
// REGISTRO DOS HANDLERS
// ==========================================================

function registerCleanupHandlers(ipcMain, getScriptPath) {
  if (!ipcMain || typeof ipcMain.handle !== "function") {
    throw new TypeError("ipcMain inválido.");
  }

  if (typeof getScriptPath !== "function") {
    throw new TypeError("getScriptPath inválido.");
  }

  // ========================================================
  // SCAN
  // Apenas leitura. NÃO remove nada.
  // ========================================================

  // Updated handler to accept an argument object { category, level }
  // This prevents the "[object Object]" issue when the frontend sends a payload.
  ipcMain.handle(
    "cleanup:scan",
    async (_event, args = {}) => {
      // Support both legacy string payloads and the new object payload.
      const rawCategory = typeof args === "string" ? args : args.category;
      const safeCategory = String(rawCategory || "all")
        .trim()
        .toLowerCase();

      const allowedCategories = new Set([
        "all",
        "complete",
        "troubleshooting",
        "sistema",
        "navegadores",
        "aplicativos",
        "gaming",
        "lixeira"
      ]);

      if (!allowedCategories.has(safeCategory)) {
        return {
          ok: false,
          error: `Categoria de limpeza inválida: ${safeCategory}`
        };
      }

      try {
        const runner = runPowerShell(
          "scan-cleanup.ps1",
          ["-Category", safeCategory],
          { channel: "cleanup-scan", timeoutMs: 180 * 1000 }
        );
        activeScans.add(runner);

        const result = await runner.promise.finally(() => activeScans.delete(runner));
        const { stdout, stderr } = result;

        if (!result.ok) {
          if (result.code === 124) {
            throw new Error("O scan excedeu o limite de 3 minutos. Tente novamente.");
          }
          if (result.cancelled) {
            throw new Error("O scan foi cancelado.");
          }
          throw new Error(
            String(stderr || "").trim() ||
              "Não foi possível iniciar o PowerShell para analisar os arquivos."
          );
        }

        const raw = String(stdout || "").trim();

        // stderr may contain warnings without being a failure.
        if (!raw && stderr) {
          throw new Error(String(stderr).trim());
        }

        if (!raw) {
          return {
            ok: true,
            category: safeCategory,
            totalItems: 0,
            totalFiles: 0,
            totalBytes: 0,
            items: []
          };
        }

        let parsed;
        try {
          parsed = JSON.parse(raw);
        } catch (parseError) {
          return {
            ok: false,
            error: "O scan retornou dados inválidos.",
            details: raw.slice(0, 4000),
            parseError: parseError.message
          };
        }

        // O script pode sinalizar categoria inválida via JSON (ok=false).
        // Propagamos o erro sem mascarar.
        if (parsed && parsed.ok === false) {
          return {
            ok: false,
            error: String(parsed.error || "Categoria de limpeza inválida."),
            category: safeCategory
          };
        }

        return normalizeScanResult(parsed, safeCategory);
      } catch (error) {
        console.error("[Cleanup Scan Error]", error);
        return {
          ok: false,
          error: error?.message || String(error)
        };
      }
    }
  );

  // ========================================================
  // LISTA DE TAREFAS
  // ========================================================

  ipcMain.handle("cleanup:list", () => ({
    ok: true,
    tasks: Object.values(TASKS),
    data: Object.values(TASKS),
    byLevel: {
      leve: tasksForLevel("leve").map((task) => task.id),
      media: tasksForLevel("media").map((task) => task.id),
      profunda: tasksForLevel("profunda").map((task) => task.id)
    }
  }));

  ipcMain.handle("cleanup:get", () => ({
    ok: true,
    tasks: Object.values(TASKS),
    data: Object.values(TASKS),
    byLevel: {
      leve: tasksForLevel("leve").map((task) => task.id),
      media: tasksForLevel("media").map((task) => task.id),
      profunda: tasksForLevel("profunda").map((task) => task.id)
    }
  }));

  ipcMain.handle("get-cleanup-tasks", () => ({
    ok: true,
    tasks: Object.values(TASKS),
    data: Object.values(TASKS),
    byLevel: {
      leve: tasksForLevel("leve").map((task) => task.id),
      media: tasksForLevel("media").map((task) => task.id),
      profunda: tasksForLevel("profunda").map((task) => task.id)
    }
  }));

  // ========================================================
  // EXECUÇÃO DA LIMPEZA
  // ========================================================

  ipcMain.handle(
    "cleanup:run",
    async (_event, payload = {}) => {
      let level = "leve";
      let ids = [];

      try {
        level = String(
          payload?.level || "leve"
        ).toLowerCase();

        const selected = Array.isArray(payload?.selected)
          ? payload.selected
          : [];

        ids = normalizeSelectionIds(selected);

      } catch (error) {
        return {
          ok: false,
          error:
            "Parâmetros inválidos: " +
            (error?.message || String(error))
        };
      }

      if (!ids.length) {
        return {
          ok: false,
          error: "Nenhuma tarefa válida selecionada."
        };
      }

      // Retorna imediatamente. A execução continua em background
      // e envia progresso pelo evento cleanup:run:progress.
      setImmediate(async () => {
        const results = [];

        const send = (data) => {
          const win =
            typeof getScriptPath === "function"
              ? null
              : null;

          // getWin não faz parte da assinatura deste handler.
          // O renderer recebe os eventos pelo módulo runner/handler
          // quando disponível; para manter compatibilidade, usamos
          // ipcMain.webContents? Não existe API global segura aqui.
          // Portanto o envio direto é feito usando a janela descoberta
          // a partir do BrowserWindow do Electron.
          try {
            const { BrowserWindow } = require("electron");
            const windows = BrowserWindow.getAllWindows();
            const targetWindow = windows.find(
              (window) =>
                window &&
                !window.isDestroyed()
            );

            if (targetWindow) {
              targetWindow.webContents.send(
                "cleanup:run:progress",
                data
              );
            }
          } catch (_) {}
        };

        try {
          send({
            phase: "start",
            total: ids.length
          });

          for (let i = 0; i < ids.length; i++) {
            const id = ids[i];
            const task = TASKS_BY_ID[id] || TASKS[id];

            if (!task) {
              results.push({
                id,
                ok: false,
                skipped: true
              });

              send({
                phase: "task:done",
                id,
                code: -1
              });

              continue;
            }

            send({
              phase: "task:start",
              id,
              label: task.label,
              index: i + 1,
              total: ids.length
            });

            const runner = runPowerShell(
              "cleanup.ps1",
              [
                "-Task",
                task.id,
                "-Level",
                level
              ],
              {
                channel: "cleanup",
                timeoutMs: 5 * 60 * 1000,
                onProgress: (_ch, evt) => {
                  if (evt?.type === "stdout" || evt?.type === "stderr") {
                    send({
                      phase: "task:log",
                      id,
                      text: String(evt.text || "")
                    });
                  }
                }
              }
            );

            activeRuns.add(runner);

            const result = await runner.promise;
            activeRuns.delete(runner);

            // Extrai a última linha útil do stdout como detail real
            const lastLine = String(result?.stdout || "")
              .trim()
              .split("\n")
              .filter((l) => l.trim())
              .pop() || "";

            results.push({
              id,
              label: task.label,
              code: Number(result?.code ?? -1),
              ok: Boolean(result?.ok)
            });

            send({
              phase: "task:done",
              id,
              code: Number(result?.code ?? -1),
              detail: lastLine
            });

            if (result?.cancelled) break;
          }

          send({
            phase: "done",
            results
          });
        } catch (error) {
          const message =
            error?.message ||
            String(error);

          send({
            phase: "done",
            results,
            error: message
          });
        } finally {
          activeRuns.clear();
        }
      });

      return {
        ok: true,
        queued: ids.length,
        level
      };
    }
  );

  // ========================================================
  // CANCELAR
  // ========================================================

  ipcMain.handle(
    "cleanup:cancel",
    () => {
      for (const runner of activeScans) {
        if (typeof runner.cancel === "function") runner.cancel();
      }

      for (const runner of activeRuns) {
        if (typeof runner.cancel === "function") runner.cancel();
      }

      return {
        ok: true,
        message: activeRuns.size || activeScans.size
          ? "Cancelamento solicitado."
          : "Nenhuma limpeza em execução."
      };
    }
  );
}

module.exports = {
  registerCleanupHandlers,
  TASKS,
  TASKS_BY_ID,
  normalizeSelectionIds
};
