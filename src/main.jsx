import React, { useEffect } from "react";
import ReactDOM from "react-dom/client";
import { HashRouter } from "react-router-dom";

import App from "./App.jsx";
import ErrorBoundary from "./components/ErrorBoundary.jsx";
import "./styles.css";
import "./mono.css";

function readReducedMotionPref() {
  try {
    const pref = localStorage.getItem("raul_reduced_motion");
    const legacy = localStorage.getItem("raul_reduce_motion");
    const explicitOff = pref === "false";
    const enabled = !explicitOff && (pref === "true" || legacy === "true");
    const tabMotion = explicitOff;
    document.documentElement.toggleAttribute("data-tab-motion", tabMotion);
    document.documentElement.classList.toggle("reduce-motion", enabled);
    if (enabled) return "always";
  } catch (_) {}
  return "user";
}

readReducedMotionPref();

function RootMotionProvider({ children }) {
  useEffect(() => {
    readReducedMotionPref();
    const handleChange = () => {
      readReducedMotionPref();
    };
    window.addEventListener("raul:reduced-motion-change", handleChange);
    return () => window.removeEventListener("raul:reduced-motion-change", handleChange);
  }, []);

  return <>{children}</>;
}

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <ErrorBoundary>
      <RootMotionProvider>
        <HashRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <App />
        </HashRouter>
      </RootMotionProvider>
    </ErrorBoundary>
  </React.StrictMode>
);

document.documentElement.dataset.raulBoot = "ready";
