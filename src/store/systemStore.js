import { panelRead } from "../lib/panelReads.mjs";
import { create } from "zustand";

const pendingRequests = new Map();
let inFlightOptimizationsPromise = null;
let checkVersion = 0;

function powerState(plans, error) {
  const current = plans.find(plan => plan.active);
  return {
    id: "raul-plan",
    status: current ? (current.raul ? "applied" : "not-applied") : "unknown",
    message: current ? "Plano ativo · " + current.name : error || "Plano ativo não identificado.",
  };
}

export const useSystemStore = create((set, get) => ({
  systemInfo: null,
  scanData: {},
  resources: {},

  // ========================================================
  // CACHE GLOBAL DE OTIMIZAÇÕES (ZERO DELAY / NAVEGAÇÃO LISA)
  // ========================================================
  optimizations: {
    tweaks: [],
    statuses: {},
    sataStatus: null,
    powerPlanStatus: null,
    lastChecked: 0,
    isChecking: false,
    activeCategory: "TODAS",
    error: null,
  },

  setActiveOptCategory: (activeCategory) =>
    set((state) => ({
      optimizations: { ...state.optimizations, activeCategory },
    })),

  setOptimizationsData: (partial) =>
    set((state) => ({
      optimizations: { ...state.optimizations, ...partial },
    })),

  setPowerPlans: (plans, error) => set(state => {
    const status = powerState(plans, error);
    return { optimizations: {
      ...state.optimizations, plans, powerPlanStatus: status.status,
      statuses: { ...state.optimizations.statuses, "raul-plan": status },
    } };
  }),

  acceptTweakCheck: (check) => {
    checkVersion++;
    inFlightOptimizationsPromise = null;
    set(state=>({optimizations:{...state.optimizations,isChecking:false,
      statuses:{...state.optimizations.statuses,[check.id]:check}}}));
  },

  updateSingleTweakStatus: (id, status, message = "") =>
    set((state) => ({
      optimizations: {
        ...state.optimizations,
        statuses: {
          ...state.optimizations.statuses,
          [id]: { id, status, message },
        },
      },
    })),

  loadOptimizations: async (force = false) => {
    const { optimizations } = get();
    const isFresh =
      !force &&
      optimizations.lastChecked > 0 &&
      Date.now() - optimizations.lastChecked < 300_000 && // 5 min de cache
      optimizations.tweaks.length > 0;

    if (isFresh) {
      return optimizations;
    }

    if (!force && inFlightOptimizationsPromise) {
      return inFlightOptimizationsPromise;
    }

    if (!window.api) return optimizations;

    const request = ++checkVersion;
    // Marca como checando em background
    set((state) => ({
      optimizations: { ...state.optimizations, isChecking: true },
    }));

    inFlightOptimizationsPromise = (async () => {
      try {
        const [optListResult, tweaksResult, hardwareResult, plansResult] = await Promise.allSettled([
          window.api.invoke("opt:list"),
          window.api.invoke("opt:status"),
          panelRead("optimization:hardwareStatus",undefined,force),
          panelRead("power_manager:getPlans",undefined,force),
        ]);

        if(request!==checkVersion) return get().optimizations;
        const listResponse = optListResult.status === "fulfilled" ? optListResult.value : null;
        const loadedTweaks = Array.isArray(listResponse?.tweaks) ? listResponse.tweaks : optimizations.tweaks;

        const statusResponse = tweaksResult.status === "fulfilled" ? tweaksResult.value : null;
        const statuses = {};
        if (statusResponse?.ok && Array.isArray(statusResponse.checks)) {
          statusResponse.checks.forEach((chk) => {
            if (chk?.id) statuses[chk.id] = chk;
          });
        }

        const hardware = hardwareResult.status === "fulfilled" ? hardwareResult.value : null;
        if (hardware?.sataStatus) {
          statuses["sata"] = { id: "sata", status: hardware.sataStatus, message: hardware.sataMessage };
        } else if (hardware?.ok && typeof hardware.sataApplied === "boolean") {
          statuses["sata"] = { id: "sata", status: hardware.sataApplied ? "applied" : "not-applied" };
        }

        const plans = plansResult.status === "fulfilled" ? plansResult.value : null;
        const planList = Array.isArray(plans) ? plans : Array.isArray(plans?.plans) ? plans.plans : [];
        statuses["raul-plan"] = powerState(planList, plans?.error);
        if (!statuses.disable_reserved_storage) {
          statuses.disable_reserved_storage = { id: "disable_reserved_storage", status: "unknown", message: "Atualize para confirmar o estado da reserva." };
        }

        const updated = {
          tweaks: loadedTweaks,
          statuses,
          sataStatus: hardware?.sataStatus || null,
          powerPlanStatus: statuses["raul-plan"].status,
          plans: planList,
          lastChecked: statusResponse?.ok ? Date.now() : 0,
          isChecking: false,
          error: statusResponse?.ok ? null : statusResponse?.error || "Não foi possível consultar os ajustes. Tente atualizar.",
        };

        set((state) => ({
          optimizations: { ...state.optimizations, ...updated },
        }));

        return updated;
      } catch (err) {
        set((state) => ({
          optimizations: {
            ...state.optimizations,
            isChecking: false,
            error: err?.message || String(err),
          },
        }));
        return optimizations;
      } finally {
        if(request===checkVersion) inFlightOptimizationsPromise = null;
      }
    })();

    return inFlightOptimizationsPromise;
  },

  // ========================================================
  // RECURSOS GERAIS E SCAN DATA
  // ========================================================
  setSystemInfo: (info) => set({ systemInfo: info }),
  setScanData: (data) =>
    set((state) => ({
      scanData:
        typeof data === "function"
          ? data(state.scanData)
          : data || {},
    })),
  clearScanData: () => set({ scanData: {} }),

  getCachedResource: (key) => get().resources[key]?.value,

  fetchCachedResource: (key, loader, { ttlMs = 60_000, force = false } = {}) => {
    const cached = get().resources[key];
    if (!force && cached && Date.now() - cached.timestamp < ttlMs) {
      return Promise.resolve(cached.value);
    }

    const pending = pendingRequests.get(key);
    if (pending) return pending;

    const request = Promise.resolve()
      .then(loader)
      .then((value) => {
        set((state) => {
          const now = Date.now();
          const resources = Object.entries(state.resources)
            .filter(([id, entry]) => id !== key && entry.expires > now).slice(-11);
          return { resources: { ...Object.fromEntries(resources),
            [key]: { value, timestamp: now, expires: now + ttlMs } } };
        });
        return value;
      })
      .catch((err) => {
        set((state) => {
          const resources = { ...state.resources };
          delete resources[key];
          return { resources };
        });
        throw err;
      })
      .finally(() => {
        if (pendingRequests.get(key) === request) {
          pendingRequests.delete(key);
        }
      });

    pendingRequests.set(key, request);
    return request;
  },

  discardExpired: () => set(state => ({
    resources: Object.fromEntries(Object.entries(state.resources).filter(([,v]) => v.expires > Date.now())),
  })),

  invalidateCachedResource: (key) =>
    set((state) => {
      const resources = { ...state.resources };
      delete resources[key];
      return { resources };
    }),

  preloadDashboard: async (force = false) => {
    if (typeof window === "undefined" || !window.api?.invoke) return null;
    const { fetchCachedResource } = get();
    return fetchCachedResource(
      "home:dashboard",
      async () => {
        const safe = (ch, arg) => (ch === "smart_scan" ? window.api.invoke(ch) : panelRead(ch,arg,force)).catch(() => null);
        const [sysRes, diskRes, hwRes, scanRes] = await Promise.all([
          safe("system:info"),
          safe("disk:list", force ? { force: true } : undefined),
          safe("hardware:info", force ? { force: true } : undefined),
          safe("smart_scan", force ? { force: true } : undefined),
        ]);
        if (sysRes) set({ systemInfo: sysRes });
        return { sysRes, diskRes, hwRes, scanRes };
      },
      { ttlMs: 45_000, force }
    );
  },
}));
