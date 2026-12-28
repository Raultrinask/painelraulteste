import React, { Suspense, useEffect, useRef, useState } from "react";
import { Navigate, Routes, Route, useLocation } from "react-router-dom";

import SettingsModal from "./components/SettingsModal.jsx";
import Topbar from "./components/Topbar.jsx";
import PageTransition from "./components/PageTransition.jsx";
import KeepAlivePages from "./components/KeepAlivePages.jsx";
import ErrorBoundary from "./components/ErrorBoundary.jsx";
import FirstRunWizard from "./components/FirstRunWizard.jsx";
import LoginScreen from "./components/LoginScreen.jsx";
import TabLoading from "./components/TabLoading.jsx";
import TabIntro from "./components/TabIntro.jsx";
import ToastHost from "./components/ToastHost.jsx";
import { usePanelEconomy } from "./lib/economy.js";
import { useStandbyAutoRunner } from "./lib/standbyAuto.js";
import { createLazyPage, getRouteMeta, prefetchRoute, warmCoreRoutes } from "./lib/routeLoaders.js";
import { clearPanelReads, warmPanelReads } from "./lib/panelReads.mjs";
import { useAuthStore } from "./store/authStore.js";
import { useEntitlementsStore } from "./store/entitlementsStore.js";
import { useUnlockStore } from "./store/unlockStore.js";


const Home = createLazyPage("/");
const Cleanup = createLazyPage("/limpeza");
const OptimizationHub = createLazyPage("/otimizacao");
const DiskManagement = createLazyPage("/discos");
const Memory = createLazyPage("/memoria");
const ServicesPage = createLazyPage("/servicos");
const Drivers = createLazyPage("/drivers");
const BiosOptimization = createLazyPage("/otimizacao-bios");
const Recovery = createLazyPage("/recuperacao");
const Benchmark = createLazyPage("/benchmark");
const SoftwareUpdater = createLazyPage("/software-updater");
const PanelUpdate = createLazyPage("/panel-update");
const Debloater = createLazyPage("/debloater");
const ProgramUninstaller = createLazyPage("/uninstaller");
const WindowsSystemRepair = createLazyPage("/system-repair");
const NetworkCleanup = createLazyPage("/network-cleanup");
const RegistrySystem = createLazyPage("/registry-system");
const GameProfiles = createLazyPage("/games");
const Apps = createLazyPage("/apps");
const ObsLight = createLazyPage("/obs");
const WindowsComponents = createLazyPage("/componentes");

// Abas com escaneamentos ou tarefas demoradas: continuam ativas ao trocar de aba.
const KEPT_PAGES = {
  "/limpeza": Cleanup,
  "/otimizacao": OptimizationHub,
  "/apps": Apps,
  "/servicos": ServicesPage,
  "/drivers": Drivers,
  "/software-updater": SoftwareUpdater,
  "/panel-update": PanelUpdate,
  "/debloater": Debloater,
  "/uninstaller": ProgramUninstaller,
  "/system-repair": WindowsSystemRepair,
  "/network-cleanup": NetworkCleanup,
  "/obs": ObsLight,
  "/componentes": WindowsComponents,
  "/registry-system": RegistrySystem,
};

function RouteView({ children }) {
  return <PageTransition>{children}</PageTransition>;
}

function setSplashStatus(text) {
  if (typeof document === "undefined") return;
  const el = document.getElementById("boot-splash-status");
  if (el) el.textContent = text;
}

// Duração da tela de abertura, contada desde que ela aparece.
const SPLASH_MIN = 3000;
const SPLASH_MAX = 5000;
function splashLeft() {
  if (document.documentElement.classList.contains("reduce-motion")) return 0;
  return Math.max(0, SPLASH_MIN - performance.now());
}

function dismissBootSplash() {
  if (typeof document === "undefined") return;
  const splash = document.getElementById("boot-splash");
  if (!splash) return;
  splash.classList.add("boot-splash-hidden");
  setTimeout(() => {
    splash.remove();
  }, 220);
}

export default function App() {
  const location = useLocation();
  usePanelEconomy();
  const mainContentRef = useRef(null);
  const lastSyncRef = useRef(0);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  useStandbyAutoRunner(isAuthenticated);
  const initSession = useAuthStore((s) => s.initSession);
  const refreshPermissions = useAuthStore((s) => s.refreshPermissions);

  const [isOnboardingCompleted, setIsOnboardingCompleted] = useState(() => {
    try {
      return localStorage.getItem("raul_onboarding_completed") === "true";
    } catch {
      return false;
    }
  });
  const [bootReady, setBootReady] = useState(false);
  const [showManualWizard, setShowManualWizard] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    const open = () => setSettingsOpen(true);
    window.addEventListener("raul:open-settings", open);
    return () => window.removeEventListener("raul:open-settings", open);
  }, []);

  useEffect(() => {
    let active = true;
    const bootTimer = { id: null };

    const runBootGate = async () => {
      try {
        setSplashStatus("Validando conta e sessão...");
        await Promise.resolve(initSession()).catch(() => {});
        if (!active) return;

        setSplashStatus("Sincronizando permissões e módulos...");
        await Promise.allSettled([
          Promise.resolve(useEntitlementsStore.getState().loadEntitlements()).catch(() => {}),
          Promise.resolve(useUnlockStore.getState().loadStatus(true)).catch(() => {}),
        ]);
        if (!active) return;

        if (useAuthStore.getState().isAuthenticated) void prefetchRoute(location.pathname);
      } catch (_) {
      }
    };

    const timeoutPromise = new Promise((resolve) => {
      bootTimer.id = setTimeout(resolve, Math.max(0, SPLASH_MAX - performance.now()));
    });

    Promise.race([runBootGate(), timeoutPromise]).finally(() => {
      if (bootTimer.id) clearTimeout(bootTimer.id);
      if (!active) return;
      setBootReady(true);
      setTimeout(dismissBootSplash, splashLeft());
    });

    return () => {
      active = false;
      if (bootTimer.id) clearTimeout(bootTimer.id);
    };
  }, [initSession]);

  useEffect(() => {
    if (!isAuthenticated) { clearPanelReads(); return; }

    const syncFromSite = () => {
      if (typeof document !== "undefined" && document.hidden) return;
      const now = Date.now();
      if (now - lastSyncRef.current < 10_000) return;
      lastSyncRef.current = now;
      refreshPermissions().catch(() => {});
    };

    window.addEventListener("focus", syncFromSite);
    const timer = setInterval(syncFromSite, 60_000);
    return () => {
      window.removeEventListener("focus", syncFromSite);
      clearInterval(timer);
    };
  }, [isAuthenticated, refreshPermissions]);

  useEffect(() => {
    const element = mainContentRef.current;
    if (element) element.scrollTo({ top: 0, behavior: "auto" });
  }, [location.pathname]);

  useEffect(() => {
    if (bootReady && isAuthenticated && isOnboardingCompleted) {
      warmCoreRoutes();
      void warmPanelReads();
    }
  }, [bootReady, isAuthenticated, isOnboardingCompleted]);

  if (!bootReady) {
    return null;
  }

  const routeMeta = getRouteMeta(location.pathname);
  const suspenseFallback = (
    <TabLoading fullHeight title={routeMeta.title} message={routeMeta.loadingMessage} />
  );

  if (!isAuthenticated) {
    return (
      <div className="app flex flex-col h-screen w-screen overflow-hidden bg-[var(--app-background)] text-[var(--text-primary)] select-none m-0 p-0">
        <Topbar isAuthScreen={true} />
        <div className="flex-1 overflow-hidden relative">
          <LoginScreen />
        </div>
      </div>
    );
  }

  if (!isOnboardingCompleted) {
    return (
      <div className="app flex flex-col h-screen w-screen overflow-hidden bg-[var(--app-background)] text-[var(--text-primary)] select-none m-0 p-0">
        <Topbar isFirstRun={true} />
        <div className="flex-1 overflow-hidden relative">
          <FirstRunWizard
            isFirstRun={true}
            onComplete={() => {
              try {
                localStorage.setItem("raul_onboarding_completed", "true");
              } catch (_) {}
              setIsOnboardingCompleted(true);
            }}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="app flex flex-col h-screen w-screen overflow-hidden bg-[var(--app-background)] text-[var(--text-primary)] select-none m-0 p-0">
      <Topbar isFirstRun={false} />

      <div className="flex flex-1 min-h-0 w-full overflow-hidden relative">
        <div className="main-shell flex min-w-0 flex-1 flex-col h-full overflow-hidden relative">
          <main ref={mainContentRef} className="main-content flex-1 overflow-y-auto bg-[var(--app-background)] relative">
            <KeepAlivePages pages={KEPT_PAGES} location={location} />
            {!KEPT_PAGES[location.pathname] && <ErrorBoundary key={location.pathname}>
              <Suspense fallback={suspenseFallback}>
                <Routes location={location}>
                  <Route path="/" element={<RouteView><Home /></RouteView>} />
                  <Route path="/games" element={<RouteView><GameProfiles /></RouteView>} />
                  <Route path="/discos" element={<RouteView><DiskManagement /></RouteView>} />
                  <Route path="/otimizacao-avancada" element={<Navigate to="/otimizacao" replace />} />
                  <Route path="/memoria" element={<RouteView><Memory /></RouteView>} />
                  <Route path="/otimizacao-bios" element={<RouteView><BiosOptimization /></RouteView>} />
                  <Route path="/recuperacao" element={<RouteView><Recovery /></RouteView>} />
                  <Route path="/benchmark" element={<RouteView><Benchmark /></RouteView>} />
                  <Route path="/rede" element={<Navigate to="/network-cleanup" replace />} />
                  <Route path="/windows-components" element={<Navigate to="/componentes" replace />} />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </Suspense>
            </ErrorBoundary>}
          </main>
          <TabIntro path={location.pathname} />
        </div>
      </div>

      {settingsOpen && (
        <SettingsModal isOpen onClose={() => setSettingsOpen(false)} onOpenWizard={() => setShowManualWizard(true)} />
      )}
      {showManualWizard && (
        <FirstRunWizard
          isFirstRun={false}
          isManualReview={true}
          onClose={() => setShowManualWizard(false)}
          onComplete={() => setShowManualWizard(false)}
        />
      )}
      <ToastHost />
    </div>
  );
}
