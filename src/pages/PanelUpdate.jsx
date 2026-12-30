import React, { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  CloudDownload, RefreshCw, CheckCircle2, AlertTriangle, ExternalLink, ShieldCheck, Download, Rocket, X, Package,
} from "lucide-react";
import { BRANDING } from "../config/branding.js";
import { CONFIG } from "../config/links.js";
import { openExternalUrl } from "../lib/openExternal.js";
import { notesToItems } from "../lib/releaseNotes.js";

const card = "rounded-2xl bg-[var(--card-background)] border border-[var(--border-color)]";
const primaryBtn =
  "px-4 py-2 rounded-xl bg-[var(--solid)] text-[var(--on-solid)] text-xs font-bold flex items-center gap-2 cursor-pointer hover:opacity-90 transition-opacity disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap";
const ghostBtn =
  "px-3.5 py-2 rounded-xl bg-[var(--surface-secondary)] border border-[var(--border-color)] text-xs font-semibold text-[var(--text-primary)] flex items-center gap-2 cursor-pointer hover:bg-[var(--surface-hover)] transition-colors disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap";

function formatSize(bytes) {
  if (!bytes) return "";
  return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
}

function formatDate(iso) {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" });
  } catch (_) {
    return "";
  }
}

export default function PanelUpdate() {
  const navigate = useNavigate();
  const [info, setInfo] = useState(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState(null);
  const [progress, setProgress] = useState({ received: 0, total: 0, downloading: false });
  const [manualOnly, setManualOnly] = useState(true);
  const [downloaded, setDownloaded] = useState(false);
  const [installing, setInstalling] = useState(false);

  const hasApi = typeof window !== "undefined" && Boolean(window.api?.invoke);

  const check = useCallback(async () => {
    if (!window.api?.invoke) {
      setError("A verificação só funciona dentro do aplicativo.");
      return;
    }
    setChecking(true);
    setError(null);
    try {
      const res = await window.api.invoke("panel-update:check");
      if (res?.ok) {
        setInfo(res);
        setManualOnly(res.manualOnly !== false);
        setDownloaded(Boolean(res.downloaded));
        setProgress({ received: res.received || 0, total: res.total || 0, downloading: Boolean(res.downloading) });
      } else {
        setInfo((prev) => prev || { current: res?.current });
        setError(res?.error || "Não foi possível consultar a última versão.");
      }
    } catch (err) {
      setError(err?.message || "Não foi possível consultar a última versão.");
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    check();
    const off = window.api?.on?.("panel-update:progress", (p) => setProgress(p || {}));
    return () => {
      if (typeof off === "function") off();
    };
  }, [check]);

  const download = async () => {
    setError(null);
    setDownloaded(false);
    const res = await window.api.invoke("panel-update:download");
    if (res?.ok) setDownloaded(true);
    else if (!res?.cancelled) setError(res?.error || "Falha no download.");
  };

  const cancel = () => window.api.invoke("panel-update:cancel");

  const install = async () => {
    setInstalling(true);
    setError(null);
    const res = await window.api.invoke("panel-update:install");
    if (!res?.ok) {
      setInstalling(false);
      setDownloaded(false);
      setError(res?.error || "Não foi possível abrir o instalador.");
    }
  };

  const current = info?.current || BRANDING.version;
  const latest = info?.latest;
  const updateAvailable = Boolean(info?.updateAvailable);
  const updateBlocked = Boolean(info?.updateBlocked);
  const pct = progress.total ? Math.min(100, Math.round((progress.received / progress.total) * 100)) : 0;
  const notes = notesToItems(latest?.notes, 12);
  const history = (info?.history || []).slice(updateAvailable ? 1 : 0, 6);

  let statusTitle = "Procurando atualização...";
  let statusText = "Consultando a última versão publicada no GitHub.";
  let StatusIcon = RefreshCw;
  if (!checking && info?.ok) {
    if (updateAvailable) {
      statusTitle = `Versão ${latest.version} disponível`;
      statusText = `Você está na ${current}. A atualização mantém suas configurações e backups.`;
      StatusIcon = Rocket;
    } else if (updateBlocked) {
      statusTitle = "Atualização aguardando verificação";
      statusText = `A versão ${latest.version} ainda não possui um instalador com SHA-256 válido publicado.`;
      StatusIcon = AlertTriangle;
    } else {
      statusTitle = "Seu painel está atualizado";
      statusText = latest ? `A ${current} é a versão mais recente publicada.` : "Nenhuma versão publicada foi encontrada.";
      StatusIcon = CheckCircle2;
    }
  } else if (!checking && error) {
    statusTitle = "Não deu para verificar agora";
    statusText = "Confira a internet e tente de novo.";
    StatusIcon = AlertTriangle;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[var(--text-primary)] flex items-center gap-2">
            <CloudDownload size={20} />
            Atualização do painel
          </h1>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            Baixe e instale a versão mais nova do {BRANDING.name} sem sair do aplicativo.
          </p>
        </div>
        <button type="button" onClick={check} disabled={checking || progress.downloading || !hasApi} className={ghostBtn}>
          <RefreshCw size={13} className={checking ? "animate-spin" : ""} />
          Verificar de novo
        </button>
      </div>

      {/* Status principal */}
      <div className={`${card} p-6 space-y-5`}>
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-[var(--surface-secondary)] border border-[var(--border-color)] flex items-center justify-center text-[var(--text-primary)] shrink-0">
            <StatusIcon size={22} className={checking ? "animate-spin" : ""} />
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="text-base font-bold text-[var(--text-primary)]">{statusTitle}</h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">{statusText}</p>
          </div>
          <div className="flex items-center gap-2 text-[11px] font-mono">
            <span className="px-2.5 py-1 rounded-lg border border-[var(--border-color)] text-[var(--text-secondary)]">
              instalada v{current}
            </span>
            {latest && (
              <span className="px-2.5 py-1 rounded-lg bg-[var(--surface-secondary)] border border-[var(--border-color)] text-[var(--text-primary)] font-bold">
                última v{latest.version}
              </span>
            )}
          </div>
        </div>

        {updateAvailable && (
          <div className="space-y-3 pt-1">
            {(progress.downloading || downloaded) && (
              <div className="space-y-1.5">
                <div className="h-2 rounded-full bg-[var(--surface-secondary)] overflow-hidden border border-[var(--border-color)]">
                  <div
                    className="h-full bg-[var(--solid)] transition-[width] duration-200"
                    style={{ width: `${downloaded ? 100 : pct}%` }}
                  />
                </div>
                <div className="flex justify-between text-[10.5px] text-[var(--text-muted)] font-mono">
                  <span>{downloaded ? "Download concluído e verificado" : `Baixando... ${pct}%`}</span>
                  <span>
                    {formatSize(downloaded ? progress.total || latest?.installer?.size : progress.received)} de{" "}
                    {formatSize(progress.total || latest?.installer?.size)}
                  </span>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {manualOnly ? (
              <button type="button" onClick={() => openExternalUrl(CONFIG?.RELEASES_URL)} className={primaryBtn}>
                <ExternalLink size={14} /> Ver versão oficial
              </button>
            ) : downloaded ? (
                <button type="button" onClick={install} disabled={installing} className={primaryBtn}>
                  <Rocket size={14} />
                  {installing ? "Abrindo instalador..." : "Instalar e reiniciar"}
                </button>
              ) : progress.downloading ? (
                <button type="button" onClick={cancel} className={ghostBtn}>
                  <X size={13} />
                  Cancelar download
                </button>
              ) : (
                <button type="button" onClick={download} disabled={!latest?.installer} className={primaryBtn}>
                  <Download size={14} />
                  Baixar atualização {latest?.installer?.size ? `(${formatSize(latest.installer.size)})` : ""}
                </button>
              )}
              {latest?.installer?.verified && (
                <span className="text-[10.5px] text-[var(--text-muted)] flex items-center gap-1.5">
                  <ShieldCheck size={12} />
                  {downloaded ? "Integridade conferida por SHA-256" : "SHA-256 publicado"}
                </span>
              )}
            </div>
            {(manualOnly || downloaded) && (
              <p className="text-[10.5px] text-[var(--text-muted)] leading-relaxed">
                A instalação automática exige assinaturas válidas do mesmo editor e certificado. Se a assinatura não for confirmada, consulte a página oficial e respeite os avisos do Windows.
              </p>
            )}
          </div>
        )}

        {error && (
          <div className="p-3 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-300 text-xs flex items-center gap-2">
            <AlertTriangle size={14} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </div>

      {/* Notas da última versão */}
      {latest && notes.length > 0 && (
        <div className={`${card} p-5 space-y-3`}>
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              O que mudou na v{latest.version}
              {latest.publishedAt && (
                <span className="ml-2 text-[11px] font-normal text-[var(--text-muted)]">{formatDate(latest.publishedAt)}</span>
              )}
            </h3>
            {latest.url && (
              <button
                type="button"
                onClick={() => openExternalUrl(latest.url)}
                className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center gap-1 cursor-pointer"
              >
                Ver no GitHub <ExternalLink size={11} />
              </button>
            )}
          </div>
          <ul className="space-y-1.5">
            {notes.map((n, i) => (
              <li key={i} className="text-xs text-[var(--text-secondary)] leading-relaxed flex gap-2">
                <span className="mt-[7px] w-1 h-1 rounded-full bg-[var(--text-muted)] shrink-0" />
                <span>{n}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Versões anteriores */}
        <div className={`${card} p-5 space-y-3`}>
          <h3 className="text-sm font-bold text-[var(--text-primary)]">Versões anteriores</h3>
          {history.length === 0 ? (
            <p className="text-[11px] text-[var(--text-muted)]">Nada para mostrar ainda.</p>
          ) : (
            <div className="divide-y divide-[var(--border-color)]">
              {history.map((r) => (
                <button
                  key={r.version}
                  type="button"
                  onClick={() => r.url && openExternalUrl(r.url)}
                  className="w-full py-2 flex items-center justify-between gap-3 text-left cursor-pointer group"
                >
                  <span className="text-xs font-mono text-[var(--text-primary)]">
                    v{r.version}
                    {r.version === current && (
                      <span className="ml-2 text-[10px] font-sans text-[var(--text-muted)]">instalada</span>
                    )}
                  </span>
                  <span className="text-[10.5px] text-[var(--text-muted)] flex items-center gap-1.5 group-hover:text-[var(--text-primary)]">
                    {formatDate(r.publishedAt)}
                    <ExternalLink size={10} />
                  </span>
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={() => openExternalUrl(CONFIG?.RELEASES_URL)}
            className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center gap-1 cursor-pointer"
          >
            Todas as versões no GitHub <ExternalLink size={11} />
          </button>
        </div>

        {/* Atalho para o atualizador de programas (winget) */}
        <div className={`${card} p-5 space-y-3 flex flex-col`}>
          <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
            <Package size={15} />
            Atualizar outros programas
          </h3>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed flex-1">
            Para atualizar Discord, navegadores, drivers e outros apps instalados de uma vez, use o atualizador de programas.
          </p>
          <button type="button" onClick={() => navigate("/software-updater")} className={`${ghostBtn} self-start`}>
            Abrir atualizador de programas
          </button>
        </div>
      </div>
    </div>
  );
}
