import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { RefreshCw, Search } from "lucide-react";
import TabLoading from "../components/TabLoading.jsx";
import { groupServices, mayBeMissed, needsChange, summary } from "../features/services/services.mjs";
import { usePageActive } from "../lib/pageActive.js";
import { panelRead, dropRead, peekPanelRead } from "../lib/panelReads.mjs";
import { pushToast } from "../store/toastStore.js";
import "../features/services/services.css";

const STATES = [["automatic", "Automático"], ["manual", "Manual"], ["disabled", "Desativado"]];
const LABEL = Object.fromEntries(STATES);

const readQuery = search => new URLSearchParams(search).get("q");
const reason = result => (result?.code === 2
  ? "Abra o painel como administrador para mudar serviços."
  : result?.error || result?.message || "O Windows não confirmou a mudança.");

function ServiceRow({ service, busy, onChange }) {
  const pending = needsChange(service);
  const known = Boolean(LABEL[service.startupType]);
  return (
    <li className="svc-row" data-pending={pending || undefined}>
      <i aria-hidden="true" />
      <div>
        <h3>{service.name} <small>{service.id}</small></h3>
        <p>{service.description}</p>
        <p className="svc-now">
          {service.isRunning ? "Rodando agora." : "Parado agora."}
          {pending && ` Recomendado: ${LABEL[service.recommendation]}.`}
          {!known && " Não consegui ler o modo de início."}
          {mayBeMissed(service) && <b> Se você usa {service.neededFor}, volte para Manual.</b>}
        </p>
      </div>
      <div className="svc-modes" role="group" aria-label={`Início de ${service.name}`}>
        {STATES.map(([key, label]) => (
          <button key={key} type="button" aria-pressed={service.startupType === key} disabled={busy || !known}
            onClick={() => { if (service.startupType !== key) onChange(service, key); }}>{label}</button>
        ))}
      </div>
    </li>
  );
}

export default function ServicesPage() {
  const pageActive = usePageActive();
  const location = useLocation();
  const [services, setServices] = useState(() => peekPanelRead("services:list")?.services || []);
  const [loading, setLoading] = useState(services.length === 0);
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState(null); // null | "bulk" | id do serviço
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [isAdmin, setIsAdmin] = useState(null);
  const [query, setQuery] = useState(() => readQuery(location.search) || "");
  const [log, setLog] = useState([]);
  const scanning = useRef(false);

  useEffect(() => {
    const next = readQuery(location.search);
    if (next !== null) setQuery(next);
  }, [location.search]);

  const note = text => setLog(lines => [...lines.slice(-199), `${new Date().toLocaleTimeString("pt-BR")}  ${text}`]);

  const scan = useCallback(async (force = false) => {
    if (!window.api) { setLoading(false); setError("Leitura de serviços indisponível."); return; }
    if (scanning.current) return;
    scanning.current = true;
    setReading(true);
    panelRead("system:isAdmin").then(r => setIsAdmin(r?.isAdmin === true)).catch(() => {});
    try {
      const res = await panelRead("services:list", force ? { force: true } : undefined, force);
      if (!res?.ok) throw new Error(res?.error || "O Windows não respondeu.");
      setServices(res.services);
      setError("");
    } catch (err) {
      setError(`Não consegui ler os serviços. ${err?.message || err}`);
    } finally {
      scanning.current = false;
      setReading(false);
      setLoading(false);
    }
  }, []);

  // Lê ao abrir e ao voltar para a aba, sem interromper uma alteração em andamento.
  useEffect(() => {
    if (pageActive && !busy) void scan();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageActive, scan]);

  async function change(service, state) {
    let result;
    try {
      dropRead("services:list");
      result = await window.api.invoke("services:set", { id: service.id, state });
    } catch (err) {
      result = { ok: false, error: err?.message || String(err) };
    }
    note(`${service.name}: de ${LABEL[service.startupType]} para ${LABEL[state]}. ${result?.ok ? "Confirmado no Windows." : reason(result)}`);
    if (result?.ok) setServices(list => list.map(s => (s.id === service.id ? { ...s, startupType: state } : s)));
    return result;
  }

  async function changeOne(service, state) {
    if (busy) return;
    setBusy(service.id);
    setError("");
    const result = await change(service, state);
    if (!result?.ok) setError(`${service.name} não mudou. ${reason(result)}`);
    await scan(true);
    setBusy(null);
  }

  async function changeAll() {
    const targets = services.filter(needsChange);
    if (busy || !targets.length) return;
    setBusy("bulk");
    setError("");
    const failed = [];
    for (const [i, service] of targets.entries()) {
      setProgress(`${i + 1} de ${targets.length}`);
      const result = await change(service, service.recommendation);
      if (!result?.ok) failed.push(result);
    }
    if (failed.length) setError(`${failed.length} de ${targets.length} não mudaram. ${reason(failed[0])}`);
    else pushToast({ type: "success", title: "Serviços ajustados", message: `${targets.length} confirmados no Windows.` });
    await scan(true);
    setProgress("");
    setBusy(null);
  }

  const total = useMemo(() => services.filter(needsChange).length, [services]);
  const groups = useMemo(() => groupServices(services, query), [services, query]);
  const found = groups.pending.length + groups.done.length + groups.missing.length;

  if (loading) return <TabLoading heading="Serviços do Windows" title="Escaneando serviços do Windows" message="Consultando o estado e a inicialização de cada serviço…"/>;

  const rows = list => <ul>{list.map(s => <ServiceRow key={s.id} service={s} busy={Boolean(busy)} onChange={changeOne} />)}</ul>;

  return (
    <div className="svc">
      <header>
        <div>
          <h1>Serviços do Windows</h1>
          <p>{services.length ? summary(total) : "A lista ainda não foi lida."}</p>
        </div>
        {total > 0 && (
          <button type="button" className="svc-go" disabled={Boolean(busy)} onClick={changeAll}>
            {busy === "bulk" ? `Ajustando ${progress}…` : total === 1 ? "Ajustar 1 serviço" : `Ajustar os ${total}`}
          </button>
        )}
      </header>

      {isAdmin === false && <p className="svc-alert">Para mudar serviços, feche o painel e escolha “Executar como administrador” no atalho.</p>}
      {error && <p className="svc-alert is-error" role="alert">{error}</p>}

      <div className="svc-tools">
        <label>
          <Search size={16} aria-hidden="true" />
          <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar serviço" aria-label="Buscar serviço" />
        </label>
        <button type="button" disabled={Boolean(busy) || reading} onClick={() => scan(true)}>
          <RefreshCw size={15} aria-hidden="true" />{reading ? "Lendo…" : "Ler de novo"}
        </button>
      </div>

      {groups.pending.length > 0 && <section><h2>Para ajustar <span>{groups.pending.length}</span></h2>{rows(groups.pending)}</section>}
      {groups.done.length > 0 && <section><h2>Em ordem <span>{groups.done.length}</span></h2>{rows(groups.done)}</section>}
      {!found && services.length > 0 && <p className="svc-empty">Nenhum serviço com esse nome. <button type="button" onClick={() => setQuery("")}>Mostrar todos</button></p>}
      {groups.missing.length > 0 && (
        <p className="svc-empty">Não existem neste Windows: {groups.missing.map(s => s.name).join(", ")}.</p>
      )}
      {log.length > 0 && <details className="svc-log"><summary>O que foi feito agora</summary><pre>{log.join("\n")}</pre></details>}
      <p className="svc-empty">Antes de cada mudança o painel guarda uma cópia do modo anterior. Para desfazer, escolha de novo o modo que estava.</p>
    </div>
  );
}
