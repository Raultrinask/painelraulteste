const { runPowerShell } = require("./_runner.cjs");
const os = require("os");
const fs = require("fs");
const path = require("path");

const {inspectBackup, withBackup} = require("./tweakSnapshots.cjs");
const MAX_AUDIT_BYTES = 512 * 1024;

function getUserDataDir() {
  try {
    const { app } = require("electron");
    if (app && typeof app.getPath === "function") {
      return app.getPath("userData");
    }
  } catch (_) {}
  return path.join(process.env.APPDATA || path.join(os.homedir(), ".config"), "painel-otimizador-windows");
}

function getOptimizationBackupDir() {
  const dir = path.join(getUserDataDir(), "optimization-backups");
  if (!fs.existsSync(dir)) {
    try { fs.mkdirSync(dir, { recursive: true }); } catch (_) {}
  }
  return dir;
}

function getSnapshotDir() {
  const dir = path.join(getUserDataDir(), "backups", "snapshots");
  if (!fs.existsSync(dir)) {
    try { fs.mkdirSync(dir, { recursive: true }); } catch (_) {}
  }
  return dir;
}

function rotateIfOversizedSync(filePath) {
  try {
    if (fs.existsSync(filePath) && fs.statSync(filePath).size > MAX_AUDIT_BYTES) {
      fs.renameSync(filePath, `${filePath}.old`);
    }
  } catch (_) {}
}

function writeTweakAuditLog(entry) {
  try {
    const backupDir = getOptimizationBackupDir();
    const auditLogFile = path.join(backupDir, "tweaks-audit.log");
    const auditJsonlFile = path.join(backupDir, "tweaks-audit.jsonl");

    rotateIfOversizedSync(auditLogFile);
    rotateIfOversizedSync(auditJsonlFile);

    const humanLine = `[${entry.timestamp}] STATUS=${entry.status} | TWEAK=${entry.tweakId} (${entry.tweakTitle || "N/A"}) | ACTION=${entry.action} | EXIT_CODE=${entry.code} | DURACAO=${entry.durationMs || 0}ms | DETALHES=${entry.message || "OK"}\n`;

    fs.appendFileSync(auditLogFile, humanLine, "utf8");
    fs.appendFileSync(auditJsonlFile, JSON.stringify(entry) + "\n", "utf8");
  } catch (logErr) {
    console.error("[Tweak Audit Log Error]", logErr);
  }
}

const TWEAKS = [
  { id: "disable_gamebar",              title: "Desativar atalho da Game Bar",                  category: "GAMES",      risk: "baixo",  description: "Impede que o botão Xbox do controle abra a Game Bar. A gravação tem um ajuste separado." },
  { id: "disable_gamebar_recording",    title: "Desativar gravação em segundo plano (Game DVR)", category: "GAMES", risk: "baixo",  description: "Desliga a captura automática em segundo plano feita pelo Game DVR." },
  { id: "disable_telemetry",            title: "Reduzir telemetria do Windows",            category: "SISTEMA",    risk: "medio",  description: "Configura políticas para reduzir a coleta de dados de diagnóstico." },
  { id: "disable_advertising_id",       title: "Desativar ID de anúncio",                  category: "SISTEMA",    risk: "baixo",  description: "Impede que apps usem a Advertising ID para rastreamento." },
  { id: "disable_suggested_content",    title: "Desativar conteúdo sugerido (Settings)",   category: "SISTEMA",    risk: "baixo",  description: "Remove sugestões e anúncios nas Configurações do Windows." },
  { id: "disable_bing_websearch",       title: "Desativar Bing Web Search no Menu Iniciar",category: "SISTEMA",    risk: "baixo",  description: "Desliga buscas online no menu Iniciar." },
  { id: "disable_lockscreen_ads",       title: "Desativar dicas na tela de bloqueio",      category: "SISTEMA",    risk: "baixo",  description: "Remove as dicas e sugestões na tela de bloqueio." },
  { id: "disable_transparency",         title: "Desativar efeitos de transparência",       category: "SISTEMA",    risk: "baixo",  description: "Reduz carga da GPU removendo blur/transparências do sistema." },
  { id: "disable_animations",           title: "Desativar animações de janela",            category: "SISTEMA",    risk: "baixo",  description: "Desliga animações de minimizar/maximizar para resposta visual imediata." },
  { id: "visualfx_performance",         title: "Visual Effects = Performance",             category: "SISTEMA",    risk: "baixo",  description: "Ajusta efeitos visuais priorizando desempenho." },
  { id: "disable_fse",                  title: "Desativar Fullscreen Optimizations (Troubleshooting)", category: "TROUBLESHOOTING", troubleshooting: true, risk: "medio", overlapsWith: "dxgi_flip_model", warning: "Use apenas em jogos antigos com travadas. Em jogos atuais do Windows 11, prefira “Otimizações para jogos em janela”.", description: "Desliga otimizações de tela cheia globalmente (apenas troubleshooting)." },
  { id: "disable_mpo",                  title: "Desativar MPO (Multi-Plane Overlay — Troubleshooting)", category: "TROUBLESHOOTING", troubleshooting: true, risk: "medio", warning: "Pode afetar latência de Flip Model, VRR e HDR no Windows 11 22H2+. Recomendado apenas se você sofre de flickering/tela preta.", description: "Define OverlayTestMode = 5 no DWM para corrigir flickering em drivers específicos." },
  { id: "disable_hpet",                 title: "Remover HPET Forçado no Boot (BCD)",       category: "LATENCIA",   risk: "baixo",  warning: "Correção segura unidirecional: remove 'useplatformclock' caso tenha sido forçado manualmente (nunca reativa HPET no revert).", description: "Garante que o Windows use o timer TSC nativo em vez de HPET forçado no BCD." },
  { id: "system_profile_responsiveness", title: "System Responsiveness (MMCSS)", category: "LATENCIA", risk: "medio", warning: "O Windows trata valores abaixo de 10 como 20. Este ajuste não libera CPU extra.", description: "Preferência antiga de agendamento multimídia. Confira o backup antes de reverter." },
  { id: "system_profile_games", title: "Agendamento multimídia de jogos", category: "LATENCIA", risk: "medio", warning: "A prioridade de GPU do MMCSS não é utilizada pelo Windows. Compare uma mudança por vez.", description: "Altera parâmetros da tarefa Games no MMCSS." },
  { id: "disable_office_telemetry",     title: "Desativar telemetria do Office",           category: "SISTEMA",    risk: "baixo",  description: "Desativa envio de telemetria básica em apps do Microsoft Office." },
  { id: "disable_sysmain",              title: "Desativar SysMain (Superfetch)",           category: "SISTEMA",    risk: "medio",  warning: "Recomendado apenas em SSD/NVMe. Em discos rígidos (HDD), desativar piora o tempo de abertura de programas.", description: "Desliga o serviço SysMain em sistemas com SSD/NVMe." },
  { id: "disable_wsearch",              title: "Desativar Windows Search Indexer",         category: "SISTEMA",    risk: "medio",  warning: "Pesquisas de arquivos no Explorador e Outlook ficarão mais lentas.", description: "Desliga a indexação em segundo plano do Windows Search." },
  { id: "disable_nagle",                title: "Desativar Algoritmo de Nagle (Troubleshooting)", category: "TROUBLESHOOTING", troubleshooting: true, risk: "medio", warning: "Jogos modernos usam UDP e não se beneficiam do Nagle; desativar globalmente pode reduzir o throughput e aumentar tráfego ACK em Wi-Fi.", description: "Define TcpAckFrequency=1 e TCPNoDelay=1 apenas para testes de latência TCP." },
  { id: "disable_mouse_acceleration", title: "Mira sem aceleração do mouse", category: "LATENCIA", risk: "baixo", manualOnly: true, warning: "Muda a sensação do mouse. Dê alguns dias para se acostumar ou desfaça.", description: "Desliga a precisão do ponteiro para o mouse responder sempre igual. Não aumenta FPS." },
  { id: "optimize_keyboard_response",   title: "Resposta Rápida do Teclado",               category: "LATENCIA",   risk: "baixo",  description: "Reduz o atraso inicial (KeyboardDelay=0) e maximiza a taxa de repetição (KeyboardSpeed=31)." },
  { id: "disable_sticky_keys",          title: "Desativar Teclas de Aderência",            category: "LATENCIA",   risk: "baixo",  description: "Desativa atalho de Shift 5x e popups de teclas de aderência e alternância." },
  { id: "disable_usb_selective_suspend",title: "Desativar Suspensão Seletiva USB",         category: "ENERGIA",    risk: "baixo",  description: "Impede o Windows de suspender portas USB de mouses, fones e teclados." },
  { id: "disable_nic_interrupt_moderation", title: "Desativar Moderação de Interrupções de Rede", category: "LATENCIA", risk: "medio", warning: "Em conexões Gigabit/Multi-Gig, desativar aumenta uso de CPU/DPC.", description: "Processa pacotes imediatamente no adaptador de rede quando suportado pelo driver." },
  { id: "disable_nic_eee",              title: "Desativar Energy Efficient Ethernet (EEE)",category: "LATENCIA",   risk: "baixo",  description: "Impede o adaptador de rede cabeado de reduzir energia entre pacotes, quando suportado pelo driver." },
  { id: "disable_wu_p2p",               title: "Desativar Windows Update P2P",             category: "SISTEMA",    risk: "baixo",  description: "Impede o Windows de usar seu upload para enviar atualizações para outros PCs na internet." },
  { id: "classic_context_menu",         title: "Menu de Contexto Clássico (Windows 11)",   category: "SISTEMA",    risk: "baixo",  description: "Restaura o menu de contexto completo clássico no botão direito do Windows 11.", requiresWin11: true },
  { id: "enable_taskbar_end_task",      title: "Opção 'Finalizar Tarefa' na Barra",        category: "SISTEMA",    risk: "baixo",  description: "Adiciona a opção Finalizar Tarefa direto no clique direito dos ícones da barra de tarefas.", requiresWin11Taskbar: true },
  { id: "disable_windows_ai",           title: "Desativar Recursos de IA & Copilot",       category: "SISTEMA",    risk: "baixo",  description: "Desativa políticas do Copilot, Recall e recursos generativos no Bloco de Notas/Paint.", requiresWin11: true },
  { id: "disable_start_recommendations",title: "Ocultar Recomendados no Iniciar",          category: "SISTEMA",    risk: "baixo",  description: "Oculta seções de recomendados no Menu Iniciar via política (edições compatíveis).", requiresWin11: true },
  { id: "disable_wpbt",                 title: "Bloquear Injeção de Bloatware da BIOS (WPBT)", category: "SISTEMA", risk: "baixo", description: "Impede que o Windows execute instaladores injetados pela tabela ACPI WPBT da placa-mãe." },
  { id: "disable_reserved_storage", title: "Desativar armazenamento reservado (DISM)", category: "DISCO", risk: "medio", manualOnly: true, description: "O Windows usa essa reserva para atualizações. O tamanho varia. Desative apenas se precisar de espaço e mantenha espaço livre para atualizar." },
  { id: "dxgi_flip_model", title: "Otimizações para jogos em janela", category: "GPU", risk: "baixo", requiresWin11: true, manualOnly: true, description: "Permite o modelo de apresentação flip em jogos DirectX 10 e 11 compatíveis, em janela ou sem bordas. Reinicie o jogo após mudar." },
  { id: "disable_telemetry_tasks",      title: "Desativar Tarefas de Telemetria do Windows", category: "SISTEMA",    risk: "baixo",  description: "Desativa tarefas agendadas de telemetria (Device Census, NetTrace, DiskDiagnostic)." },
  { id: "detailed_bsod",                title: "Exibir Detalhes Completos na Tela Azul",    category: "SISTEMA",    risk: "baixo",  description: "Exibe parâmetros detalhados na tela de erro crítica facilitando diagnósticos." },
  { id: "powershell_telemetry_optout",  title: "Desativar Telemetria do PowerShell",       category: "SISTEMA",    risk: "baixo",  description: "Define POWERSHELL_TELEMETRY_OPTOUT=1 nas variáveis de ambiente." },
  { id: "disable_cross_device_sync",    title: "Desativar Sincronização Cross-Device",      category: "SISTEMA",    risk: "baixo",  description: "Desativa sincronização em nuvem da área de transferência e experiência compartilhada." },
];

const batchTweaks = require("./batchTweaks.json");
let optInFlight = false;

async function executeTweaks(payload, defaultAction = "apply", getWin) {
  const ids = (payload && Array.isArray(payload.ids))
    ? [...new Set(payload.ids.filter((id) => TWEAKS.some((tweak) => tweak.id === id)))]
    : [];
  const action = defaultAction === "enableShortcut" ? defaultAction
    : defaultAction === "resetDefault" || payload?.action === "resetDefault" ? "resetDefault"
    : payload?.action === "revert" || defaultAction === "revert" ? "revert" : "apply";
  if (action === "enableShortcut" && (ids.length !== 1 || ids[0] !== "disable_gamebar" || payload?.batch)) {
    return {ok:false,error:"O atalho só pode ser alterado individualmente.",results:[]};
  }
  if (action === "resetDefault" && (ids.length !== 1 || payload?.batch)) {
    return {ok:false,error:"A restauração do padrão é executada individualmente.",results:[]};
  }
  if (action === "resetDefault" && ids[0] === "disable_hpet") {
    return {ok:false,error:"O temporizador de inicialização não possui restauração automática segura.",results:[]};
  }
  if (ids.length === 0) return { ok: false, error: "Nenhum ajuste válido foi selecionado.", results: [] };
  if ((ids.length > 1 || payload?.batch === true) && ids.some(id=>!batchTweaks.includes(id))) {
    return {ok:false,error:"Esse ajuste exige análise individual. Nenhuma alteração foi feita.",results:[]};
  }
  if (action === "apply" && getEnrichedTweaks().some(t=>ids.includes(t.id) && !t.compatible)) {
    return {ok:false,error:"Ajuste incompatível. Confira o sistema e os requisitos.",results:[]};
  }
  if (optInFlight) {
    return { ok: false, error: "Já existe uma otimização em execução. Aguarde a conclusão.", results: [] };
  }

  optInFlight = true;
  try {
    const snapshotDir = getSnapshotDir();
    const win = typeof getWin === "function" ? getWin() : null;
    const send = (progress) => {
      if (win && !win.isDestroyed()) {
        try { win.webContents.send("opt:progress", progress); } catch (_) {}
      }
    };

    const results = [];
    send({ phase: "start", total: ids.length, action });
    for (let index = 0; index < ids.length; index += 1) {
      const id = ids[index];
      const tweak = TWEAKS.find((item) => item.id === id);
      const startTime = Date.now();
      send({ phase: "task:start", id, title: tweak?.title || id, index: index + 1, total: ids.length, action });

      try {
        const saved = inspectBackup(snapshotDir,id);
        if (action !== "resetDefault" && saved.backup === "invalid") throw Error("Backup incompatível ou incompleto. O ajuste foi preservado. Confira a aba Recuperação.");
        if (action === "revert" && saved.backup !== "valid" && id !== "disable_reserved_storage")
          throw Error("Sem backup individual para restaurar. O Windows foi mantido como está.");
        if (action === "enableShortcut" && saved.backup !== "missing")
          throw Error("Já existe uma cópia deste ajuste. Atualize a lista.");
        if (action === "apply" && saved.manualGameBar)
          throw Error("Use Desfazer atalho para voltar à configuração anterior.");
        const storage = id === "disable_reserved_storage"
          ? await require("./reservedStorage.cjs").change(action === "revert") : null;
        const result = storage
          ? { ok: storage.ok, code: storage.ok ? 0 : 1, stderr: storage.error }
          : await runPowerShell(
          "optimize.ps1",
          ["-Tweak", id, "-Action", action, "-SnapshotDir", snapshotDir],
          {
            channel: "opt",
            timeoutMs: 60_000,
            onProgress: (_channel, event) => {
              if (event?.text) send({ phase: "task:log", id, text: event.text });
            },
          }
        ).promise;

        const ran = Boolean(result.ok && result.code === 0);
        const audit = await readChecks([id]);
        const check = audit.checks.find(c=>c.id===id) || withBackup(snapshotDir,{id,status:"unknown",message:audit.error});
        const verified = action === "apply" ? check.status==="applied"
          : action === "enableShortcut" || action === "resetDefault" || id === "disable_reserved_storage" ? check.status==="not-applied"
          : check.backup==="missing" && ["applied","not-applied"].includes(check.status);
        const ok = ran && verified;
        let message;
        if (!ran) message = (result.stderr || result.stdout || "O Windows recusou a alteração.").trim().replace(/^[ERRO]s*/i,"");
        else if (!verified) message = check.message || "O Windows não confirmou a alteração. Confira o estado e o backup deste ajuste.";
        else if (action === "resetDefault") message = "Padrão oficial do Windows restaurado.";
        else if (action === "revert") message = check.status==="applied"
          ? "Configuração anterior restaurada. O ajuste já estava ativo." : "Configuração anterior restaurada.";
        else if (action === "enableShortcut") message = "Atalho do botão Xbox ativado. A configuração anterior foi salva.";
        else message = storage?.message || "Ativação confirmada no Windows.";
        const durationMs = Date.now() - startTime;
        const itemResult = { id, ok, code: result.code, message, durationMs, check };
        results.push(itemResult);

        writeTweakAuditLog({
          timestamp: new Date().toISOString(),
          tweakId: id,
          tweakTitle: tweak?.title || id,
          action,
          status: ok ? 1 : 0,
          durationMs,
          code: result.code,
          message,
        });

        send({ phase: "task:done", ...itemResult, action });
      } catch (error) {
        const durationMs = Date.now() - startTime;
        const message = error?.message || String(error);
        const itemResult = { id, ok: false, code: -1, message, durationMs };
        results.push(itemResult);

        writeTweakAuditLog({
          timestamp: new Date().toISOString(),
          tweakId: id,
          tweakTitle: tweak?.title || id,
          action,
          status: 0,
          durationMs,
          code: -1,
          message,
        });

        send({ phase: "task:done", ...itemResult, action });
      }
    }

    const succeeded = results.filter((result) => result.ok).length;
    const failed = results.length - succeeded;
    const response = {
      ok: failed === 0,
      action,
      results,
      error: results.find(item=>!item.ok)?.message,
      summary: `${succeeded} concluído(s), ${failed} com falha.`,
    };
    send({ phase: "done", ...response });
    return response;
  } finally {
    optInFlight = false;
  }
}

function getEnrichedTweaks() {
  const rel = os.release() || "";
  const buildNum = parseInt(rel.split(".")[2] || "0", 10);
  const isWin11 = buildNum >= 22000;

  const {gameBarWarning}=require("./processorProfile.cjs").processorProfile(os.cpus()[0]?.model);
  return TWEAKS.map((tweak) => {
    let compatible = true;
    let compatibilityReason = "Compatível com seu sistema";
    let status = "CONFIRMADO";

    if (tweak.requiresWin11 && !isWin11) {
      compatible = false;
      compatibilityReason = "Exclusivo para Windows 11";
      status = "INCOMPATÍVEL";
    } else if (tweak.requiresWin11Taskbar && buildNum < 23466) {
      compatible = false;
      compatibilityReason = "Requer Windows 11 Build 23466 ou superior";
      status = "INCOMPATÍVEL";
    }

    return {
      ...tweak,
      ...(tweak.id==="disable_gamebar" && gameBarWarning ? {warning:gameBarWarning}:{}),
      manualOnly: !batchTweaks.includes(tweak.id),
      compatible,
      compatibilityReason,
      status,
    };
  });
}

async function readChecks(ids = []) {
    try {
      const result = await runPowerShell("optimization-status.ps1", ids.length ? ["-OnlyIds",ids.join(",")] : [], { timeoutMs: 45_000 }).promise;
      if (!result.ok || result.code !== 0) {
        return {
          ok: false,
          error: (result.stderr || result.stdout || `A consulta terminou com código ${result.code}.`).trim(),
          checks: [],
        };
      }
      const output = String(result.stdout || "").trim().split(/\r?\n/).filter(Boolean).pop();
      if (!output) return { ok: false, error: "A verificação não retornou estados.", checks: [] };
      try {
        const parsed = JSON.parse(output);
        if (!parsed?.ok || !Array.isArray(parsed.checks)) {
          return { ok: false, error: "Formato inválido na resposta de verificação.", checks: [] };
        }
        const dir=getSnapshotDir();
        return {ok:true,checks:parsed.checks.map(c=>withBackup(dir,c))};
      } catch (parseErr) {
        return { ok: false, error: `Erro ao processar resposta JSON: ${parseErr.message}. Saída bruta: ${output}`, checks: [] };
      }
    } catch (error) {
      return { ok: false, error: error?.message || String(error), checks: [] };
    }
}

function registerOptimizationHandlers(ipcMain, getWin) {
  ipcMain.handle("opt:list", () => ({ tweaks: getEnrichedTweaks() }));

  ipcMain.handle("opt:apply", async (_e, payload) => {
    return await executeTweaks(payload, payload?.action || "apply", getWin);
  });

  ipcMain.handle("opt:revert", async (_e, payload) => {
    return await executeTweaks(payload, "revert", getWin);
  });

  ipcMain.handle("opt:status", () => readChecks());
  ipcMain.handle("opt:resetDefault", (_e, payload) => executeTweaks(payload, "resetDefault", getWin));
  ipcMain.handle("opt:enableShortcut", () => executeTweaks({ids:["disable_gamebar"]},"enableShortcut",getWin));

  ipcMain.handle("opt:get-audit-logs", async (_e, payload = {}) => {
    try {
      const limit = Math.min(100, Math.max(5, Number(payload?.limit || 50)));
      const jsonlFile = path.join(getOptimizationBackupDir(), "tweaks-audit.jsonl");
      const raw = await fs.promises.readFile(jsonlFile, "utf8");
      const lines = raw.trim().split(/\r?\n/).filter(Boolean);
      const parsed = lines
        .map((l) => {
          try { return JSON.parse(l); } catch (_) { return null; }
        })
        .filter(Boolean);
      return { ok: true, logs: parsed.slice(-limit).reverse() };
    } catch (err) {
      if (err?.code === "ENOENT") return { ok: true, logs: [] };
      return { ok: false, error: err?.message || String(err), logs: [] };
    }
  });
}

module.exports = { registerOptimizationHandlers, TWEAKS, getSnapshotDir, executeTweaks };
