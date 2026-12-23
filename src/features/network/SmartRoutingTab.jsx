import React from "react";
import {
  Activity,
  Check,
  Copy,
  Crosshair,
  Gamepad2,
  Gauge,
  Info,
  RefreshCw,
  Route,
  Search,
  Server,
  ShieldCheck,
  StopCircle,
  X,
  Zap,
} from "lucide-react";
import { NETWORK_KEYS } from "../../store/entitlementsStore.js";
import { VipFeatureLock, VipBadge } from "../../components/VipFeatureLock.jsx";
import GamePaths from "./GamePaths.jsx";
import NetworkMonitor from "./NetworkMonitor.jsx";
import { BlurredIp, GAME_ICONS, isIp } from "./constants.jsx";

export default function SmartRoutingTab({
  hideIp,
  networkDetails,
  detectedGames,
  activeMatch,
  gamesCatalog,
  selectedGameId,
  setSelectedGameId,
  selectedRegionId,
  setSelectedRegionId,
  useCustomHost,
  setUseCustomHost,
  customHost,
  setCustomHost,
  searchGameQuery,
  setSearchGameQuery,
  selectedCategory,
  setSelectedCategory,
  gameCategories,
  filteredGames,
  activeGame,
  activeRegion,
  effectiveTargetHost,
  isTestingLatency,
  isBenchmarkingMulti,
  isTestingMtu,
  isTracingRoute,
  latencyResult,
  multiRouteResult,
  mtuResult,
  tracerouteHops,
  tracerouteAnalysis,
  tracerouteSectionRef,
  copiedIp,
  hasEntitlement,
  onTestLatency,
  onBenchmarkMulti,
  onTestMtu,
  onStartTraceroute,
  onCancelTraceroute,
  onCopyIp,
  onTestActiveMatch,
}) {
  const selectedGame = gamesCatalog.find((g) => g.id === selectedGameId) || activeGame;

  return (
    <div className="space-y-4">
      {detectedGames.length > 0 && (
        <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-[#181230] via-[#0d0c17] to-[#0a0912] border border-[#7A6CEB]/40 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-xl shadow-black/30">
          <div className="flex items-start sm:items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-[#7A6CEB]/20 border border-[#7A6CEB]/40 flex items-center justify-center text-[#A78BFA] shrink-0">
              <Gamepad2 size={22} />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs sm:text-sm font-black text-white">{detectedGames[0].name} em Execução</span>
                <span className="text-[9px] font-black text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 rounded-full flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  ATIVO (PID {detectedGames[0].pid})
                </span>
              </div>

              {activeMatch ? (
                <div className="text-xs text-[#A1A1B2] mt-1.5 flex items-center gap-2 flex-wrap">
                  <span className="text-emerald-400 font-bold flex items-center gap-1">
                    <Activity size={12} />
                    Servidor da Partida:
                  </span>
                  <BlurredIp ip={activeMatch.serverIp} hideAll={hideIp} className="text-xs" />
                  <span className="font-mono text-[11px] text-[#696979]">
                    (Porta {activeMatch.serverPort} {activeMatch.protocol})
                  </span>
                </div>
              ) : (
                <p className="text-xs text-[#A1A1B2] mt-1">
                  Processo <strong>{detectedGames[0].executable}</strong> monitorado.
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            {activeMatch && (
              <button
                type="button"
                onClick={onTestActiveMatch}
                className="px-3.5 py-1.5 rounded-xl bg-emerald-500/20 border border-emerald-500/40 hover:bg-emerald-500/30 text-emerald-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Crosshair size={13} />
                <span>Testar Partida</span>
              </button>
            )}
            <button
              type="button"
              onClick={onBenchmarkMulti}
              disabled={isBenchmarkingMulti}
              className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-[#2563eb] to-[#7A6CEB] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <Zap size={13} className={isBenchmarkingMulti ? "animate-spin" : ""} />
              <span>{isBenchmarkingMulti ? "Medindo..." : "Comparar Rota vs Baseline"}</span>
            </button>
          </div>
        </div>
      )}

      {/* Catálogo de Jogos e Seletor de Host */}
      <div className="rounded-2xl bg-[#0c0d12] border border-[#1c1e28] p-5 space-y-4 shadow-xl shadow-black/30">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
              <Crosshair size={17} className="text-[#8B7CFF]" />
              <span>Catálogo de Jogos & Diagnóstico de Rotas</span>
            </h3>
            <p className="text-xs text-[#A1A1B2] mt-0.5">
              Medições reais de latência ICMP/TCP, jitter RFC 3550 e comparação com referências globais.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setUseCustomHost(!useCustomHost)}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
              useCustomHost
                ? "bg-[#7A6CEB]/20 border-[#7A6CEB] text-[#A78BFA]"
                : "bg-[#14151e] border-[#232533] text-[#A1A1B2] hover:text-white"
            }`}
          >
            {useCustomHost ? "✓ IP Personalizado" : "+ Informar IP Manual"}
          </button>
        </div>

        {!useCustomHost && (
          <>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <div className="relative flex-1 max-w-sm">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#696979]" />
                <input
                  type="text"
                  value={searchGameQuery}
                  onChange={(e) => setSearchGameQuery(e.target.value)}
                  placeholder="Buscar jogo (CS2, Valorant, Apex, R6...)"
                  className="w-full rounded-xl bg-[#13141c] border border-[#1f212c] pl-9 pr-7 py-1.5 text-xs text-white placeholder-[#696979] focus:outline-none focus:border-[#7A6CEB]"
                />
                {searchGameQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchGameQuery("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-white/50 hover:text-white cursor-pointer"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                {gameCategories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold uppercase tracking-wider cursor-pointer ${
                      selectedCategory === cat
                        ? "bg-[#7A6CEB] text-white"
                        : "bg-[#14151e] border border-[#232533] text-[#A1A1B2] hover:text-white"
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-2.5">
              {filteredGames.map((game) => {
                const GameIcon = GAME_ICONS[game.id] || Gamepad2;
                const isSelected = selectedGameId === game.id;
                const isRunning = detectedGames.some((d) => d.id === game.id);

                return (
                  <button
                    key={game.id}
                    type="button"
                    onClick={() => {
                      setSelectedGameId(game.id);
                      if (game.regions?.length > 0) setSelectedRegionId(game.regions[0].id);
                    }}
                    className={`p-3 rounded-xl border flex flex-col items-center text-center gap-2 transition-all cursor-pointer relative ${
                      isSelected
                        ? "bg-[#161426] border-[#7A6CEB] text-white"
                        : "bg-[#101117] border-[#1b1c25] hover:border-[#2b2d3d] text-[#A1A1B2] hover:text-white"
                    }`}
                  >
                    {isRunning && (
                      <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                    )}
                    <GameIcon size={20} className={isSelected ? "text-[#8B7CFF]" : "text-[#696979]"} />
                    <div className="w-full">
                      <span className="text-[11px] font-bold truncate block">{game.name}</span>
                      <span className="text-[9px] text-[#696979] truncate block mt-0.5">{game.publisher}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </>
        )}

        {useCustomHost ? (
          <div className="p-4 rounded-xl bg-[#13141c] border border-[#1f212c] space-y-2.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#696979]">
              Endereço IP ou Host do Servidor de Jogo
            </span>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={customHost}
                onChange={(e) => setCustomHost(e.target.value)}
                placeholder="Ex: 104.16.24.4, 1.1.1.1 ou valve.net"
                className="flex-1 rounded-xl border border-[#232533] bg-[#0e0f14] px-4 py-2 text-xs text-white placeholder-[#696979] focus:border-[#7A6CEB] focus:outline-none font-mono"
              />
              <button
                type="button"
                onClick={() => setUseCustomHost(false)}
                className="px-3.5 py-2 rounded-xl text-xs text-[#A1A1B2] hover:text-white bg-[#14151e] border border-[#232533] cursor-pointer"
              >
                Voltar ao Catálogo
              </button>
            </div>
          </div>
        ) : (
          activeGame?.regions && (
            <div className="p-4 rounded-xl bg-[#13141c] border border-[#1f212c] space-y-2.5">
              <div className="flex items-center justify-between text-xs flex-wrap gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#696979]">
                  Regiões: <strong className="text-white">{activeGame.name}</strong>
                </span>
                <span className="text-[11px] text-[#A1A1B2] font-mono">
                  Host: {activeRegion?.host || activeRegion?.defaultIp}
                </span>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {activeGame.regions.map((reg) => {
                  const isRegSelected = selectedRegionId === reg.id;
                  return (
                    <button
                      key={reg.id}
                      type="button"
                      onClick={() => setSelectedRegionId(reg.id)}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer flex items-center gap-2 ${
                        isRegSelected
                          ? "bg-[#7A6CEB]/25 text-[#A78BFA] border border-[#7A6CEB]/50"
                          : "bg-[#0e0f14] text-[#A1A1B2] hover:text-white border border-[#232533]"
                      }`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${isRegSelected ? "bg-[#8B7CFF]" : "bg-[#696979]"}`} />
                      <span>{reg.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )
        )}

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-3 border-t border-[#181922]">
          <div className="text-xs text-[#A1A1B2]">
            Destino Selecionado: {isIp(effectiveTargetHost) ? <BlurredIp ip={effectiveTargetHost} hideAll={hideIp} /> : <strong className="text-white font-mono">{effectiveTargetHost}</strong>}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={onTestLatency}
              disabled={isTestingLatency || isTracingRoute}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#2563eb] to-[#7A6CEB] text-white text-xs font-bold flex items-center gap-2 cursor-pointer disabled:opacity-40"
            >
              <Zap size={14} className={isTestingLatency ? "animate-spin" : ""} />
              <span>{isTestingLatency ? "Medindo Rota..." : "Testar Latência & Jitter"}</span>
            </button>

            <button
              type="button"
              onClick={onBenchmarkMulti}
              disabled={isBenchmarkingMulti}
              className="px-4 py-2 rounded-xl bg-[#141520] hover:bg-[#1a1c28] border border-[#25283c] text-white text-xs font-bold flex items-center gap-2 cursor-pointer disabled:opacity-40"
            >
              <Activity size={14} className={isBenchmarkingMulti ? "animate-spin text-[#8B7CFF]" : "text-[#8B7CFF]"} />
              <span>{isBenchmarkingMulti ? "Comparando..." : "Comparar Rota vs Baseline"}</span>
            </button>

            <button
              type="button"
              onClick={onTestMtu}
              disabled={isTestingMtu}
              className="px-4 py-2 rounded-xl bg-[#141520] hover:bg-[#1a1c28] border border-[#25283c] text-white text-xs font-bold flex items-center gap-2 cursor-pointer disabled:opacity-40"
            >
              <Gauge size={14} className={isTestingMtu ? "animate-spin text-[#38bdf8]" : "text-[#38bdf8]"} />
              <span>{isTestingMtu ? "Testando MTU..." : "MTU & Bufferbloat"}</span>
            </button>

            {isTracingRoute ? (
              <button
                type="button"
                onClick={onCancelTraceroute}
                className="px-4 py-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-bold flex items-center gap-2 cursor-pointer"
              >
                <StopCircle size={14} />
                <span>Parar Traceroute</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onStartTraceroute}
                disabled={isTestingLatency}
                className="px-4 py-2 rounded-xl border border-[#232533] bg-[#14151e] hover:bg-[#1a1c28] text-[#A1A1B2] hover:text-white text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-40"
              >
                <Route size={14} className="text-[#8B7CFF]" />
                <span>Mapear Saltos</span>
              </button>
            )}
          </div>
        </div>
      </div>

      <NetworkMonitor key={[selectedGame?.id,activeRegion?.id,useCustomHost].join("/")}
        game={selectedGame} region={activeRegion} custom={useCustomHost}
        busy={isTestingLatency || isBenchmarkingMulti || isTestingMtu || isTracingRoute}/>

      {/* Comparativo REAL: Rota Direta vs Referência Backbone */}
      {multiRouteResult?.routes?.direct && (
        <div className="rounded-2xl bg-[#0c0d12] border border-[#1c1e28] p-5 sm:p-6 shadow-xl space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#1c1e28]">
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h4 className="text-base font-bold text-white flex items-center gap-2">
                  <Zap size={18} className="text-[#8B7CFF]" />
                  <span>Diagnóstico Comparativo Real (Destino vs Backbone)</span>
                </h4>
                <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-[#7A6CEB]/20 text-[#A78BFA] border border-[#7A6CEB]/40 font-mono">
                  {multiRouteResult.targetHost}
                </span>
              </div>
              <p className="text-xs text-[#A1A1B2] mt-1">{multiRouteResult.recommendation}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {[multiRouteResult.routes.direct, multiRouteResult.routes.reference].filter(Boolean).map((route, idx) => (
              <div key={idx} className="p-4.5 rounded-xl bg-[#13141c] border border-[#1f212c] flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="text-xs font-bold text-white">{route.name}</span>
                    <span className="text-[9.5px] font-bold px-2 py-0.5 rounded-md bg-white/[0.05] text-[#A1A1B2]">
                      {route.badge || "Medição Real"}
                    </span>
                  </div>
                  <div className="text-3xl font-black text-white font-mono my-2">
                    {route.avgRtt} <span className="text-sm font-sans text-steel-400">ms</span>
                  </div>
                  <div className="space-y-1 text-xs text-[#A1A1B2] pt-2 border-t border-white/[0.06]">
                    <div className="flex justify-between">
                      <span>Jitter RFC 3550:</span>
                      <strong className="text-white font-mono">{route.jitter} ms</strong>
                    </div>
                    <div className="flex justify-between">
                      <span>Perda de Pacotes:</span>
                      <strong className={`font-mono ${route.lossPercent > 0 ? "text-rose-400" : "text-emerald-400"}`}>
                        {route.lossPercent}%
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span>Mín / Máx:</span>
                      <span className="font-mono text-white/80">
                        {route.minRtt}ms / {route.maxRtt}ms
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {mtuResult && (
        <div className="rounded-2xl bg-[#0c0d12] border border-[#1c1e26] p-5 sm:p-6 shadow-xl space-y-4">
          <div className="pb-2 border-b border-[#1c1e28]">
            <h4 className="text-base font-bold text-white flex items-center gap-2">
              <Gauge size={18} className="text-[#38bdf8]" />
              <span>Diagnóstico de MTU & Bufferbloat</span>
            </h4>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4.5 rounded-xl bg-[#13141c] border border-[#1f212c] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase text-[#696979]">MTU Sem Fragmentação</span>
                <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  {mtuResult.mtu.mtuType}
                </span>
              </div>
              <div className="text-3xl font-black text-white font-mono">
                {mtuResult.mtu.optimalMtu != null ? mtuResult.mtu.optimalMtu : "--"}{" "}
                <span className="text-xs font-sans text-[#A1A1B2]">MTU</span>
              </div>
              <p className="text-xs text-[#A1A1B2]">{mtuResult.mtu.recommendation}</p>
            </div>

            <div className="p-4.5 rounded-xl bg-[#13141c] border border-[#1f212c] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase text-[#696979]">Ping com pacote grande</span>
                <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-md text-[#A1A1B2] bg-white/[0.04]">
                  Nota: {mtuResult.bufferbloat.bloatGrade}
                </span>
              </div>
              <div className="text-3xl font-black text-white font-mono">
                {mtuResult.bufferbloat.bloatDelta != null ? `+${mtuResult.bufferbloat.bloatDelta}` : "--"}{" "}
                <span className="text-xs font-sans text-[#A1A1B2]">ms a mais</span>
              </div>
              <p className="text-xs text-[#A1A1B2]">{mtuResult.bufferbloat.bloatDesc}</p>
            </div>
          </div>
        </div>
      )}

      {latencyResult && (
        <div className="rounded-2xl bg-[#0e0f14] border border-[#1c1e26] p-5 shadow-xl space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-[#1c1e28]">
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h4 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                  <Activity size={18} className="text-emerald-400" />
                  <span>Diagnóstico de Rota: {selectedGame?.name || "Destino"}</span>
                </h4>
                <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-[#7A6CEB]/20 text-[#A78BFA] border border-[#7A6CEB]/40 font-mono">
                  {latencyResult.targetHost}
                </span>
              </div>
              <p className="text-xs text-[#A1A1B2] mt-1">
                Horário: <strong className="text-white font-mono">{latencyResult.timestamp}</strong> • Método:{" "}
                <strong className="text-white font-mono">{latencyResult.method}</strong>
              </p>
            </div>
            <span className="text-xs font-black uppercase px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
              {latencyResult.routeQuality}
            </span>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-xl bg-[#13141c] border border-[#1f212c]">
              <span className="text-[10px] font-bold uppercase text-[#696979]">Latência Média</span>
              <div className="text-2xl font-black text-white font-mono my-1">{latencyResult.avgRtt} ms</div>
              <div className="text-[10.5px] text-[#A1A1B2]">
                Mín {latencyResult.minRtt}ms · Máx {latencyResult.maxRtt}ms
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-[#13141c] border border-[#1f212c]">
              <span className="text-[10px] font-bold uppercase text-[#696979]">Jitter RFC 3550</span>
              <div className="text-2xl font-black text-white font-mono my-1">{latencyResult.jitter} ms</div>
            </div>
            <div className="p-3.5 rounded-xl bg-[#13141c] border border-[#1f212c]">
              <span className="text-[10px] font-bold uppercase text-[#696979]">Perda de Pacotes</span>
              <div className="text-2xl font-black text-white font-mono my-1">{latencyResult.lossPercent}%</div>
            </div>
            <div className="p-3.5 rounded-xl bg-[#13141c] border border-[#1f212c]">
              <span className="text-[10px] font-bold uppercase text-[#696979]">Amostras</span>
              <div className="text-2xl font-black text-white font-mono my-1">
                {latencyResult.receivedPackets} / {latencyResult.sentPackets}
              </div>
            </div>
          </div>

          {latencyResult.limitations && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-[#13141c]/60 border border-[#1f212c] text-[11px] text-[#A1A1B2]">
              <Info size={14} className="text-[#8B7CFF] shrink-0 mt-0.5" />
              <span>{latencyResult.limitations}</span>
            </div>
          )}
        </div>
      )}

      {(isTracingRoute || tracerouteHops.length > 0) && (
        <div ref={tracerouteSectionRef} className="rounded-2xl bg-[#0e0f14] border border-[#1c1e26] p-5 shadow-xl space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h4 className="text-sm font-bold text-white flex items-center gap-2">
                <Route size={16} className="text-[#8B7CFF]" />
                <span>Mapeamento de Saltos (Traceroute Nativo)</span>
              </h4>
              <p className="text-xs text-[#A1A1B2] mt-0.5">
                {isTracingRoute
                  ? `Rastreando nós (${tracerouteHops.length} identificados)...`
                  : `Concluído com ${tracerouteHops.length} nós.`}
              </p>
            </div>

            {isTracingRoute ? (
              <button
                type="button"
                onClick={onCancelTraceroute}
                className="px-3 py-1.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-bold flex items-center gap-2 cursor-pointer"
              >
                <StopCircle size={13} />
                <span>Cancelar</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onStartTraceroute}
                className="px-3 py-1.5 rounded-xl bg-[#141520] border border-[#232533] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw size={13} className="text-[#8B7CFF]" />
                <span>Repetir</span>
              </button>
            )}
          </div>

          <div className="rounded-xl border border-[#1f212c] overflow-hidden bg-[#101117]">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#1f212c] bg-[#14151e] text-[10px] font-bold uppercase text-[#696979]">
                    <th className="py-2.5 px-3">Salto</th>
                    <th className="py-2.5 px-3">RTT</th>
                    <th className="py-2.5 px-3">Média</th>
                    <th className="py-2.5 px-3">IP</th>
                    <th className="py-2.5 px-3">PTR</th>
                    <th className="py-2.5 px-3">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#181922] font-mono text-[11px]">
                  {tracerouteHops.map((hop, idx) => (
                    <tr key={`hop-${hop.hop ?? idx + 1}`}>
                      <td className="py-2 px-3 font-bold text-white">{hop.hop ?? idx + 1}</td>
                      <td className="py-2 px-3 text-[#A1A1B2]">
                        {[hop.rtt1, hop.rtt2, hop.rtt3].map((v) => (v != null ? `${v}ms` : "*")).join(" / ")}
                      </td>
                      <td className="py-2 px-3 font-bold text-white">{hop.avgMs != null ? `${hop.avgMs}ms` : "—"}</td>
                      <td className="py-2 px-3 text-white">
                        <div className="flex items-center gap-1.5">
                          <BlurredIp ip={hop.ip || "---"} hideAll={hideIp} />
                          {hop.ip && !hop.isPrivate && (
                            <button
                              type="button"
                              onClick={() => onCopyIp(hop.ip)}
                              className="text-[#696979] hover:text-[#8B7CFF] p-1 cursor-pointer"
                            >
                              {copiedIp === hop.ip ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="py-2 px-3 text-[#A78BFA] truncate max-w-[180px]">{hop.hostname || "—"}</td>
                      <td className="py-2 px-3 text-xs text-[#A1A1B2]">{hop.state || "OK"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {tracerouteAnalysis?.assessment && (
            <div className="p-3.5 rounded-xl bg-[#13141c] border border-[#1f212c] text-xs text-emerald-400 font-semibold flex items-center gap-2">
              <ShieldCheck size={14} className="text-[#8B7CFF] shrink-0" />
              <span>{tracerouteAnalysis.assessment}</span>
            </div>
          )}
        </div>
      )}

      <GamePaths key={[effectiveTargetHost, useCustomHost, activeRegion?.port, activeMatch?.serverIp, activeMatch?.serverPort].join(":")}
        match={activeMatch}
        host={useCustomHost ? customHost.trim() : effectiveTargetHost} port={useCustomHost ? 443 : activeRegion?.port || 443} hideIp={hideIp} />
    </div>
  );
}
