// ============================================================
// RAUL OTIMIZAÇÃO — STORE DE ENTITLEMENTS (FREE / VIP / COMMUNITY)
// src/store/entitlementsStore.js
//
// Governança fail-closed sincronizada com Electron IPC + backend.
// Removido setPlan local (alteração de plano só via backend assinado).
// ============================================================

import { create } from "zustand";

export const ENTITLEMENT_KEYS = {
  DASHBOARD_BASIC: "dashboard.basic_indicators",
  DASHBOARD_HISTORY: "dashboard.advanced_history",
  DASHBOARD_REPORTS: "dashboard.comparative_reports",

  TWEAKS_BASIC: "tweaks.basic_safe",
  TWEAKS_COMPATIBILITY: "tweaks.compatibility_diag",
  TWEAKS_ADVANCED_PROFILES: "tweaks.advanced_profiles",
  TWEAKS_BATCH_APPLY: "tweaks.batch_apply",
  TWEAKS_DETAILED_HISTORY: "tweaks.detailed_history",

  APPS_BASIC: "apps.basic_view",
  APPS_STARTUP_QUERY: "apps.startup_query",
  APPS_ADVANCED_MANAGEMENT: "apps.advanced_management",
  APPS_STARTUP_PROFILES: "apps.startup_profiles",

  GAMING_BASIC: "gaming.basic_view",
  GAMING_PROFILES: "gaming.advanced_profiles",
  GAMING_TUNING: "gaming.custom_tuning",

  COMMUNITY_MEMORY_RAM: "community.memory_ram",
  MEMORY_ADVANCED: "memory.advanced_tuning",

  NETWORK_BASIC: "network.basic_diagnostics",
  NETWORK_DNS_BENCHMARK: "network.dns_advanced_benchmark",
  NETWORK_DNS_RANKING: "network.dns_provider_ranking",
  NETWORK_DNS_HISTORY: "network.dns_advanced_history",
  NETWORK_MTU: "network.mtu_advanced",
  NETWORK_BUFFERBLOAT: "network.bufferbloat_advanced",
  NETWORK_MULTIPATH: "network.multi_path_benchmark",
  NETWORK_ROUTING: "network.smart_routing",

  COMMUNITY_HARDWARE_BIOS: "community.hardware_bios",
  HARDWARE_ADVANCED_REPORTS: "hardware.advanced_reports",

  DISK_BASIC: "disk.basic_health",
  DISK_ADVANCED: "disk.advanced_maintenance",

  DRIVERS_BASIC: "drivers.basic_info",
  DRIVERS_ADVANCED: "drivers.advanced_management",

  CLEANUP_BASIC_SCAN: "cleanup.basic_scan",
  CLEANUP_BASIC_CLEAN: "cleanup.basic_clean",
  CLEANUP_DEEP_SCAN: "cleanup.deep_scan",
  CLEANUP_ADVANCED_CLEAN: "cleanup.advanced_clean",
  CLEANUP_SCHEDULED: "cleanup.scheduled",
  CLEANUP_APP_RESIDUE: "cleanup.app_residue",
  CLEANUP_CUSTOM_PROFILES: "cleanup.custom_profiles",
  CLEANUP_SPACE_HISTORY: "cleanup.space_history",

  DEBLOATER_BASIC: "debloater.basic_scan",
  DEBLOATER_ADVANCED: "debloater.advanced_removal",
  DEBLOATER_PROFILES: "debloater.custom_profiles",

  UNINSTALLER_BASIC: "uninstaller.basic",
  UNINSTALLER_LEFTOVERS: "uninstaller.leftover_cleanup",

  SERVICES_BASIC: "services.basic_view",
  SERVICES_PROFILES: "services.advanced_profiles",
  SERVICES_BATCH: "services.batch_management",

  REPAIR_BASIC: "repair.basic_diagnostics",
  REPAIR_ADVANCED: "repair.advanced_automations",
  REPAIR_CLEANUP: "repair.component_cleanup",

  UPDATER_BASIC: "updater.basic_check",
  UPDATER_BATCH: "updater.batch_update",

  COMPONENTS_BASIC: "components.basic_query",
  COMPONENTS_ADVANCED: "components.advanced_management",

  REGISTRY_BASIC: "registry.basic_scan",
  REGISTRY_BACKUP: "registry.backup",
  REGISTRY_ADVANCED: "registry.advanced_tweaks",
  REGISTRY_PROFILES: "registry.custom_profiles",

  BENCHMARK_BASIC: "benchmark.basic",
  BENCHMARK_HISTORY: "benchmark.history",
};

export const NETWORK_KEYS = {
  DNS_ADVANCED_BENCHMARK: ENTITLEMENT_KEYS.NETWORK_DNS_BENCHMARK,
  DNS_PROVIDER_RANKING: ENTITLEMENT_KEYS.NETWORK_DNS_RANKING,
  DNS_ADVANCED_HISTORY: ENTITLEMENT_KEYS.NETWORK_DNS_HISTORY,
  MTU_ADVANCED: ENTITLEMENT_KEYS.NETWORK_MTU,
  BUFFERBLOAT_ADVANCED: ENTITLEMENT_KEYS.NETWORK_BUFFERBLOAT,
  MULTI_PATH_BENCHMARK: ENTITLEMENT_KEYS.NETWORK_MULTIPATH,
  ROUTE_COMPARISON: "network.route_comparison",
  ADVANCED_GAME_PROFILES: "network.advanced_game_profiles",
  SMART_ROUTING: ENTITLEMENT_KEYS.NETWORK_ROUTING,
  RELAY_CONNECTION: "network.relay_connection",
  RELAY_MONITORING: "network.relay_monitoring",
};

export const useEntitlementsStore = create((set, get) => ({
  plan: "FREE",
  isVip: false,
  supremacyUnlocked: false,
  entitlements: {},
  isLoading: false,
  error: null,
  showUpgradeModal: false,
  upgradeModalFeature: null,

  setFromAuth: (authEntitlements) => {
    if (!authEntitlements) return;
    const isVip = Boolean(
      authEntitlements.isVip === true ||
        String(authEntitlements.plan).toUpperCase() === "VIP" ||
        (typeof authEntitlements.plan === "string" && authEntitlements.plan.toUpperCase().includes("VIP"))
    );
    const supremacyUnlocked = Boolean(
      authEntitlements.supremacyActive === true ||
        authEntitlements.hasCommunityFeedback === true ||
        authEntitlements.hasCommunityUnlock === true ||
        authEntitlements.supremacyUnlocked === true
    );

    const nextMap =
      authEntitlements.entitlements && typeof authEntitlements.entitlements === "object" && !Array.isArray(authEntitlements.entitlements)
        ? authEntitlements.entitlements
        : Array.isArray(authEntitlements.features)
          ? Object.fromEntries(authEntitlements.features.map((f) => [f, { hasAccess: true }]))
          : get().entitlements;

    set({
      plan: isVip ? "VIP" : "FREE",
      isVip,
      supremacyUnlocked,
      entitlements: nextMap,
    });
  },

  resetEntitlements: () => {
    set({
      plan: "FREE",
      isVip: false,
      supremacyUnlocked: false,
      entitlements: {},
      error: null,
    });
  },

  loadEntitlements: async () => {
    set({ isLoading: true, error: null });
    try {
      if (typeof window !== "undefined" && window.api?.invoke) {
        const res = await window.api.invoke("entitlements:get-all");
        if (res?.ok) {
          set({
            plan: res.plan || "FREE",
            isVip: res.isVip === true,
            supremacyUnlocked: res.supremacyUnlocked === true,
            entitlements: res.entitlements || {},
            isLoading: false,
          });
          return res;
        }
      }

      set({
        plan: "FREE",
        isVip: false,
        supremacyUnlocked: false,
        isLoading: false,
      });
      return { ok: true, plan: "FREE", isVip: false, supremacyUnlocked: false };
    } catch (err) {
      console.warn("[EntitlementsStore] Erro ao carregar entitlements:", err);
      set({ isLoading: false, error: err?.message || "Erro ao carregar permissões" });
      return { ok: false };
    }
  },

  hasEntitlement: (key) => {
    const { isVip, entitlements, supremacyUnlocked } = get();
    if (key === ENTITLEMENT_KEYS.COMMUNITY_MEMORY_RAM || key === ENTITLEMENT_KEYS.COMMUNITY_HARDWARE_BIOS) {
      return isVip || supremacyUnlocked || Boolean(entitlements?.[key]?.hasAccess);
    }
    if (isVip) return true;
    return Boolean(entitlements?.[key]?.hasAccess);
  },

  getFeatureMeta: (key) => {
    const { entitlements } = get();
    return entitlements?.[key] || null;
  },

  openUpgradeModal: (featureMeta = null) => {
    set({ showUpgradeModal: true, upgradeModalFeature: featureMeta });
  },

  closeUpgradeModal: () => {
    set({ showUpgradeModal: false, upgradeModalFeature: null });
  },
}));
