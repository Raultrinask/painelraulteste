import { panelRead, dropRead } from "../lib/panelReads.mjs";
import useDnsTest from "../features/network/useDnsTest.js";
import React, { Suspense, lazy, useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Globe,
  Monitor,
  Route,
  Router,
  Server,
  Sliders,
  Sparkles,
  Wifi,
} from "lucide-react";
import TabLoading from "../components/TabLoading.jsx";
import { useShallow } from "zustand/react/shallow";
import { useEntitlementsStore, NETWORK_KEYS } from "../store/entitlementsStore.js";
import { BlurredIp, INITIAL_DNS_PROVIDERS, isIp } from "../features/network/constants.jsx";
import ConfirmDialog from "../components/ConfirmDialog.jsx";
import { QuickDns, QuickRouting } from "../features/network/QuickNetwork.jsx";

const SmartRoutingTab = lazy(() => import("../features/network/SmartRoutingTab.jsx"));
const DnsBenchmarkTab = lazy(() => import("../features/network/DnsBenchmarkTab.jsx"));
const NetworkToolsTab = lazy(() => import("../features/network/NetworkToolsTab.jsx"));
const netTabFallback = <TabLoading compact title="Abrindo ferramenta de rede" message="Carregando módulo de rede…" />;

const FALLBACK_GAMES_CATALOG = [
  { id: "cs2", name: "Counter-Strike 2", category: "FPS Tático", publisher: "Valve", regionalTargets: 3, regions: [{ id: "sa-sp", city: "São Paulo" }] },
  { id: "valorant", name: "VALORANT", category: "FPS Tático", publisher: "Riot Games", regionalTargets: 3, regions: [{ id: "sa-sp", city: "São Paulo" }] },
  { id: "fortnite", name: "Fortnite", category: "Battle Royale", publisher: "Epic Games", regionalTargets: 3, regions: [{ id: "sa-sp", city: "São Paulo" }] },
  { id: "apex", name: "Apex Legends", category: "Battle Royale", publisher: "EA / Respawn", regionalTargets: 2, regions: [{ id: "sa-sp", city: "São Paulo" }] },
  { id: "r6", name: "Rainbow Six Siege", category: "FPS Tático", publisher: "Ubisoft", regionalTargets: 2, regions: [{ id: "sa-sp", city: "São Paulo" }] },
  { id: "cod", name: "Call of Duty / Warzone", category: "FPS / Battle Royale", publisher: "Activision", regionalTargets: 2, regions: [{ id: "sa-sp", city: "São Paulo" }] },
  { id: "rocketleague", name: "Rocket League", category: "Competitivo", publisher: "Psyonix / Epic", regionalTargets: 2, regions: [{ id: "sa-sp", city: "São Paulo" }] },
  { id: "overwatch2", name: "Overwatch 2", category: "FPS de Heróis", publisher: "Blizzard Entertainment", regionalTargets: 2, regions: [{ id: "sa-sp", city: "São Paulo" }] },
  { id: "dota2", name: "Dota 2", category: "MOBA", publisher: "Valve", regionalTargets: 2, regions: [{ id: "sa-sp", city: "São Paulo" }] },
  { id: "pubg", name: "PUBG: BATTLEGROUNDS", category: "Battle Royale", publisher: "KRAFTON", regionalTargets: 2, regions: [{ id: "sa-sp", city: "São Paulo" }] },
  { id: "fc25", name: "EA SPORTS FC 25 / FIFA", category: "Esportes", publisher: "Electronic Arts", regionalTargets: 2, regions: [{ id: "sa-sp", city: "São Paulo" }] },
  { id: "lol", name: "League of Legends", category: "MOBA", publisher: "Riot Games", regionalTargets: 1, regions: [{ id: "sa-sp", city: "São Paulo" }] },
];

export default function NetworkCleanup() {
  const { hasEntitlement, loadEntitlements } = useEntitlementsStore(
    useShallow((s) => ({
      hasEntitlement: s.hasEntitlement,
      loadEntitlements: s.loadEntitlements,
      isVip: s.isVip,
      entitlements: s.entitlements,
    }))
  );

  useEffect(() => {
    loadEntitlements();
  }, [loadEntitlements]);

  const [activeTab, setActiveTab] = useState("routing");
  const [networkDetails, setNetworkDetails] = useState({
    computerName: "Consultando…",
    localIp: "",
    adapterName: "Detectando…",
    adapterDesc: "Interface de rede",
    adapterStatus: "Up",
    mediaType: "Ethernet",
    gateway: "",
    dnsServers: [],
    isDhcp: true,
    ifIndex: 0,
    isConnected: true,
    internetStatus: "Verificando…",
    internetPing: 0,
  });

  const [adapters, setAdapters] = useState([]);
  const [selectedIfIndex, setSelectedIfIndex] = useState(null);
  const [hideIp, setHideIp] = useState(true);

  const [gamesCatalog, setGamesCatalog] = useState(FALLBACK_GAMES_CATALOG);
  const [detectedGames, setDetectedGames] = useState([]);
  const [activeMatch, setActiveMatch] = useState(null);
  const [selectedGameId, setSelectedGameId] = useState("cs2");
  const [selectedRegionId, setSelectedRegionId] = useState("sa-sp");
  const [customHost, setCustomHost] = useState("");
  const [useCustomHost, setUseCustomHost] = useState(false);
  const [searchGameQuery, setSearchGameQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("TODOS");

  const [isTestingLatency, setIsTestingLatency] = useState(false);
  const [latencyResult, setLatencyResult] = useState(null);
  const [isBenchmarkingMulti, setIsBenchmarkingMulti] = useState(false);
  const [multiRouteResult, setMultiRouteResult] = useState(null);
  const [isTestingMtu, setIsTestingMtu] = useState(false);
  const [mtuResult, setMtuResult] = useState(null);

  const [isTracingRoute, setIsTracingRoute] = useState(false);
  const [currentTraceId, setCurrentTraceId] = useState("");
  const [tracerouteHops, setTracerouteHops] = useState([]);
  const [tracerouteAnalysis, setTracerouteAnalysis] = useState(null);
  const [copiedIp, setCopiedIp] = useState(null);
  const tracerouteSectionRef = useRef(null);

  const [selectedProviderId, setSelectedProviderId] = useState("google");

  const [flushDnsAfterApply, setFlushDnsAfterApply] = useState(true);
  const [renewIpAfterApply, setRenewIpAfterApply] = useState(false);

  const [isFlushingDns, setIsFlushingDns] = useState(false);
  const [isRenewingIp, setIsRenewingIp] = useState(false);
  const [isResettingWinsock, setIsResettingWinsock] = useState(false);
  const [isResettingTcpip, setIsResettingTcpip] = useState(false);
  const [tcpipAsk, setTcpipAsk] = useState(null);
  const [isApplyingDns, setIsApplyingDns] = useState(false);
  const [isRestoringDns, setIsRestoringDns] = useState(false);
  const [appliedDns, setAppliedDns] = useState(null);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [actionAlert, setActionAlert] = useState(null);

  const alertTimerRef = useRef(null);
  const copyTimerRef = useRef(null);
  const scrollTimerRef = useRef(null);

  const showTempAlert = useCallback((alert, durationMs = 5000) => {
    setActionAlert(alert);
    if (alertTimerRef.current) clearTimeout(alertTimerRef.current);
    alertTimerRef.current = setTimeout(() => setActionAlert(null), durationMs);
  }, []);

  useEffect(() => {
    return () => {
      if (alertTimerRef.current) clearTimeout(alertTimerRef.current);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    };
  }, []);

  const fetchNetworkDetails = useCallback(async (force=true) => {
    if (!window.api?.invoke) return;
    try {
      const [res, adaptRes] = await Promise.all([
        panelRead("network:get-details",undefined,force),
        panelRead("network:get-adapters",undefined,force),
      ]);
      if (res?.ok) setNetworkDetails(res);
      if (adaptRes?.ok && Array.isArray(adaptRes.adapters)) {
        setAdapters(adaptRes.adapters);
        setSelectedIfIndex((current) => {
          if (current && adaptRes.adapters.some(a => a.ifIndex === current)) return current;
          const def =
            adaptRes.adapters.find((a) => a.defaultRoute) ||
            adaptRes.adapters.find((a) => a.status === "Up") ||
            adaptRes.adapters[0];
          return def ? def.ifIndex : res?.ifIndex || 0;
        });
      }
    } catch (err) {
      console.error("[Network Details Fetch Error]", err);
    }
  }, []);

  const fetchGames = useCallback(async () => {
    if (!window.api?.invoke) return;
    try {
      const gamesRes = await window.api.invoke("routing:detect-games");
      if (gamesRes?.ok || gamesRes?.catalog?.length) {
        setGamesCatalog(gamesRes.catalog || []);
        setDetectedGames(gamesRes.detectedGames || []);
        setActiveMatch(gamesRes.activeMatch || null);
        if (gamesRes.detectedGames?.length > 0) {
          const activeGame = gamesRes.detectedGames[0];
          setSelectedGameId(activeGame.id);
          if (activeGame.regions?.length > 0) setSelectedRegionId(activeGame.regions[0].id);
        }
      }
    } catch (e) {
      console.error("[Smart Routing Init Error]", e);
    }
  }, []);

  useEffect(() => {
    fetchNetworkDetails(false);
    fetchGames();
  }, [fetchNetworkDetails, fetchGames]);

  useEffect(() => {
    if (!window.api || typeof window.api.on !== "function") return;
    const unsub = window.api.on("routing:traceroute-hop", (data) => {
      if (!data) return;
      const hop = data.hop && typeof data.hop === "object" && data.hop.hop ? data.hop : data;
      if (data.traceId) setCurrentTraceId(data.traceId);
      if (!hop || typeof hop !== "object" || typeof hop.hop !== "number") return;

      setTracerouteHops((prev) => {
        const idx = prev.findIndex((h) => h.hop === hop.hop);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = hop;
          return next;
        }
        return [...prev, hop].sort((a, b) => (a.hop || 0) - (b.hop || 0));
      });
    });
    return () => {
      if (typeof unsub === "function") unsub();
    };
  }, []);

  const activeGame = useMemo(
    () => gamesCatalog.find((g) => g.id === selectedGameId) || gamesCatalog[0],
    [gamesCatalog, selectedGameId]
  );

  const activeRegion = useMemo(() => {
    if (!activeGame?.regions) return null;
    return activeGame.regions.find((r) => r.id === selectedRegionId) || activeGame.regions[0];
  }, [activeGame, selectedRegionId]);

  const effectiveTargetHost = useMemo(() => {
    if (useCustomHost && customHost.trim()) return customHost.trim();
    return activeRegion?.host || activeRegion?.defaultIp || "community.cloudflare.steamstatic.com";
  }, [useCustomHost, customHost, activeRegion]);

  const gameCategories = useMemo(() => {
    const cats = new Set(["TODOS"]);
    gamesCatalog.forEach((g) => {
      if (g.category) cats.add(g.category);
    });
    return Array.from(cats);
  }, [gamesCatalog]);

  const filteredGames = useMemo(() => {
    const q = searchGameQuery.trim().toLowerCase();
    return gamesCatalog.filter((g) => {
      const matchesSearch = !q || g.name.toLowerCase().includes(q) || g.publisher?.toLowerCase().includes(q);
      const matchesCategory = selectedCategory === "TODOS" || g.category === selectedCategory;
      return matchesSearch && matchesCategory;
    });
  }, [gamesCatalog, searchGameQuery, selectedCategory]);

  const adapterId = selectedIfIndex || networkDetails.ifIndex;
  const adapter = adapters.find(a => a.ifIndex === adapterId);
  const dnsDetails = adapter ? { ...networkDetails, ifIndex:adapterId, adapterName:adapter.name,
    dnsServers:adapter.dnsServers || [], isDhcp:adapter.isDhcp } : networkDetails;
  // Só o DNS que a pessoa acabou de aplicar aparece sem borrão, e só após a releitura do Windows.
  const appliedHere = appliedDns?.ifIndex === adapterId ? appliedDns : null;
  const dnsConfirmed = Boolean(appliedHere && dnsDetails.dnsServers?.includes(appliedHere.primary));
  const dnsTest = useDnsTest(adapterId, activeTab === "dns", hasEntitlement(NETWORK_KEYS.DNS_ADVANCED_BENCHMARK),
    hasEntitlement(NETWORK_KEYS.DNS_ADVANCED_HISTORY), showTempAlert, setSelectedProviderId);
  const benchmarkList = dnsTest.report?.results || INITIAL_DNS_PROVIDERS;
  const recommendedProvider = dnsTest.report?.recommended || null;
  const isBenchmarking = Boolean(dnsTest.running);
  useEffect(() => { setShowConfirmModal(false); setSelectedProviderId("google"); }, [adapterId]);

  const activeSelectedProvider = useMemo(
    () =>
      benchmarkList.find((p) => p.id === selectedProviderId) ||
      INITIAL_DNS_PROVIDERS.find((p) => p.id === selectedProviderId) ||
      INITIAL_DNS_PROVIDERS[0],
    [benchmarkList, selectedProviderId]
  );

  const isSelectedCurrentlyApplied = useMemo(
    () => Boolean(dnsDetails.dnsServers?.includes(activeSelectedProvider?.primary)),
    [dnsDetails.dnsServers, activeSelectedProvider]
  );

  const handleTestLatency = async (overrideHost = null) => {
    if (!window.api?.invoke || isTestingLatency) return;
    const targetHost =
      typeof overrideHost === "string" && overrideHost.trim()
        ? overrideHost.trim()
        : effectiveTargetHost;
    setIsTestingLatency(true);
    setActionAlert({ type: "info", title: "Medição em andamento", message: `Sondando ${hideIp && isIp(targetHost) ? "o destino" : targetHost}...` });
    try {
      const res = await window.api.invoke("routing:test-target", { host: targetHost, samples: 6 });
      if (res?.ok) {
        setLatencyResult(res);
        showTempAlert({
          type: "success",
          title: "Diagnóstico Concluído",
          message: `Média ${res.avgRtt} ms | Jitter ${res.jitter} ms | Perda ${res.lossPercent}%`,
        });
      } else {
        throw new Error(res?.error || "Falha ao medir latência.");
      }
    } catch (err) {
      showTempAlert({ type: "error", title: "Erro na Sondagem", message: String(err?.message || err) });
    } finally {
      setIsTestingLatency(false);
    }
  };

  const handleBenchmarkMulti = async () => {
    if (!window.api?.invoke || isBenchmarkingMulti) return;
    if (!hasEntitlement(NETWORK_KEYS.MULTI_PATH_BENCHMARK)) {
      showTempAlert({ type: "warning", title: "Recurso Exclusivo VIP", message: "Disponível para assinantes VIP." });
      return;
    }
    setIsBenchmarkingMulti(true);
    setActionAlert({ type: "info", title: "Comparando Rota", message: `Medindo ${hideIp && isIp(effectiveTargetHost) ? "o destino" : effectiveTargetHost} vs backbone...` });
    try {
      const res = await window.api.invoke("routing:benchmark-multi", {
        host: effectiveTargetHost,
        port: activeRegion?.port || 443,
      });
      if (res?.ok) {
        setMultiRouteResult(res);
        showTempAlert({ type: "success", title: "Comparação Concluída", message: res.recommendation || "Medição concluída." }, 6000);
      } else {
        throw new Error(res?.error || "Falha ao comparar rotas.");
      }
    } catch (err) {
      showTempAlert({ type: "error", title: "Erro no Comparativo", message: String(err?.message || err) });
    } finally {
      setIsBenchmarkingMulti(false);
    }
  };

  const handleTestMtu = async () => {
    if (!window.api?.invoke || isTestingMtu) return;
    if (!hasEntitlement(NETWORK_KEYS.MTU_ADVANCED)) {
      showTempAlert({ type: "warning", title: "Recurso Exclusivo VIP", message: "Disponível para assinantes VIP." });
      return;
    }
    setIsTestingMtu(true);
    setActionAlert({ type: "info", title: "Calibrando MTU", message: "Testando tamanho máximo sem fragmentação..." });
    try {
      const res = await window.api.invoke("routing:test-mtu", { host: effectiveTargetHost || "1.1.1.1" });
      if (res?.ok) {
        setMtuResult(res);
        showTempAlert({ type: "success", title: "Calibração Concluída", message: `MTU ${res.mtu?.optimalMtu ?? "--"} | Nota ${res.bufferbloat?.bloatGrade}` }, 6000);
      } else {
        throw new Error(res?.error || "Falha no teste de MTU.");
      }
    } catch (err) {
      showTempAlert({ type: "error", title: "Erro no Teste de MTU", message: String(err?.message || err) });
    } finally {
      setIsTestingMtu(false);
    }
  };

  const handleStartTraceroute = async () => {
    if (!window.api?.invoke || isTracingRoute) return;
    setIsTracingRoute(true);
    setTracerouteHops([]);
    setTracerouteAnalysis(null);
    setActionAlert({ type: "info", title: "Traceroute Iniciado", message: `Rastreando até ${hideIp && isIp(effectiveTargetHost) ? "o destino" : effectiveTargetHost}...` });
    if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    scrollTimerRef.current = setTimeout(() => tracerouteSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 100);

    try {
      const res = await window.api.invoke("routing:traceroute", {
        host: effectiveTargetHost,
        defaultIp: activeRegion?.defaultIp || "104.16.24.4",
        maxHops: 20,
      });
      if (res?.ok) {
        if (res.traceId) setCurrentTraceId(res.traceId);
        if (Array.isArray(res.hops) && res.hops.length > 0) setTracerouteHops(res.hops);
        setTracerouteAnalysis(res.analysis || null);
        showTempAlert({
          type: res.canceled ? "info" : "success",
          title: res.canceled ? "Traceroute Cancelado" : "Traceroute Concluído",
          message: `${res.totalHops || 0} saltos mapeados.`,
        });
      } else {
        throw new Error(res?.error || "Falha ao rastrear rota.");
      }
    } catch (err) {
      showTempAlert({ type: "error", title: "Erro no Traceroute", message: String(err?.message || err) });
    } finally {
      setIsTracingRoute(false);
    }
  };

  const handleCancelTraceroute = async () => {
    if (!window.api?.invoke) return;
    try {
      await window.api.invoke("routing:cancel-traceroute", { traceId: currentTraceId });
      setIsTracingRoute(false);
      showTempAlert({ type: "info", title: "Traceroute Interrompido", message: "Rastreamento cancelado." }, 3500);
    } catch (_) {}
  };

  const handleCopyIp = (ip) => {
    if (!ip || ip.includes("---")) return;
    try {
      navigator.clipboard?.writeText?.(ip)?.catch?.(() => {});
      setCopiedIp(ip);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedIp(null), 2000);
    } catch (_) {}
  };


  const handleFlushDns = async () => {
    if (!window.api?.invoke) return;
    setIsFlushingDns(true);
    try {
      const res = await window.api.invoke("network:flush-dns");
      dropRead("network:get-details", "network:get-adapters");
      if (!res?.ok) throw new Error(res?.error || "Falha ao limpar DNS.");
      showTempAlert({ type: "success", title: "Cache DNS Limpo", message: "O Windows vai buscar os endereços de novo." }, 4000);
    } catch (err) {
      showTempAlert({ type: "error", title: "Cache DNS não foi limpo", message: String(err?.message || err) }, 9000);
    } finally {
      setIsFlushingDns(false);
    }
  };

  const handleRenewIp = async () => {
    if (!window.api?.invoke) return;
    setIsRenewingIp(true);
    try {
      const res = await window.api.invoke("network:renew-ip", { adapterName: networkDetails.adapterName });
      dropRead("network:get-details", "network:get-adapters");
      if (res?.fixedIp) {
        showTempAlert({ type: "info", title: "IP fixo", message: res.error }, 9000);
        return;
      }
      if (!res?.ok) throw new Error(res?.error || "Falha ao renovar IP.");
      showTempAlert({ type: "success", title: "IP Renovado", message: "O roteador confirmou o endereço." }, 4000);
      fetchNetworkDetails();
    } catch (err) {
      showTempAlert({ type: "error", title: "IP não foi renovado", message: String(err?.message || err) }, 9000);
    } finally {
      setIsRenewingIp(false);
    }
  };

  const handleResetWinsock = async () => {
    if (!window.api?.invoke) return;
    setIsResettingWinsock(true);
    try {
      const res = await window.api.invoke("network:reset-winsock");
      dropRead("network:get-details", "network:get-adapters");
      if (!res?.ok) throw new Error(res?.error || "Falha ao redefinir Winsock.");
      showTempAlert({ type: "success", title: "Winsock Redefinido", message: "Reinicie o PC para concluir." }, 9000);
    } catch (err) {
      showTempAlert({ type: "error", title: "Winsock não foi redefinido", message: String(err?.message || err) }, 9000);
    } finally {
      setIsResettingWinsock(false);
    }
  };

  // O reset pode apagar endereços fixos, como o do Radmin VPN, então a pessoa confirma antes.
  const askResetTcpip = async () => {
    if (!window.api?.invoke || isResettingTcpip) return;
    setIsResettingTcpip(true);
    try {
      const res = await window.api.invoke("network:fixed-ip-adapters").catch(() => null);
      setTcpipAsk({ adapters: res?.ok ? res.adapters : null });
    } finally {
      setIsResettingTcpip(false);
    }
  };

  const handleResetTcpip = async () => {
    if (!window.api?.invoke) return;
    setTcpipAsk(null);
    setIsResettingTcpip(true);
    try {
      const res = await window.api.invoke("network:reset-tcpip");
      dropRead("network:get-details", "network:get-adapters");
      if (!res?.ok) throw new Error(res?.error || "Falha ao redefinir TCP/IP.");
      showTempAlert({ type: "success", title: "TCP/IP Redefinido", message: "Reinicie o PC para concluir." }, 9000);
    } catch (err) {
      showTempAlert({ type: "error", title: "TCP/IP não foi redefinido", message: String(err?.message || err) }, 9000);
    } finally {
      setIsResettingTcpip(false);
    }
  };

  const handleApplyDns = async (provider) => {
    if (!window.api?.invoke) return;
    setShowConfirmModal(false);
    setIsApplyingDns(true);
    setAppliedDns(null);
    try {
      const targetIfIndex = selectedIfIndex || networkDetails.ifIndex;
      const res = await window.api.invoke("network:set-dns", {
        ifIndex: targetIfIndex,
        provider: provider.id,
        name: provider.name,
        primary: provider.primary,
        secondary: provider.secondary,
        primaryIpv6: provider.primaryIpv6,
        secondaryIpv6: provider.secondaryIpv6,
        flushDns: flushDnsAfterApply,
        renewIp: renewIpAfterApply,
      });
      dropRead("network:get-details", "network:get-adapters");
      if (!res?.ok) throw new Error(res?.error || "Falha ao aplicar DNS.");
      await fetchNetworkDetails();
      setAppliedDns({ ifIndex: targetIfIndex, name: provider.name, primary: provider.primary, secondary: provider.secondary });
      showTempAlert({ type: "success", title: "DNS Aplicado", message: `${provider.name} configurado com sucesso.` }, 7000);
    } catch (err) {
      showTempAlert({ type: "error", title: "Erro no DNS", message: String(err?.message || err) }, 7000);
    } finally {
      setIsApplyingDns(false);
    }
  };

  const handleRestoreAutoDns = async () => {
    if (!window.api?.invoke) return;
    setIsRestoringDns(true);
    try {
      const res = await window.api.invoke("network:restore-dns", {
        ifIndex: selectedIfIndex || networkDetails.ifIndex,
        mode: "auto",
      });
      dropRead("network:get-details", "network:get-adapters");
      if (!res?.ok) throw new Error(res?.error || "Falha ao restaurar DHCP.");
      showTempAlert({ type: "success", title: "DHCP Restaurado", message: "DNS automático restaurado." });
      setAppliedDns(null);
      fetchNetworkDetails();
    } catch (err) {
      showTempAlert({ type: "error", title: "Erro", message: String(err?.message || err) });
    } finally {
      setIsRestoringDns(false);
    }
  };

  const handleRestorePreviousDns = async () => {
    if (!window.api?.invoke) return;
    setIsRestoringDns(true);
    try {
      const res = await window.api.invoke("network:restore-dns", {
        ifIndex: selectedIfIndex || networkDetails.ifIndex,
        mode: "previous",
      });
      dropRead("network:get-details", "network:get-adapters");
      if (!res?.ok) throw new Error(res?.error || "Nenhum backup anterior encontrado.");
      showTempAlert({ type: "success", title: "Backup Restaurado", message: res.message || "DNS anterior restaurado." });
      setAppliedDns(null);
      fetchNetworkDetails();
    } catch (err) {
      showTempAlert({ type: "error", title: "Erro", message: String(err?.message || err) });
    } finally {
      setIsRestoringDns(false);
    }
  };

  const connectionStatus=(
      <section className="rounded-2xl bg-[#0e0f14] border border-[#1c1e26] p-4 shadow-xl space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="text-sm font-bold text-white">Estado da Conexão</span>
            {adapters.length > 0 && (
              <select
                disabled={isBenchmarking || isApplyingDns || isRestoringDns}
                value={selectedIfIndex || networkDetails.ifIndex}
                onChange={(e) => {
                  const idx = Number(e.target.value);
                  setSelectedIfIndex(idx);
                  const chosen = adapters.find((a) => a.ifIndex === idx);
                  if (chosen) {
                    setNetworkDetails((prev) => ({
                      ...prev,
                      ifIndex: chosen.ifIndex,
                      adapterName: chosen.name,
                      adapterDesc: chosen.description,
                      mediaType: chosen.mediaType,
                      localIp: chosen.ipAddresses?.[0] || prev.localIp,
                      dnsServers: chosen.dnsServers || [],
                      isDhcp: chosen.isDhcp,
                    }));
                  }
                }}
                className="bg-[#141520] border border-[#232535] rounded-xl px-2.5 py-1 text-white font-semibold text-xs outline-none cursor-pointer"
              >
                {adapters.map((ad, idx) => (
                  <option key={`${ad.ifIndex ?? "ad"}-${idx}`} value={ad.ifIndex} className="bg-[#12131b]">
                    {ad.name} ({ad.mediaType}){ad.defaultRoute ? " — Rota Padrão" : ""}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => setHideIp(!hideIp)}
              className="px-2.5 py-1 rounded-xl text-xs font-semibold flex items-center gap-1.5 border bg-[var(--surface-secondary)] border-[var(--border-color)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
            >
              {hideIp ? <EyeOff size={13} /> : <Eye size={13} />}
              <span>{hideIp ? "IPs Ocultos" : "IPs Visíveis"}</span>
            </button>
          </div>

          <span
            className={`text-[10.5px] font-bold px-2.5 py-0.5 rounded-full border ${
              networkDetails.isConnected
                ? "text-emerald-400 bg-emerald-500/10 border-emerald-500/25"
                : "text-rose-400 bg-rose-500/10 border-rose-500/25"
            }`}
          >
            {networkDetails.isConnected ? "INTERNET CONECTADA" : "OFFLINE"}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="rounded-xl bg-[#13141c] border border-[#1e202d] p-3">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase text-[#A1A1B2] mb-1">
              <Monitor size={14} className="text-[#8B7CFF]" />
              <span>Este PC</span>
            </div>
            <BlurredIp ip={networkDetails.localIp} hideAll={hideIp} />
          </div>

          <div className="rounded-xl bg-[#13141c] border border-[#1e202d] p-3">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase text-[#A1A1B2] mb-1">
              <Wifi size={14} className="text-[#38bdf8]" />
              <span>Adaptador</span>
            </div>
            <div className="text-xs font-black text-white truncate">{networkDetails.adapterName}</div>
          </div>

          <div className="rounded-xl bg-[#13141c] border border-[#1e202d] p-3">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase text-[#A1A1B2] mb-1">
              <Router size={14} className="text-[var(--text-secondary)]" />
              <span>Gateway</span>
            </div>
            <BlurredIp ip={networkDetails.gateway} hideAll={hideIp} />
          </div>

          <div className="rounded-xl bg-[#151726] border border-[var(--border-color)] p-3">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase text-[var(--text-secondary)] mb-1">
              <Server size={14} className="text-[var(--text-secondary)]" />
              <span>DNS Atual</span>
            </div>
            <BlurredIp ip={dnsDetails.dnsServers?.[0]} fallback="DHCP" hideAll={hideIp && !dnsConfirmed} />
          </div>

          <div className="rounded-xl bg-[#13141c] border border-[#1e202d] p-3">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase text-[#A1A1B2] mb-1">
              <Globe size={14} className={networkDetails.isConnected ? "text-emerald-400" : "text-rose-400"} />
              <span>Internet</span>
            </div>
            <div className="text-xs font-black text-white">
              {Number.isFinite(Number(networkDetails.internetPing)) ? `${networkDetails.internetPing} ms` : "—"}
            </div>
          </div>
        </div>
      </section>
  );
  return (
    <div className="network-page mx-auto max-w-7xl px-4 md:px-8 pt-4 pb-28 space-y-6 text-[#F5F5F7] select-none relative">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl sm:text-[26px] font-black text-white tracking-tight">Rede e Ping</h1>
            <span className="sem-ok-text text-[10.5px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border border-[var(--border-color)] bg-[var(--surface-secondary)]">100% Grátis</span>
          </div>
          <p className="text-xs text-[#A1A1B2] mt-0.5">
            Compare regiões, encontre o DNS mais rápido e diagnostique sua conexão gratuitamente.
          </p>
        </div>

        {actionAlert && (
          <div
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2.5 border shadow-lg ${
              actionAlert.type === "success"
                ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
                : actionAlert.type === "error"
                  ? "bg-rose-500/15 border-rose-500/30 text-rose-300"
                  : "bg-[#7A6CEB]/15 border-[#7A6CEB]/30 text-[#8B7CFF]"
            }`}
          >
            {actionAlert.type === "success" ? (
              <CheckCircle2 size={15} className="shrink-0 text-emerald-400" />
            ) : actionAlert.type === "error" ? (
              <AlertCircle size={15} className="shrink-0 text-rose-400" />
            ) : (
              <Sparkles size={15} className="shrink-0 text-[#8B7CFF]" />
            )}
            <div className="flex max-w-sm flex-col">
              <span className="font-bold text-[11px]">{actionAlert.title}</span>
              <span className="text-[11px] leading-snug opacity-85">{actionAlert.message}</span>
            </div>
          </div>
        )}
      </header>

      <div className="flex items-center gap-1.5 bg-[#0e0f14] p-1 rounded-xl border border-[#1c1e26] w-fit flex-wrap">
        <button
          type="button"
          onClick={() => setActiveTab("routing")}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-2 cursor-pointer ${
            activeTab === "routing" ? "bg-[#1f212c] text-white" : "text-[#A1A1B2] hover:text-white"
          }`}
        >
          <Route size={14} className={activeTab === "routing" ? "text-[#8B7CFF]" : ""} />
          <span>Ping por região</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("dns")}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-2 cursor-pointer ${
            activeTab === "dns" ? "bg-[#1f212c] text-white" : "text-[#A1A1B2] hover:text-white"
          }`}
        >
          <Activity size={14} className={activeTab === "dns" ? "text-[#8B7CFF]" : ""} />
          <span>Teste de DNS</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("tools")}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-2 cursor-pointer ${
            activeTab === "tools" ? "bg-[#1f212c] text-white" : "text-[#A1A1B2] hover:text-white"
          }`}
        >
          <Sliders size={14} className={activeTab === "tools" ? "text-[#8B7CFF]" : ""} />
          <span>Ferramentas de Conexão</span>
        </button>
      </div>

      {connectionStatus}

      {activeTab === "routing" && (
        <QuickRouting game={activeGame} games={gamesCatalog}
          allowed={true}
          busy={isTestingLatency || isBenchmarkingMulti || isTestingMtu || isTracingRoute || isBenchmarking}
          pick={id=>{
            setSelectedGameId(id);
            setSelectedRegionId(gamesCatalog.find(g=>g.id===id)?.regions?.[0]?.id||"");
            setUseCustomHost(false);
          }}>
        <Suspense fallback={netTabFallback}>
        <SmartRoutingTab
          hideIp={hideIp}
          networkDetails={networkDetails}
          detectedGames={detectedGames}
          activeMatch={activeMatch}
          gamesCatalog={gamesCatalog}
          selectedGameId={selectedGameId}
          setSelectedGameId={setSelectedGameId}
          selectedRegionId={selectedRegionId}
          setSelectedRegionId={setSelectedRegionId}
          useCustomHost={useCustomHost}
          setUseCustomHost={setUseCustomHost}
          customHost={customHost}
          setCustomHost={setCustomHost}
          searchGameQuery={searchGameQuery}
          setSearchGameQuery={setSearchGameQuery}
          selectedCategory={selectedCategory}
          setSelectedCategory={setSelectedCategory}
          gameCategories={gameCategories}
          filteredGames={filteredGames}
          activeGame={activeGame}
          activeRegion={activeRegion}
          effectiveTargetHost={effectiveTargetHost}
          isTestingLatency={isTestingLatency}
          isBenchmarkingMulti={isBenchmarkingMulti}
          isTestingMtu={isTestingMtu}
          isTracingRoute={isTracingRoute}
          latencyResult={latencyResult}
          multiRouteResult={multiRouteResult}
          mtuResult={mtuResult}
          tracerouteHops={tracerouteHops}
          tracerouteAnalysis={tracerouteAnalysis}
          tracerouteSectionRef={tracerouteSectionRef}
          copiedIp={copiedIp}
          hasEntitlement={hasEntitlement}
          onTestLatency={() => handleTestLatency()}
          onBenchmarkMulti={handleBenchmarkMulti}
          onTestMtu={handleTestMtu}
          onStartTraceroute={handleStartTraceroute}
          onCancelTraceroute={handleCancelTraceroute}
          onCopyIp={handleCopyIp}
          onTestActiveMatch={() => {
            if (!activeMatch) return;
            setCustomHost(activeMatch.serverIp);
            setUseCustomHost(true);
            handleTestLatency(activeMatch.serverIp);
          }}
        />
        </Suspense>
        </QuickRouting>
      )}

      {activeTab === "dns" && (
        <QuickDns test={dnsTest} allowed={true}
          changing={isApplyingDns || isRestoringDns || isFlushingDns} review={setShowConfirmModal}
          select={setSelectedProviderId} dns={dnsDetails.dnsServers}
          applied={appliedHere} confirmed={dnsConfirmed} adapterName={dnsDetails.adapterName}>
        <Suspense fallback={netTabFallback}>
        <DnsBenchmarkTab
          hideIp={hideIp && !dnsConfirmed}
          networkDetails={dnsDetails}
          benchmarkList={benchmarkList}
          isBenchmarking={isBenchmarking}
          test={dnsTest}
          selectedProviderId={selectedProviderId}
          setSelectedProviderId={setSelectedProviderId}
          recommendedProvider={recommendedProvider}
          activeSelectedProvider={activeSelectedProvider}
          isSelectedCurrentlyApplied={isSelectedCurrentlyApplied}
          flushDnsAfterApply={flushDnsAfterApply}
          setFlushDnsAfterApply={setFlushDnsAfterApply}
          renewIpAfterApply={renewIpAfterApply}
          setRenewIpAfterApply={setRenewIpAfterApply}
          isFlushingDns={isFlushingDns}
          isApplyingDns={isApplyingDns}
          isRestoringDns={isRestoringDns}
          showConfirmModal={showConfirmModal}
          setShowConfirmModal={setShowConfirmModal}
          hasEntitlement={hasEntitlement}
          onRunDnsBenchmark={dnsTest.run}
          onFlushDns={handleFlushDns}
          onRestoreAutoDns={handleRestoreAutoDns}
          onRestorePreviousDns={handleRestorePreviousDns}
          onApplyDns={handleApplyDns}
        />
        </Suspense>
        </QuickDns>
      )}

      {activeTab === "tools" && (
        <Suspense fallback={netTabFallback}>
        <NetworkToolsTab
          isFlushingDns={isFlushingDns}
          isRenewingIp={isRenewingIp}
          isResettingWinsock={isResettingWinsock}
          isResettingTcpip={isResettingTcpip}
          isTestingMtu={isTestingMtu}
          mtuResult={mtuResult}
          hasEntitlement={hasEntitlement}
          onFlushDns={handleFlushDns}
          onRenewIp={handleRenewIp}
          onResetWinsock={handleResetWinsock}
          onResetTcpip={askResetTcpip}
          onTestMtu={handleTestMtu}
          notice={actionAlert}
        />
        </Suspense>
      )}
      <ConfirmDialog
        open={Boolean(tcpipAsk)}
        title="Redefinir o TCP/IP?"
        confirmLabel="Redefinir"
        message={(tcpipAsk?.adapters?.length
          ? `Estes adaptadores usam IP fixo e podem perder o endereço: ${tcpipAsk.adapters.join(", ")}.\nSe isso acontecer, abra o programa da VPN de novo ou digite o IP outra vez.`
          : tcpipAsk?.adapters
            ? "Nenhum adaptador conectado usa IP fixo."
            : "Se você usa IP fixo ou uma VPN como o Radmin, o endereço pode ser apagado.") + "\n\nO PC precisa ser reiniciado para concluir."}
        onConfirm={handleResetTcpip}
        onCancel={() => setTcpipAsk(null)}
      />
    </div>
  );
}
