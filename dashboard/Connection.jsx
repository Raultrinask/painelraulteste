import React, { useState } from "react";
import games from "../src/electron/handlers/gameTargets.json";
import NetworkMonitor from "../src/features/network/NetworkMonitor.jsx";

const api = {
  async invoke(channel, payload) {
    try {
      const { invoke } = window.__TAURI__.core;
      if (channel === "network:monitor-history") {
        return { ok: true, rows: await invoke("network_history", payload) };
      }
      if (channel === "network:monitor-sample") {
        const data = await invoke("network_sample", payload);
        return data ? { ok: true, ...data } : { retry: true };
      }
      throw Error("Consulta desconhecida.");
    } catch (err) {
      return { ok: false, error: typeof err === "string" ? err : "Monitor nativo indisponível." };
    }
  },
};

export default function Connection() {
  const [game, setGame] = useState(games[0]);
  const [region, setRegion] = useState(game.regions[0]);
  const select = "mt-1 block w-full rounded-xl border border-white/10 bg-[#10101c] p-2.5 text-sm text-white";
  return (
    <section className="space-y-3">
      <h2 className="text-[10px] font-bold uppercase tracking-wider text-[#696979]">Rede avançada</h2>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs text-slate-400">
        <label className="min-w-0">Jogo
          <select className={select} value={game.id} onChange={e => {
            const selected = games.find(g => g.id === e.target.value);
            setGame(selected);
            setRegion(selected.regions[0]);
          }}>
            {games.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        </label>
        <label className="min-w-0">Região de referência
          <select className={select} value={region.id}
            onChange={e => setRegion(game.regions.find(r => r.id === e.target.value))}>
            {game.regions.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </label>
      </div>
      <NetworkMonitor key={game.id + "/" + region.id} game={game} region={region}
        api={api} interfaceTraffic />
    </section>
  );
}
