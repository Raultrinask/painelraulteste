import { panelRead, dropRead } from "../lib/panelReads.mjs";
import "./optimizationHub.css";
import batchTweaks from "../electron/handlers/batchTweaks.json";
import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { usePageActive } from "../lib/pageActive.js";
import { OPT_PROFILES, TWEAK_TECH_DETAILS } from "../config/tweakTechDetails.js";
import { pushToast } from "../store/toastStore.js";
import {
  Undo2,
  Activity,
  BatteryCharging,
  Bot,
  Check,
  Clock,
  Cpu,
  EyeOff,
  FileText,
  Flame,
  Gamepad2,
  Gauge,
  HardDrive,
  Keyboard,
  Layers,
  Layers3,
  Lock,
  Monitor,
  MousePointerClick,
  Radio,
  RefreshCw,
  Search,
  SearchX,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Target,
  Timer,
  Tv,
  VideoOff,
  Wifi,
  X,
  Zap,
} from "lucide-react";
import { useSystemStore } from "../store/systemStore";
import ProgressModal from "../components/ProgressModal.jsx";
import { TWEAKS_CATALOG as FALLBACK_TWEAKS } from "../config/tweaksCatalog.js";
import GpuPanel from "../features/optimization/GpuPanel.jsx";
import PowerPlans from "../features/optimization/PowerPlans.jsx";

// ========================================================
// CATEGORIAS ESTILO OCTANE OPTIMIZER
// ========================================================
const DEDICATED_TAB_TWEAKS = new Set(["disable_reserved_storage", "sata", "disable_sysmain", "disable_wsearch"]);

const CATEGORIES = [
  { id: "TODAS", label: "Todos os ajustes", icon: Layers3 },
  { id: "GAMES", label: "Jogos e FPS", icon: Gamepad2 },
  { id: "LATENCIA", label: "Latência", icon: Timer },
  { id: "SISTEMA", label: "Sistema", icon: ShieldAlert },
  { id: "GPU", label: "Placa de vídeo", icon: Cpu },
  { id: "ENERGIA", label: "Energia", icon: BatteryCharging },
  { id: "TROUBLESHOOTING", label: "Avançados", icon: ShieldAlert },
];

// Ícones por tweak
const TWEAK_ICONS = {
  disable_gamebar: Gamepad2,
  disable_gamebar_recording: VideoOff,
  disable_fse: Monitor,
  system_profile_games: Flame,
  disable_telemetry: ShieldAlert,
  disable_advertising_id: Target,
  disable_suggested_content: Sliders,
  disable_bing_websearch: SearchX,
  disable_lockscreen_ads: Lock,
  disable_transparency: Layers,
  disable_animations: Zap,
  visualfx_performance: Gauge,
  disable_office_telemetry: FileText,
  disable_sysmain: HardDrive,
  disable_wsearch: EyeOff,
  disable_hpet: Clock,
  system_profile_responsiveness: Activity,
  disable_mpo: Tv,
  sata: HardDrive,
  "raul-plan": BatteryCharging,
  disable_nagle: Wifi,
  optimize_keyboard_response: Keyboard,
  disable_sticky_keys: Keyboard,
  disable_usb_selective_suspend: BatteryCharging,
  disable_nic_interrupt_moderation: Activity,
  disable_nic_eee: Radio,
  disable_wu_p2p: RefreshCw,
  classic_context_menu: MousePointerClick,
  enable_taskbar_end_task: Zap,
  disable_windows_ai: Bot,
  disable_start_recommendations: Sliders,
  disable_wpbt: ShieldCheck,
  disable_reserved_storage: HardDrive,
  dxgi_flip_model: Layers,
  disable_telemetry_tasks: ShieldAlert,
  detailed_bsod: ShieldCheck,
  powershell_telemetry_optout: ShieldCheck,
  disable_cross_device_sync: Radio,
};

export default function OptimizationHub({ nativePreview = false, onServices, onDisks, canBatch = true } = {}) {
  const pageActive = usePageActive();
  const location = useLocation();
  const route = useNavigate();
  const navigate = path => {
    if (!nativePreview) return route(path);
    if (path === "/discos" && onDisks) return onDisks();
    if (path === "/servicos" && onServices) return onServices();
    pushToast({ type: "info", title: "Módulo disponível no Electron", message: "Abra o painel Electron para acessar esta seção durante a migração." });
  };
  const optimizations = useSystemStore((state) => state.optimizations);
  const loadOptimizations = useSystemStore((state) => state.loadOptimizations);
  const updateSingleTweakStatus = useSystemStore((state) => state.updateSingleTweakStatus);

  const [activeCategory, setActiveCategory] = useState("TODAS");
  const [activeProfile, setActiveProfile] = useState("all");
  const [searchQuery, setSearchQuery] = useState(() => {
    try { return new URLSearchParams(location.search).get("q") || ""; } catch { return ""; }
  });
  const [totalRamGB, setTotalRamGB] = useState(() => {
    const sys = useSystemStore.getState().systemInfo;
    if (sys?.totalMem) return Math.round(sys.totalMem / 1024 ** 3);
    return 0;
  });
  const [rebootPendingIds, setRebootPendingIds] = useState(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem("raul_reboot_pending") || "[]");
      return Array.isArray(saved) ? saved : [];
    } catch { return []; }
  });
  const markRebootIfNeeded = useCallback((ids) => {
    const list = (Array.isArray(ids) ? ids : [ids]).filter((id) => TWEAK_TECH_DETAILS[id]?.reboot);
    if (!list.length) return;
    setRebootPendingIds((prev) => {
      const next = [...new Set([...prev, ...list])];
      try { sessionStorage.setItem("raul_reboot_pending", JSON.stringify(next)); } catch (_) {}
      return next;
    });
  }, []);
  const [runningId, setRunningId] = useState(null); // id do tweak executando individualmente
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchItems, setBatchItems] = useState([]);
  const [batchLog, setBatchLog] = useState([]);
  const [feedbackMessage, setFeedbackMessage] = useState(null);
  const progressOffRef = useRef(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (typeof progressOffRef.current === "function") {
        progressOffRef.current();
        progressOffRef.current = null;
      }
    };
  }, []);

  // Reconfere ao voltar para a aba. A consulta recente é reaproveitada.
  useEffect(() => {
    if (pageActive && !batchRunning && !runningId) void loadOptimizations(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageActive, loadOptimizations]);

  useEffect(() => {
    try {
      const qParam = new URLSearchParams(location.search).get("q");
      if (qParam !== null) {
        setActiveCategory("TODAS");
        setActiveProfile("all");
        setSearchQuery(qParam);
      }
    } catch (_) {}
  }, [location.search]);

  useEffect(() => {
    if (totalRamGB > 0 || !window.api?.invoke) return;
    let live = true;
    panelRead("hardware:info")
      .then((hw) => {
        if (live && hw?.totalRamGB) setTotalRamGB(Number(hw.totalRamGB));
      })
      .catch(() => {});
    return () => { live = false; };
  }, [totalRamGB]);

  useEffect(() => {
    if (activeCategory !== "ENERGIA" || !pageActive) return;
    let live = true;
    const refresh = async () => {
      try {
        const res = await panelRead("power_manager:getPlans");
        if (live) useSystemStore.getState().setPowerPlans(res.plans || [], res.error);
      } catch (err) {
        if (live) useSystemStore.getState().setPowerPlans([], err.message);
      }
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => { live = false; window.removeEventListener("focus", refresh); };
  }, [activeCategory, pageActive]);

  // Lista consolidada de tweaks (com fallback seguro para renderizar imediatamente)
  const allTweaks = useMemo(() => {
    const list = (optimizations.tweaks.length > 0 ? optimizations.tweaks : FALLBACK_TWEAKS)
      .filter((t) => !DEDICATED_TAB_TWEAKS.has(t.id));

    const hardwareItems = [
      {
        id: "raul-plan",
        title: "Plano de Energia RAUL OTIMIZAÇÃO",
        category: "ENERGIA",
        risk: "baixo",
        description: "Reutiliza um plano RAUL existente ou cria uma cópia de Alto desempenho. Pode aumentar o consumo de energia.",
        isHardware: true,
      },
    ];

    const existsPlan = list.some((t) => t.id === "raul-plan");

    return [
      ...list,
      ...(existsPlan ? [] : [hardwareItems[0]]),
    ];
  }, [optimizations.tweaks]);

  // Mapeamento de status atual de cada item
  const statuses = optimizations.statuses || {};

  const [filter, setFilter] = useState("all");
  const [confirmShortcut,setConfirmShortcut] = useState(false);
  const [confirmResetId, setConfirmResetId] = useState(null);
  const [confirmRevertAll, setConfirmRevertAll] = useState(false);
  const acceptCheck = useSystemStore(state => state.acceptTweakCheck);
  const busy = Boolean(batchRunning || runningId || optimizations.isChecking || (!optimizations.lastChecked && !optimizations.error));
  const active = t => statuses[t.id]?.status === "applied";
  const ready = t => t.compatible !== false && statuses[t.id]?.status === "not-applied" && statuses[t.id]?.backup !== "invalid";
  const allEligiblePending = allTweaks.filter(t => !t.isHardware && !t.troubleshooting && ready(t) &&
    !statuses[t.id]?.canRestore && (!nativePreview || batchTweaks.includes(t.id)));
  const allRevertableActive = allTweaks.filter(t => !t.isHardware && t.id !== "disable_hpet" && active(t) && (!nativePreview || (batchTweaks.includes(t.id) && statuses[t.id]?.canRestore)));
  const balancedPlan = (optimizations.plans || []).find((p) => !p.raul && /equilibrado|balanced/i.test(p.name || "")) || (optimizations.plans || []).find((p) => !p.raul);
  const filters = [
    ["all","Todos",()=>true],
    ["active","Ativos",active],
    ["available","Disponíveis",t=>ready(t) && !statuses[t.id]?.canRestore],
    ["restore","Com backup",t=>statuses[t.id]?.backup==="valid"],
  ];
  const matches = filters.find(([key])=>key===filter)[2];
  const recommendedProfile = totalRamGB > 0 && totalRamGB <= 8 ? "low-ram" : "competitive";
  const inProfile = (t) => activeProfile === "all" || (TWEAK_TECH_DETAILS[t.id]?.profiles || []).includes(activeProfile);
  const q = searchQuery.trim().toLocaleLowerCase("pt-BR");
  const visibleTweaks = allTweaks.filter(t=>
    (activeCategory==="TODAS" || t.category===activeCategory) && inProfile(t) && matches(t) &&
    (!q || [t.title,t.description,t.id].join(" ").toLocaleLowerCase("pt-BR").includes(q))
  );
  const selectCategory = id => {
    setActiveCategory(id);
    setActiveProfile("all");
    setSearchQuery("");
    setFilter("all");
    setConfirmShortcut(false);
  };

  // Executa uma otimização individual (Aplicar ou Reverter)
  const handleToggleTweak = useCallback(
    async (tweak,action) => {
      if (runningId || batchRunning) return;
      const id = tweak.id;
      const isCurrentlyApplied = statuses[id]?.canRestore === true;
      const targetAction = isCurrentlyApplied ? "revert" : "apply";

      setRunningId(id);
      setFeedbackMessage(null);

      // Tratamento especial para Hardware (Plano de energia ou SATA)
      if (tweak.isHardware || id === "raul-plan" || id === "sata") {
        if (!window.api?.invoke) {
          setFeedbackMessage({ id, type: "error", text: "Canal de otimização indisponível." });
          setRunningId(null);
          return;
        }
        try {
          if (id === "raul-plan") {
            dropRead("power_manager:getPlans");
            const res = tweak.guid
              ? await window.api.invoke("power_manager:setPlan", { guid: tweak.guid })
              : await window.api.invoke("power_manager:createRaulPlan");
            if (res?.plans) useSystemStore.getState().setPowerPlans(res.plans);
            else await loadOptimizations(true);
            if (isMountedRef.current) setFeedbackMessage(res?.ok
              ? { id, type: "success", text: res.message || "Plano de energia ativado." }
              : { id, type: "error", text: res?.error || "O Windows não confirmou o plano de energia." });
          } else if (id === "sata") {
            dropRead("optimization:hardwareStatus");
            const res = await window.api.invoke("run-sata-optimization");
            if (!isMountedRef.current) return;
            if (res?.ok) {
              updateSingleTweakStatus(id, "applied", "Otimização NTFS e TRIM concluídos.");
              setFeedbackMessage({ id, type: "success", text: "Otimização NTFS e TRIM concluídos com sucesso!" });
            } else {
              setFeedbackMessage({ id, type: "error", text: res?.error || "Falha ao otimizar SATA/SSD." });
            }
          }
        } catch (err) {
          if (isMountedRef.current) setFeedbackMessage({ id, type: "error", text: err?.message || String(err) });
        } finally {
          if (isMountedRef.current) setRunningId(null);
        }
        return;
      }

      // Tweaks do registro/sistema via opt:apply / opt:revert
      if (!window.api?.invoke) {
        setFeedbackMessage({ id, type: "error", text: "Canal de otimização indisponível." });
        setRunningId(null);
        return;
      }
      try {
        const channel = action === "enableShortcut" ? "opt:enableShortcut"
          : action === "resetDefault" ? "opt:resetDefault"
          : targetAction === "revert" ? "opt:revert" : "opt:apply";
        const effectiveAction = action === "enableShortcut" || action === "resetDefault" ? action : targetAction;
        const res = await window.api.invoke(channel, { ids: [id], action: effectiveAction });
        const result = res?.results?.[0];
        if (result?.check) acceptCheck(result.check);
        else void loadOptimizations(true);
        if (res?.ok) {
          markRebootIfNeeded(id);
          pushToast({ type: "success", title: tweak.title, message: result?.message || "Alteração confirmada no Windows." });
        } else {
          pushToast({ type: "error", title: tweak.title, message: res?.error || result?.message || "Falha ao confirmar alteração." });
        }
        if (isMountedRef.current) setFeedbackMessage({
          id, type: res?.ok ? "success" : "error",
          text: res?.error || result?.message || "O painel não recebeu confirmação do Windows.",
        });
      } catch (err) {
        if (isMountedRef.current) setFeedbackMessage({id,type:"error",text:err?.message || String(err)});
        void loadOptimizations(true);
      } finally {
        if (isMountedRef.current) setRunningId(null);
      }
    },
    [runningId, batchRunning, statuses, updateSingleTweakStatus, loadOptimizations, acceptCheck]
  );

  async function runSequential(mode, items) {
    if (busy || !items.length || !window.api?.invoke) return;
    setConfirmRevertAll(false);
    setBatchRunning(true);
    setBatchItems(items.map(({ id, title }) => ({ id, label: title, status: "pending" })));
    setBatchLog([mode === "apply" ? `Otimizando ${items.length} ajuste(s) com backup individual…` : `Revertendo ${items.length} ajuste(s) para o padrão…`]);
    setBatchModalOpen(true);
    setFeedbackMessage(null);
    let okCount = 0;
    let failCount = 0;
    const succeededIds = [];
    try {
      for (const item of items) {
        if (!isMountedRef.current) break;
        setBatchItems((prev) => prev.map((it) => (it.id === item.id ? { ...it, status: "running" } : it)));
        const useRevert = mode === "revert" && statuses[item.id]?.canRestore === true;
        const channel = mode === "apply" ? "opt:apply" : useRevert ? "opt:revert" : "opt:resetDefault";
        const action = mode === "apply" ? "apply" : useRevert ? "revert" : "resetDefault";
        try {
          const res = await window.api.invoke(channel, { ids: [item.id], action, ...(nativePreview ? { batch: true } : {}) });
          const row = res?.results?.[0];
          if (row?.check) acceptCheck(row.check);
          const ok = Boolean(res?.ok);
          if (ok) { okCount++; succeededIds.push(item.id); } else { failCount++; }
          setBatchItems((prev) => prev.map((it) => (it.id === item.id ? { ...it, status: ok ? "ok" : "fail", code: row?.code } : it)));
          setBatchLog((prev) => [...prev, `${item.title} — ${row?.message || res?.error || (ok ? "Concluído" : "Falhou")}`]);
        } catch (err) {
          failCount++;
          setBatchItems((prev) => prev.map((it) => (it.id === item.id ? { ...it, status: "fail" } : it)));
          setBatchLog((prev) => [...prev, `${item.title} — ${err?.message || String(err)}`]);
        }
      }
      if (succeededIds.length) markRebootIfNeeded(succeededIds);
      const summary = `${okCount} concluído(s), ${failCount} com falha.`;
      setBatchLog((prev) => [...prev, summary]);
      setFeedbackMessage({ type: failCount === 0 ? "success" : "error", text: summary });
      pushToast({
        type: failCount === 0 ? "success" : "warning",
        title: mode === "apply" ? "Otimização concluída" : "Reversão concluída",
        message: summary,
      });
    } finally {
      if (isMountedRef.current) setBatchRunning(false);
      void loadOptimizations(true);
    }
  }

  return (
    <div className="opt-page">
      <section className="opt-head">
        <div className="opt-heading">
          <div>
            <div className="opt-kicker"><Sliders size={14}/> DESEMPENHO DO SISTEMA</div>
            <h1>Otimizações</h1>
          </div>
          <div className="opt-heading-actions">
            <button className="opt-button" onClick={()=>navigate("/benchmark")} title="Comparar FPS antes e depois com PresentMon">
              <Gauge size={14}/> Benchmark FPS
            </button>
            <button className="opt-button" onClick={()=>loadOptimizations(true)} disabled={Boolean(batchRunning || runningId || optimizations.isChecking)}>
              <RefreshCw size={14} className={optimizations.isChecking ? "animate-spin":""}/>
              {optimizations.isChecking ? "Verificando…" : "Atualizar"}
            </button>
          </div>
        </div>
        <div className="opt-summary">
          <div className="opt-metrics">
            <div><strong>{allTweaks.filter(active).length}<small> / {allTweaks.length}</small></strong>Ativos no Windows</div>
            <div><strong>{allTweaks.filter(t=>statuses[t.id]?.backup==="valid").length}</strong>Com backup válido</div>
          </div>
          <div className="opt-quick">
            <button className="opt-button opt-primary" disabled={!canBatch || busy || !allEligiblePending.length} onClick={()=>runSequential("apply",allEligiblePending)}>
              <Zap size={14}/> Otimizar tudo ({allEligiblePending.length})
            </button>
            <button className="opt-button" disabled={!canBatch || busy || !allRevertableActive.length} onClick={()=>setConfirmRevertAll(true)}>
              <Undo2 size={14}/> Reverter tudo ({allRevertableActive.length})
            </button>
          </div>
        </div>
        <div className="opt-note"><ShieldCheck size={15}/> {nativePreview ? (canBatch ? "O lote inclui apenas os seis ajustes básicos. A reversão em lote usa backups válidos. A correção de HPET é individual e não tem reversão automática." : "As operações em lote requerem VIP. Confira cada ajuste antes de ativá-lo. A correção de HPET não tem reversão automática.") : "Cada ajuste é salvo individualmente e pode ser revertido ao estado anterior ou ao padrão oficial do Windows."}</div>
        {confirmRevertAll && (
          <div className="opt-confirm" style={{ marginTop: 12 }}>
            <strong>Reverter todos os {allRevertableActive.length} ajustes ativos?</strong>
            <p>{nativePreview ? "Serão restaurados somente os ajustes básicos com backup válido." : "Ajustes com backup restauram o valor original. Os demais voltam ao padrão oficial do Windows. O HPET não é alterado."}</p>
            <div>
              <button className="opt-button" onClick={()=>setConfirmRevertAll(false)}>Cancelar</button>
              <button className="opt-button opt-primary" disabled={!canBatch || busy} onClick={()=>runSequential("revert",allRevertableActive)}>Confirmar reversão</button>
            </div>
          </div>
        )}
        <div className="opt-profiles" role="group" aria-label="Perfis por hardware">
          {OPT_PROFILES.map((profile) => {
            const count = profile.id === "all"
              ? allTweaks.length
              : allTweaks.filter((t) => (TWEAK_TECH_DETAILS[t.id]?.profiles || []).includes(profile.id)).length;
            const isRec = profile.id === recommendedProfile;
            return (
              <button
                key={profile.id}
                type="button"
                aria-pressed={activeProfile === profile.id}
                onClick={() => { setActiveProfile(profile.id); setActiveCategory("TODAS"); }}
                title={profile.desc}
                className="opt-profile-pill"
              >
                <span>{profile.label}</span>
                {isRec && <em className="sem-accent-pill">Recomendado</em>}
                <small>{count}</small>
              </button>
            );
          })}
        </div>
      </section>
      {rebootPendingIds.length > 0 && (
        <div className="opt-reboot-banner sem-warn-box" role="status">
          <Clock size={14} />
          <span>{rebootPendingIds.length} ajuste(s) alterado(s) nesta sessão requerem reinício do Windows para efeito completo.</span>
        </div>
      )}
      {optimizations.error && <div className="opt-alert" role="alert">{optimizations.error}</div>}
      {feedbackMessage && (!feedbackMessage.id || !visibleTweaks.some(t=>t.id===feedbackMessage.id)) &&
        <div role="status" className={"opt-alert "+feedbackMessage.type}>{feedbackMessage.text}
          <button aria-label="Fechar aviso" onClick={()=>setFeedbackMessage(null)}><X size={15}/></button>
        </div>}
      <div className="opt-grid">
        <aside className="opt-side">
          <h2>Categorias</h2>
          {CATEGORIES.map(({id,label,icon:Icon})=>
            <button key={id} aria-pressed={activeCategory===id} onClick={()=>selectCategory(id)}>
              <Icon size={16}/><span>{label}</span><small>{id==="TODAS" ? allTweaks.length : allTweaks.filter(t=>t.category===id).length}</small>
            </button>)}
        </aside>
        <div className="opt-content">
          <div className="opt-tools">
            <label><Search size={15}/><input placeholder="Buscar ajuste" type="search" value={searchQuery} onChange={e=>setSearchQuery(e.target.value)} aria-label="Buscar ajuste"/></label>
            <div className="opt-filters">{filters.map(([id,label])=>
              <button key={id} aria-pressed={filter===id} onClick={()=>setFilter(id)}>{label}</button>)}</div>
          </div>
          {activeCategory==="GPU" && <GpuPanel/>}
          {activeCategory==="ENERGIA" && <PowerPlans plans={optimizations.plans} busy={busy}
            onChange={guid=>handleToggleTweak({id:"raul-plan",isHardware:true,guid})}/>}
          {!visibleTweaks.length && <div className="opt-empty"><SearchX size={22}/>Nenhum ajuste neste filtro.
            {/(sysmain|wsearch|servi|search)/i.test(q) && (
              <button onClick={()=>navigate("/servicos")}>Abrir aba Serviços do Windows →</button>
            )}
            {/(disco|trim|sata|reserv|ssd)/i.test(q) && (
              <button onClick={()=>navigate("/discos")}>Abrir aba Discos e SSD →</button>
            )}
            <button onClick={()=>selectCategory("TODAS")}>Limpar filtros</button></div>}
          {visibleTweaks.map(t=>{
            const Icon=TWEAK_ICONS[t.id] || Zap;
            const check=statuses[t.id] || {};
            const on=active(t);
            const invalid=check.backup==="invalid";
            const unsupported=check.status==="unsupported" || t.compatible===false;
            const unknown=!["applied","not-applied","unsupported"].includes(check.status);
            const shortcut=on && t.id==="disable_gamebar" && check.backup==="missing";
            const overlap=on && t.overlapsWith && active({id:t.overlapsWith}) ? allTweaks.find(o=>o.id===t.overlapsWith) : null;
            const saving=runningId===t.id;
            const message=feedbackMessage?.id===t.id ? feedbackMessage : null;
            const noCopy=on && check.backup==="missing" && !t.isHardware;
            const label=check.manualGameBar ? "Desfazer atalho" : check.canRestore ? (t.id==="disable_reserved_storage" ? "Restaurar reserva" : "Reverter") :
              t.id==="disable_reserved_storage" ? "Desativar reserva" : on && t.id==="sata" ? "Reaplicar" : "Ativar";
            const canResetDefault = on && !t.isHardware && t.id !== "disable_hpet" && !check.canRestore;
            const disabledReason=nativePreview && invalid ? "Backup incompatível. O ajuste foi preservado."
              : !check.canRestore && unsupported ? (t.compatibilityReason && t.compatible===false ? t.compatibilityReason : "O hardware não oferece este ajuste.")
              : on && t.id==="disable_hpet" ? "O Windows já usa o temporizador padrão. Não há reversão automática."
              : "";
            return <article key={t.id} className="opt-row" data-id={t.id}>
              <div className="opt-icon"><Icon size={18}/></div>
              <div className="opt-copy">
                <h2>{t.title}</h2>
                <p>{t.description}</p>
                <div className="opt-tags">
                  <span className={on?"opt-on":""}>{on?"Ativo":unsupported?"Indisponível":unknown?optimizations.isChecking?"Verificando…":"Não verificado":"Inativo"}</span>
                  {check.backup==="valid" && <span><ShieldCheck size={12}/>Backup válido</span>}
                  {noCopy && <span>Sem backup</span>}
                  {invalid && <span className="opt-warn">Backup incompleto</span>}
                  {batchTweaks.includes(t.id) && <span>Básico</span>}
                  {t.risk!=="baixo" && <span className="opt-warn">{t.risk==="alto"?"Risco alto":"Risco médio"}</span>}
                </div>
                {t.warning && <p className="opt-warn">{t.warning}</p>}
                {overlap && <p className="opt-warn">“{overlap.title}” também está ativo. Para jogos atuais, deixe só ele ligado e desfaça este ajuste no botão ao lado.</p>}
                {disabledReason && <p>{disabledReason}</p>}
                {canResetDefault && !shortcut && <p>Você pode restaurar o padrão oficial do Windows a qualquer momento.</p>}
                {shortcut && <p>É possível reativar o botão Xbox ou restaurar o padrão do Windows.</p>}
                {!message && check.message && <p>{check.message}</p>}
                {message && <div role="status" className={"opt-alert "+message.type}>{message.text}</div>}
                {TWEAK_TECH_DETAILS[t.id] && (
                  <details className="opt-tech">
                    <summary>Detalhes técnicos</summary>
                    <dl>
                      <div><dt>Alvo</dt><dd><code>{TWEAK_TECH_DETAILS[t.id].target}</code></dd></div>
                      <div><dt>Alteração</dt><dd>{TWEAK_TECH_DETAILS[t.id].change}</dd></div>
                      <div><dt>Efeito</dt><dd className={TWEAK_TECH_DETAILS[t.id].reboot ? "sem-warn-text" : "sem-ok-text"}>{TWEAK_TECH_DETAILS[t.id].reboot ? "Requer reinício do Windows" : "Imediato (sem reiniciar)"}</dd></div>
                      <div><dt>Reversibilidade</dt><dd>{t.id === "disable_hpet" ? "Unidirecional (remove força manual)" : check.backup === "valid" ? "Backup individual validado" : t.isHardware ? "Reversão direta pelo Windows" : "Backup salvo automaticamente ao aplicar"}</dd></div>
                    </dl>
                  </details>
                )}
              </div>
              <div className="opt-action">
                {saving ? <span role="status"><RefreshCw size={14} className="animate-spin"/> Verificando…</span>
                  : disabledReason ? null
                  : on && t.id==="raul-plan" ? (balancedPlan ? <button className="opt-button" disabled={busy} onClick={()=>handleToggleTweak({id:"raul-plan",isHardware:true,guid:balancedPlan.guid})}><Undo2 size={14}/>Voltar ao {balancedPlan.name}</button> : null)
                  : shortcut ? <button className="opt-button" disabled={busy} onClick={()=>setConfirmShortcut(true)}>Ativar atalho</button>
                  : canResetDefault ? <button className="opt-button" disabled={busy} onClick={()=>setConfirmResetId(t.id)}><Undo2 size={14}/>Restaurar padrão</button>
                  : unknown && !t.isHardware && !check.canRestore ? <button className="opt-button" disabled={busy} onClick={()=>loadOptimizations(true)}>Consultar</button>
                  : <button className={"opt-button "+(check.canRestore ? "":"opt-primary")} disabled={busy} onClick={()=>handleToggleTweak(t)}>
                    {check.canRestore ? <Undo2 size={14}/> : <Zap size={14}/>}{label}
                  </button>}
              </div>
              {canResetDefault && confirmResetId === t.id && <div className="opt-confirm">
                <strong>Restaurar padrão oficial do Windows?</strong>
                <p>O ajuste “{t.title}” será revertido para a configuração padrão recomendada pelo Windows.</p>
                <div><button className="opt-button" onClick={()=>setConfirmResetId(null)}>Cancelar</button>
                  <button className="opt-button opt-primary" disabled={busy} onClick={()=>{setConfirmResetId(null);handleToggleTweak(t,"resetDefault")}}>Confirmar restauração</button></div>
              </div>}
              {shortcut && confirmShortcut && <div className="opt-confirm">
                <strong>Ativar o atalho da Game Bar?</strong>
                <p>O botão Xbox passará a abrir a Game Bar. O painel vai salvar o valor atual para você poder desfazer essa mudança.</p>
                <div><button className="opt-button" onClick={()=>setConfirmShortcut(false)}>Cancelar</button>
                  <button className="opt-button opt-primary" disabled={busy} onClick={()=>{setConfirmShortcut(false);handleToggleTweak(t,"enableShortcut")}}>Confirmar ativação</button></div>
              </div>}
            </article>
          })}
        </div>
      </div>
      {/* Modal de Progresso em Lote (Ao clicar em "Aplicar básicos" ou "Reverter") */}
      <ProgressModal
        open={batchModalOpen}
        title="Executando Otimizações em Lote"
        items={batchItems}
        log={batchLog.join("\n")}
        running={batchRunning}
        onClose={() => setBatchModalOpen(false)}
      />
    </div>
  );
}
