import React, { memo, Suspense, useRef } from "react";
import { Routes, Route } from "react-router-dom";
import ErrorBoundary from "./ErrorBoundary.jsx";
import PageTransition from "./PageTransition.jsx";
import TabLoading from "./TabLoading.jsx";
import { PageActiveContext } from "../lib/pageActive.js";
import { getRouteMeta } from "../lib/routeLoaders.js";

// O location congelado evita que a página oculta reaja à navegação das outras abas.
const KeptPage = memo(function KeptPage({ path, Page, location, active }) {
  const meta = getRouteMeta(path);
  return (
    <PageActiveContext.Provider value={active}>
      <PageTransition hidden={!active}>
        <ErrorBoundary>
          <Suspense fallback={<TabLoading fullHeight title={meta.title} message={meta.loadingMessage} />}>
            <Routes location={location}>
              <Route path={path} element={<Page />} />
            </Routes>
          </Suspense>
        </ErrorBoundary>
      </PageTransition>
    </PageActiveContext.Provider>
  );
});

/**
 * Mantém montadas as páginas já visitadas que executam tarefas demoradas.
 * Ao sair da aba, o escaneamento continua e o resultado aparece na volta.
 */
export default function KeepAlivePages({ pages, location }) {
  const visited = useRef(new Map());
  const current = location.pathname;
  if (pages[current]) visited.current.set(current, location);
  return [...visited.current].map(([path, saved]) => (
    <KeptPage key={path} path={path} Page={pages[path]} location={saved} active={path === current} />
  ));
}
