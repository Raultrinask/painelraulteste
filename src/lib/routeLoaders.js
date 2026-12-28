import { lazy } from "react";

export const ROUTE_IMPORTERS = {
  "/": () => import("../pages/Home.jsx"),
  "/limpeza": () => import("../pages/Cleanup.jsx"),
  "/otimizacao": () => import("../pages/OptimizationHub.jsx"),
  "/apps": () => import("../pages/Apps.jsx"),
  "/games": () => import("../pages/GameProfiles.jsx"),
  "/discos": () => import("../pages/DiskManagement.jsx"),
  "/memoria": () => import("../pages/Memory.jsx"),
  "/servicos": () => import("../pages/ServicesPage.jsx"),
  "/drivers": () => import("../pages/Drivers.jsx"),
  "/otimizacao-bios": () => import("../pages/BiosOptimization.jsx"),
  "/recuperacao": () => import("../features/recovery/Recovery.jsx"),
  "/benchmark": () => import("../pages/Benchmark.jsx"),
  "/software-updater": () => import("../pages/SoftwareUpdater.jsx"),
  "/panel-update": () => import("../pages/PanelUpdate.jsx"),
  "/debloater": () => import("../pages/Debloater.jsx"),
  "/uninstaller": () => import("../pages/ProgramUninstaller.jsx"),
  "/system-repair": () => import("../pages/WindowsSystemRepair.jsx"),
  "/network-cleanup": () => import("../pages/NetworkCleanup.jsx"),
  "/obs": () => import("../pages/ObsLight.jsx"),
  "/componentes": () => import("../pages/WindowsComponents.jsx"),
  "/registry-system": () => import("../pages/RegistrySystem.jsx"),
};

export const ROUTE_META = {
  "/": { key: "home", title: "Otimizando Dashboard", loadingMessage: "Coletando métricas reais do sistema e pontuação…" },
  "/limpeza": { key: "cleanup", title: "Preparando Limpeza de Disco", loadingMessage: "Catalogando caches e diretórios temporários…" },
  "/otimizacao": { key: "optimization", title: "Otimizando Hub de Performance", loadingMessage: "Lendo estado real dos tweaks e plano de energia…" },
  "/apps": { key: "apps", title: "Preparando Apps e Inicialização", loadingMessage: "Analisando programas e serviços vinculados…" },
  "/games": { key: "games", title: "Carregando Perfis de Jogos", loadingMessage: "Identificando jogos instalados e parâmetros de prioridade…" },
  "/discos": { key: "disks", title: "Verificando Discos e SSD", loadingMessage: "Consultando TRIM, unidades e Reserved Storage…" },
  "/memoria": { key: "memory", title: "Analisando Memória RAM", loadingMessage: "Lendo Standby List, compressão e perfil XMP…" },
  "/servicos": { key: "services", title: "Lendo Serviços do Windows", loadingMessage: "Inspecionando processos em segundo plano…" },
  "/drivers": { key: "drivers", title: "Verificando Drivers de Vídeo", loadingMessage: "Consultando dispositivos PnP, GPU e chipset…" },
  "/otimizacao-bios": { key: "bios", title: "Diagnosticando Hardware e BIOS", loadingMessage: "Lendo UEFI, Secure Boot, TPM, CPU e memória…" },
  "/recuperacao": { key: "recovery", title: "Central de recuperação", loadingMessage: "Consultando cópias e alterações…" },
  "/benchmark": { key: "benchmark", title: "Preparando Benchmark FPS", loadingMessage: "Carregando histórico e motor PresentMon…" },
  "/software-updater": { key: "updater", title: "Verificando Atualizações Winget", loadingMessage: "Consultando pacotes desatualizados no sistema…" },
  "/panel-update": { key: "panel-update", title: "Procurando atualização do painel", loadingMessage: "Consultando a última versão publicada…" },
  "/debloater": { key: "debloater", title: "Analisando Bloatwares", loadingMessage: "Mapeando pacotes pré-instalados do Windows…" },
  "/uninstaller": { key: "uninstaller", title: "Carregando Desinstalador", loadingMessage: "Listando programas instalados e resíduos…" },
  "/system-repair": { key: "repair", title: "Preparando Reparo do Sistema", loadingMessage: "Verificando módulos SFC, DISM, CHKDSK e TRIM…" },
  "/network-cleanup": { key: "network", title: "Otimizando Rede & Latência", loadingMessage: "Identificando adaptadores, DNS e rotas ativas…" },
  "/obs": { key: "obs", title: "Preparando o OBS leve", loadingMessage: "Lendo a placa de vídeo e o monitor…" },
  "/componentes": { key: "components", title: "Verificando Runtimes Windows", loadingMessage: "Analisando Visual C++, DirectX e .NET instalados…" },
  "/registry-system": { key: "registry", title: "Carregando Registro Windows", loadingMessage: "Verificando integridade e pontos de restauração…" },
};

const prefetchedRoutes = new Set();

export function createLazyPage(path) {
  const loader = ROUTE_IMPORTERS[path];
  return lazy(loader);
}

export function getRouteMeta(pathname) {
  if (ROUTE_META[pathname]) return ROUTE_META[pathname];
  if (pathname === "/rede") return ROUTE_META["/network-cleanup"];
  if (pathname === "/windows-components") return ROUTE_META["/componentes"];
  if (pathname === "/otimizacao-avancada") return ROUTE_META["/otimizacao"];
  return {
    key: "panel",
    title: "Otimizando e preparando o painel",
    loadingMessage: "Carregando módulos e telemetria real…",
  };
}

export function prefetchRoute(path) {
  const loader = ROUTE_IMPORTERS[path];
  if (!loader || prefetchedRoutes.has(path)) return Promise.resolve();
  prefetchedRoutes.add(path);
  return loader().catch(() => {
    prefetchedRoutes.delete(path);
  });
}

export function warmCoreRoutes() {
  const corePaths = ["/", "/otimizacao", "/limpeza", "/network-cleanup", "/memoria", "/servicos", "/apps"];
  const run = () => {
    corePaths.forEach((p) => {
      prefetchRoute(p);
    });
  };
  if (typeof window !== "undefined" && typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(run, { timeout: 1500 });
  } else {
    setTimeout(run, 350);
  }
}
