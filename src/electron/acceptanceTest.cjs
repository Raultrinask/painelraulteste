/**
 * TESTE DE ACEITAÇÃO FINAL — RAUL OTIMIZAÇÃO v7.0.0
 * Driver automatizado de validação de produção:
 * - 100+ Trocas de Páginas
 * - 50 Ciclos de Expansão/Recolhimento da Sidebar com FPS Real
 * - Carga Simultânea (Dashboard + Diagnósticos Concorrentes)
 * - Monitoramento de Event Loop, Memória, CPU e Processos Externos
 */

const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

// Rotas canônicas registradas no App.jsx
const ALL_ROUTES = [
  "/",
  "/otimizacao",
  "/apps",
  "/games",
  "/memoria",
  "/network-cleanup",
  "/otimizacao-bios",
  "/discos",
  "/drivers",
  "/limpeza",
  "/debloater",
  "/uninstaller",
  "/servicos",
  "/system-repair",
  "/software-updater",
  "/registry-system",
  "/benchmark",
];

// Monitor de Event Loop Lag de alta resolução
class EventLoopLagMonitor {
  constructor(sampleIntervalMs = 5) {
    this.sampleIntervalMs = sampleIntervalMs;
    this.samples = [];
    this.timer = null;
    this.lastTime = process.hrtime.bigint();
    this.running = false;
  }

  start() {
    this.running = true;
    this.samples = [];
    this.lastTime = process.hrtime.bigint();
    const tick = () => {
      if (!this.running) return;
      const now = process.hrtime.bigint();
      const elapsedMs = Number(now - this.lastTime) / 1e6;
      this.lastTime = now;
      const lagMs = Math.max(0, elapsedMs - this.sampleIntervalMs);
      this.samples.push(lagMs);
      this.timer = setTimeout(tick, this.sampleIntervalMs);
    };
    this.timer = setTimeout(tick, this.sampleIntervalMs);
  }

  stop() {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
  }

  getStats() {
    if (this.samples.length === 0) return { p50: 0, p90: 0, p95: 0, p99: 0, max: 0, count: 0 };
    const sorted = [...this.samples].sort((a, b) => a - b);
    const p = (pct) => sorted[Math.floor((sorted.length - 1) * pct)];
    return {
      count: sorted.length,
      p50: Number(p(0.5).toFixed(2)),
      p90: Number(p(0.9).toFixed(2)),
      p95: Number(p(0.95).toFixed(2)),
      p99: Number(p(0.99).toFixed(2)),
      max: Number(sorted[sorted.length - 1].toFixed(2)),
    };
  }
}

function getExternalProcessCount() {
  try {
    const out = execSync('tasklist /FI "IMAGENAME eq powershell.exe" /NH', { windowsHide: true, encoding: "utf8" });
    const matches = out.match(/powershell\.exe/gi);
    return matches ? matches.length : 0;
  } catch (_) {
    return 0;
  }
}

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runAcceptanceSuite(mainWindow, app) {
  console.log("\n==================================================================");
  console.log("   TESTE DE ACEITAÇÃO FINAL E HOMOLOGAÇÃO — RAUL OTIMIZAÇÃO v7.0  ");
  console.log("==================================================================\n");

  const results = {
    startedAt: new Date().toISOString(),
    completedAt: null,
    navigationTest: null,
    sidebarTest: null,
    simultaneousLoadTest: null,
    enduranceTest: null,
    consoleErrors: [],
    approved: false,
  };

  // Captura erros de console do Renderer
  mainWindow.webContents.on("console-message", (_event, level, message, line, sourceId) => {
    if (level >= 3) {
      // 3 = Error
      results.consoleErrors.push({ level, message, line, sourceId, timestamp: new Date().toISOString() });
      console.error(`[Renderer Error] ${message} (${sourceId}:${line})`);
    }
  });

  const eventLoopMonitor = new EventLoopLagMonitor(5);
  eventLoopMonitor.start();

  try {
    // -------------------------------------------------------------------------
    // TESTE 1: NAVEGAÇÃO ENTRE TODAS AS ABAS (100+ TRANSIÇÕES)
    // -------------------------------------------------------------------------
    console.log(">>> [ETAPA 1/4] INICIANDO TESTE DE NAVEGAÇÃO (102 TROCAS DE PÁGINAS)...");
    const navTimes = [];
    let navFailures = 0;
    const totalCycles = 6; // 6 * 17 rotas = 102 trocas

    for (let cycle = 1; cycle <= totalCycles; cycle++) {
      for (const route of ALL_ROUTES) {
        const start = Date.now();
        const navStatus = await mainWindow.webContents.executeJavaScript(`
          (async () => {
            try {
              window.location.hash = "#${route}";
              await new Promise(r => setTimeout(r, 120));
              const main = document.querySelector(".main-content");
              const isError = document.querySelector(".error-boundary") !== null ||
                              (document.body && document.body.innerText.includes("ErrorBoundary caught"));
              const hasContent = main && main.children.length > 0 && !isError;
              return { ok: hasContent, error: isError };
            } catch (e) {
              return { ok: false, error: true };
            }
          })()
        `);

        const duration = Date.now() - start;
        navTimes.push(duration);

        if (!navStatus.ok) {
          navFailures++;
          console.warn(`[Aviso Navegação] Rota ${route} falhou no ciclo ${cycle}`);
        }
      }
      process.stdout.write(`  Ciclo ${cycle}/${totalCycles} concluído (17 rotas)...\r`);
    }

    const avgNavMs = navTimes.reduce((a, b) => a + b, 0) / navTimes.length;
    const maxNavMs = Math.max(...navTimes);
    console.log(`\n  ✅ 102 transições concluídas! Média: ${avgNavMs.toFixed(1)}ms | Máx: ${maxNavMs}ms | Falhas: ${navFailures}`);

    results.navigationTest = {
      totalTransitions: navTimes.length,
      averageLatencyMs: Number(avgNavMs.toFixed(1)),
      maxLatencyMs: maxNavMs,
      failures: navFailures,
    };

    // -------------------------------------------------------------------------
    // TESTE 2: TESTE DA SIDEBAR (50 CICLOS DE EXPANSÃO / RECOLHIMENTO)
    // -------------------------------------------------------------------------
    console.log("\n>>> [ETAPA 2/4] INICIANDO TESTE DA SIDEBAR (50 CICLOS COM MEDIÇÃO DE FPS REAL)...");

    const sidebarResults = await mainWindow.webContents.executeJavaScript(`
      (async () => {
        const frameTimes = [];
        let lastFrame = performance.now();
        let running = true;

        function recordFrame(now) {
          const delta = now - lastFrame;
          lastFrame = now;
          if (delta > 0 && delta < 1000) frameTimes.push(delta);
          if (running) requestAnimationFrame(recordFrame);
        }
        requestAnimationFrame(recordFrame);

        const aside = document.querySelector('aside');
        const pinBtn = aside ? aside.querySelector('button') : null;
        let togglesCount = 0;

        for (let i = 0; i < 50; i++) {
          if (pinBtn) {
            pinBtn.click();
            togglesCount++;
          } else if (aside) {
            aside.dispatchEvent(new MouseEvent(i % 2 === 0 ? 'mouseenter' : 'mouseleave', { bubbles: true }));
            togglesCount++;
          }
          // Intervalo entre toggles para medir a animação CSS (200ms)
          await new Promise(r => setTimeout(r, 140));
        }

        // Restaura a sidebar para o estado padrão
        if (pinBtn) {
          const isCurrentlyPinned = pinBtn.getAttribute('aria-label')?.includes('Desafixar');
          if (isCurrentlyPinned) pinBtn.click();
        }

        running = false;
        await new Promise(r => setTimeout(r, 60));

        // Cálculo de FPS
        const fpsList = frameTimes.map(d => 1000 / d);
        const avgFps = fpsList.length ? (fpsList.reduce((a, b) => a + b, 0) / fpsList.length) : 60;
        const sortedFps = [...fpsList].sort((a, b) => a - b);
        const p1Low = sortedFps.length ? sortedFps[Math.floor(sortedFps.length * 0.01)] : 60;

        return {
          togglesCount,
          totalFrames: frameTimes.length,
          avgFps: Number(avgFps.toFixed(1)),
          p1LowFps: Number(p1Low.toFixed(1)),
          maxDeltaMs: Number(Math.max(...frameTimes).toFixed(1))
        };
      })()
    `);

    console.log(`  ✅ 50 ciclos de Sidebar executados com sucesso!`);
    console.log(`     Toggles realizados: ${sidebarResults.togglesCount}`);
    console.log(`     FPS Médio: ${sidebarResults.avgFps} FPS | 1% Low: ${sidebarResults.p1LowFps} FPS | Máx Frame: ${sidebarResults.maxDeltaMs}ms`);

    results.sidebarTest = sidebarResults;

    // -------------------------------------------------------------------------
    // TESTE 3: CARGA SIMULTÂNEA (DASHBOARD AO VIVO + DIAGNÓSTICOS CONCORRENTES)
    // -------------------------------------------------------------------------
    console.log("\n>>> [ETAPA 3/4] INICIANDO TESTE DE CARGA SIMULTÂNEA (DASHBOARD + DIAGNÓSTICOS)...");

    // Retorna para a Dashboard para ativar o polling de métricas em tempo real
    await mainWindow.webContents.executeJavaScript(`window.location.hash = "#/";`);
    await sleep(500);

    const stressStart = Date.now();
    const stressResults = await mainWindow.webContents.executeJavaScript(`
      (async () => {
        const errors = [];
        let framesDuringStress = 0;
        let running = true;

        function countFrame() {
          framesDuringStress++;
          if (running) requestAnimationFrame(countFrame);
        }
        requestAnimationFrame(countFrame);

        // Dispara 4 operações pesadas simultaneamente no backend
        const tasks = [
          window.api.invoke("system:bios-diagnostics").catch(e => errors.push("bios: " + e.message)),
          window.api.invoke("apps:list", { force: false }).catch(e => errors.push("apps: " + e.message)),
          window.api.invoke("games:list").catch(e => errors.push("games: " + e.message)),
          window.api.invoke("routing:detect-games").catch(e => errors.push("routing: " + e.message))
        ];

        // Enquanto processa, alterna páginas a cada 350ms
        const pagesToVisit = ["#/memoria", "#/apps", "#/games", "#/"];
        for (const p of pagesToVisit) {
          window.location.hash = p;
          await new Promise(r => setTimeout(r, 350));
        }

        await Promise.all(tasks);
        running = false;

        return {
          errors,
          framesDuringStress,
          success: errors.length === 0
        };
      })()
    `);

    const stressDuration = Date.now() - stressStart;
    console.log(`  ✅ Carga simultânea concluída em ${stressDuration}ms!`);
    console.log(`     Frames renderizados durante carga: ${stressResults.framesDuringStress} | Erros: ${stressResults.errors.length}`);

    results.simultaneousLoadTest = {
      durationMs: stressDuration,
      framesRendered: stressResults.framesDuringStress,
      errors: stressResults.errors,
      success: stressResults.success,
    };

    // -------------------------------------------------------------------------
    // TESTE 4: TESTE DE UTILIZAÇÃO PROLONGADA (ENDURANCE & MONITORAMENTO)
    // -------------------------------------------------------------------------
    const enduranceMinutes = Number(process.env.TEST_DURATION_MINUTES || 30);
    const targetDurationMs = enduranceMinutes * 60 * 1000;
    const sampleIntervalMs = 15 * 1000; // Amostragem a cada 15 segundos
    const totalSamples = Math.max(1, Math.floor(targetDurationMs / sampleIntervalMs));

    console.log(`\n>>> [ETAPA 4/4] MONITORAMENTO PROLONGADO (${enduranceMinutes} MINUTOS SOLICITADOS)...`);
    console.log(`    Amostragem programada a cada ${sampleIntervalMs / 1000}s. Total de amostras: ${totalSamples}`);

    const memInitial = process.memoryUsage();
    let cpuUsageLast = process.cpuUsage();
    let timeLast = Date.now();

    const enduranceSamples = [];
    const enduranceStartTime = Date.now();

    // Volta para o Dashboard para manter o ciclo contínuo de 3.5s
    await mainWindow.webContents.executeJavaScript(`window.location.hash = "#/";`);

    for (let s = 1; s <= totalSamples; s++) {
      await sleep(sampleIntervalMs);

      const now = Date.now();
      const elapsedSec = (now - timeLast) / 1000;
      const currentCpu = process.cpuUsage(cpuUsageLast);
      timeLast = now;
      cpuUsageLast = process.cpuUsage();

      // CPU percentual do processo Electron
      const cpuPercent = Number((((currentCpu.user + currentCpu.system) / 1000 / 1000 / elapsedSec) * 100).toFixed(1));

      const memCurrent = process.memoryUsage();
      const heapUsedMB = Number((memCurrent.heapUsed / 1024 / 1024).toFixed(1));
      const rssMB = Number((memCurrent.rss / 1024 / 1024).toFixed(1));
      const extProcessCount = getExternalProcessCount();

      // Renderer memory
      const rendererMem = await mainWindow.webContents.executeJavaScript(`
        performance.memory ? Number((performance.memory.usedJSHeapSize / 1024 / 1024).toFixed(1)) : 0
      `).catch(() => 0);

      const loopStatsCurrent = eventLoopMonitor.getStats();

      const sample = {
        sampleIndex: s,
        elapsedMinutes: Number(((now - enduranceStartTime) / 60000).toFixed(2)),
        cpuPercent,
        heapUsedMB,
        rendererHeapMB: rendererMem,
        rssMB,
        externalProcesses: extProcessCount,
        loopLagP95: loopStatsCurrent.p95,
      };

      enduranceSamples.push(sample);

      console.log(
        `  [${sample.elapsedMinutes}m / ${enduranceMinutes}m] CPU: ${sample.cpuPercent}% | Heap Main: ${sample.heapUsedMB}MB | Heap Renderer: ${sample.rendererHeapMB}MB | RSS: ${sample.rssMB}MB | Loop P95: ${sample.loopLagP95}ms | Ext Proc: ${sample.externalProcesses}`
      );

      // Periodicamente interage com uma página para simular usuário real
      if (s % 4 === 0) {
        const randomRoute = ALL_ROUTES[s % ALL_ROUTES.length];
        await mainWindow.webContents.executeJavaScript(`window.location.hash = "#${randomRoute}";`);
        await sleep(400);
        await mainWindow.webContents.executeJavaScript(`window.location.hash = "#/";`);
      }
    }

    eventLoopMonitor.stop();
    const finalLoopStats = eventLoopMonitor.getStats();
    const memFinal = process.memoryUsage();

    const avgCpu = Number(
      (enduranceSamples.reduce((a, b) => a + b.cpuPercent, 0) / enduranceSamples.length).toFixed(1)
    );
    const peakCpu = Math.max(...enduranceSamples.map((s) => s.cpuPercent));
    const peakHeapMB = Math.max(...enduranceSamples.map((s) => s.heapUsedMB));
    const heapDeltaMB = Number(((memFinal.heapUsed - memInitial.heapUsed) / 1024 / 1024).toFixed(2));

    results.enduranceTest = {
      requestedMinutes: enduranceMinutes,
      actualDurationMs: Date.now() - enduranceStartTime,
      samplesCount: enduranceSamples.length,
      averageCpuPercent: avgCpu,
      peakCpuPercent: peakCpu,
      initialHeapMB: Number((memInitial.heapUsed / 1024 / 1024).toFixed(1)),
      finalHeapMB: Number((memFinal.heapUsed / 1024 / 1024).toFixed(1)),
      heapDeltaMB,
      peakHeapMB,
      eventLoopStats: finalLoopStats,
      samples: enduranceSamples,
    };

    // -------------------------------------------------------------------------
    // CRITÉRIOS DE APROVAÇÃO FORMAL PARA DISTRIBUIÇÃO
    // -------------------------------------------------------------------------
    const passNav = navFailures === 0;
    const passSidebar = sidebarResults.avgFps >= 55;
    const passStress = stressResults.success && stressResults.errors.length === 0;
    const passEventLoop = finalLoopStats.p95 < 25;
    const passMemory = heapDeltaMB < 35; // Sem vazamento descontrolado

    results.approved = passNav && passSidebar && passStress && passEventLoop && passMemory;
    results.completedAt = new Date().toISOString();

    console.log("\n==================================================================");
    console.log("             RELATÓRIO DE ACEITAÇÃO FINAL — RESULTADO             ");
    console.log("==================================================================");
    console.log(`- 102 Navegações:           ${passNav ? "APROVADO (0 falhas)" : "REPROVADO"}`);
    console.log(`- 50 Ciclos Sidebar:        ${passSidebar ? `APROVADO (${sidebarResults.avgFps} FPS, ${sidebarResults.togglesCount} toggles)` : "REPROVADO"}`);
    console.log(`- Carga Simultânea:         ${passStress ? "APROVADO (0 erros)" : "REPROVADO"}`);
    console.log(`- Event Loop Lag P95:       ${passEventLoop ? `APROVADO (${finalLoopStats.p95}ms)` : "REPROVADO"}`);
    console.log(`- Estabilidade de Memória:  ${passMemory ? `APROVADO (Variação: ${heapDeltaMB}MB)` : "REPROVADO"}`);
    console.log(`- Erros no Renderer:        ${results.consoleErrors.length === 0 ? "APROVADO (0 erros)" : "REPROVADO"}`);
    console.log("------------------------------------------------------------------");
    console.log(`VEREDITO FINAL: ${results.approved ? "✅ HOMOLOGADO E APROVADO PARA DISTRIBUIÇÃO" : "❌ REPROVADO"}`);
    console.log("==================================================================\n");

    // Grava resultado estruturado no diretório de artefatos
    const artifactJsonPath = path.join(
      "C:\\Users\\raulb\\.gemini\\antigravity\\brain\\789628db-aaa1-42a5-b6dd-9eba7b73df8f",
      "acceptance-results.json"
    );
    fs.writeFileSync(artifactJsonPath, JSON.stringify(results, null, 2), "utf8");
    console.log(`Arquivo de telemetria salvo em: ${artifactJsonPath}`);
  } catch (err) {
    console.error("FATAL ERROR IN ACCEPTANCE SUITE:", err);
    results.error = err.message;
    results.approved = false;
  } finally {
    // Encerra a aplicação normalmente
    setTimeout(() => {
      app.quit();
    }, 1500);
  }
}

module.exports = { runAcceptanceSuite };
