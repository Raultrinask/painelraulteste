import React, { useCallback, useEffect, useState } from "react";
import ConfirmDialog from "../components/ConfirmDialog.jsx";
import TabLoading from "../components/TabLoading.jsx";
import { openExternalUrl } from "../lib/openExternal.js";
import { usePageActive } from "../lib/pageActive.js";
import { useEntitlementsStore } from "../store/entitlementsStore.js";
import { pushToast } from "../store/toastStore.js";
import ObsUsage from "../features/obs/ObsUsage.jsx";
import "../features/obs/obs.css";

const USES = [["live", "Fazer live", "A gravação aproveita o mesmo vídeo da live."], ["gravar", "Só gravar", "Qualidade maior no arquivo salvo."]];
const LEVELS = [["minimo", "Mínimo"], ["leve", "Leve"], ["equilibrado", "Equilibrado"], ["qualidade", "Qualidade"]];
const STEPS = { extract: "Abrindo o pacote do OBS…", configure: "Configurando para o seu PC…" };
const mb = bytes => Math.round(bytes / 1024 / 1024);

const TIPS = [
  ["Limite os quadros do jogo", "Jogo sem limite leva a placa de vídeo a 100% e o OBS trava junto. No jogo, escolha um limite igual ao do seu monitor ou menor. Se o jogo não tiver essa opção, use o programa da sua placa (NVIDIA ou AMD) ou o RivaTuner."],
  ["Veja se está perdendo quadros", "No OBS, abra o menu Painéis e ligue Estatísticas. Se os quadros perdidos subirem, baixe o limite do jogo ou escolha uma opção mais leve aqui."],
];

function why(info) {
  if (!info.old) return "É a versão atual, e o seu PC pode usar.";
  const driver = info.driver.toFixed(2);
  return `O seu driver da NVIDIA é o ${driver}. O OBS mais novo só usa a placa a partir do 551.76. Placas das linhas 600 e 700 não recebem esse driver, então a 30 é a certa para elas. Se a sua for mais nova, atualize o driver antes.`;
}

function ready(info, level) {
  const out = info.levels[level];
  const chip = info.encoder !== "x264";
  return [
    [`OBS ${info.installed?.version || info.version}, ${info.wrongVersion ? "mas não é o ideal para este PC" : "escolhido para este PC"}`, info.wrongVersion ? "Foi instalado antes de o painel escolher a versão. Veja o aviso no alto." : why(info)],
    [chip ? `Vídeo feito pela placa ${info.encoderName}` : "Vídeo feito pelo processador, no modo mais leve",
      chip ? "O processador fica livre para o jogo. É o que mais faz diferença."
        : "Não encontrei uma placa que grave vídeo sozinha. Neste PC, fique no Leve para o jogo não perder quadros."],
    [`Imagem em ${out.width}×${out.height} a ${out.fps} quadros`, `Para live, use uma internet com pelo menos ${Math.ceil(out.bitrate * 1.5 / 1000)} Mbps de envio.`],
    ["Cenas Jogo e Tela prontas", "Só a cena que está no ar usa a placa de vídeo. O som do PC e o microfone já entram."],
    ["Captura do jogo no ritmo do vídeo", "O OBS não copia os quadros que não vão aparecer na gravação."],
    ["Aberto como administrador", "O Windows pede a sua permissão ao abrir. Assim o OBS consegue reservar parte da placa quando o jogo pesa. A prioridade no processador fica acima do normal."],
    ["Separado do seu OBS", "Se você já usa o OBS, as suas cenas e contas continuam como estão."],
  ];
}

export default function ObsLight() {
  const active = usePageActive();
  const isVip = useEntitlementsStore(s => s.isVip);
  const [info, setInfo] = useState(null);
  const [error, setError] = useState("");
  const [progress, setProgress] = useState({ step: null });
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [use, setUse] = useState(null);
  const [level, setLevel] = useState(null);

  const load = useCallback(async () => {
    try {
      const res = await window.api.invoke("obs:status");
      if (!res?.ok) throw new Error(res?.error || "O Windows não respondeu.");
      setInfo(res);
      setProgress(res.progress);
      setError("");
    } catch (err) {
      setError(`Não consegui ler o seu PC. ${err?.message || err}`);
    }
  }, []);

  useEffect(() => window.api?.on?.("obs:progress", setProgress), []);
  // Relê ao voltar para a aba e quando a conta vira VIP.
  useEffect(() => { if (active && !busy) void load(); }, [active, isVip, busy, load]);

  async function run(channel, payload, done) {
    setBusy(true);
    setError("");
    try {
      const res = await window.api.invoke(channel, payload);
      if (res?.ok) { if (done) pushToast({ type: "success", ...done(res) }); }
      else if (!res?.cancelled) { setError(res?.error || "Não deu certo. Tente de novo."); return; }
      await load();
    } catch (err) {
      setError(err?.message || String(err));
    } finally {
      setBusy(false);
    }
  }

  if (!info && !error) return <TabLoading heading="OBS leve" title="Preparando o OBS leve" message="Lendo a placa de vídeo e o monitor…" />;
  if (!info) {
    return (
      <div className="obs">
        <header><div><h1>OBS leve</h1></div><button type="button" className="obs-go" onClick={load}>Tentar de novo</button></header>
        <p className="obs-alert is-error" role="alert">{error}</p>
      </div>
    );
  }

  const installed = info.installed;
  const chosenUse = use || installed?.use || "live";
  const chosenLevel = level || installed?.level || info.recommended;
  const working = busy || Boolean(progress.step);
  const changed = installed && (chosenUse !== installed.use || chosenLevel !== installed.level);
  const choice = { use: chosenUse, level: chosenLevel };
  const percent = progress.total ? Math.min(1, progress.received / progress.total) : 0;

  const install = () => run("obs:install", choice, res => ({
    title: "OBS leve instalado",
    message: res.shortcut ? "Deixei um atalho na área de trabalho." : "Abra por esta aba quando quiser.",
  }));
  const configure = () => run("obs:configure", choice, () => ({ title: "Configuração trocada", message: "Vale na próxima vez que abrir o OBS." }));

  let title = "Um OBS que deixa o PC para o jogo.";
  let text = `É o OBS ${info.version} oficial, já configurado para ${info.gpu || "o seu PC"}. São ${mb(info.size)} MB para baixar.`;
  let action = <button type="button" className="obs-go" disabled={working} onClick={install}>Baixar e configurar</button>;
  if (!info.allowed) {
    text = `É o OBS ${info.version} oficial, já configurado para o seu PC. Fica liberado para quem apoia o painel com o VIP.`;
    action = <button type="button" className="obs-go" onClick={() => openExternalUrl(info.siteUrl)}>Quero apoiar</button>;
  } else if (progress.step) {
    title = "Preparando o seu OBS.";
    text = "Pode usar as outras abas enquanto isso.";
    action = null;
  } else if (installed) {
    title = "Seu OBS leve está pronto.";
    text = chosenUse === "live"
      ? "Para fazer live, abra o OBS e entre com a sua conta em Configurações, Transmissão."
      : "Abra o OBS, escolha a cena Jogo ou Tela e clique em Iniciar gravação.";
    action = <button type="button" className="obs-go" disabled={working || info.running} onClick={() => run("obs:launch")}>{info.running ? "OBS aberto" : "Abrir OBS"}</button>;
  }

  return (
    <div className="obs">
      <header>
        <div>
          <h1>{title}</h1>
          <p>{text}</p>
        </div>
        {action}
      </header>

      {error && <p className="obs-alert is-error" role="alert">{error}</p>}
      {progress.step && (
        <div className="obs-progress">
          <div role="progressbar" aria-label="Instalação do OBS" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent * 100)}>
            <i style={{ transform: `scaleX(${percent})` }} />
          </div>
          <div>
            <span>{STEPS[progress.step] || `Baixando do GitHub do OBS: ${mb(progress.received)} de ${mb(progress.total)} MB`}</span>
            {progress.step !== "configure" && <button type="button" className="obs-link" onClick={() => window.api.invoke("obs:cancel")}>Cancelar</button>}
          </div>
        </div>
      )}

      {info.allowed && (
        <div className="obs-choices">
          <fieldset disabled={working}>
            <legend>Para que você vai usar?</legend>
            <div className="obs-options">
              {USES.map(([id, label, help]) => (
                <button key={id} type="button" aria-pressed={chosenUse === id} onClick={() => setUse(id)}><b>{label}</b><span>{help}</span></button>
              ))}
            </div>
          </fieldset>
          <fieldset disabled={working}>
            <legend>Quanto o OBS pode pesar?</legend>
            <div className="obs-options">
              {LEVELS.map(([id, label]) => (
                <button key={id} type="button" aria-pressed={chosenLevel === id} onClick={() => setLevel(id)}>
                  <b>{label}</b>
                  <span>{info.levels[id].height}p a {info.levels[id].fps} quadros{info.recommended === id && <><br />Indicado para este PC</>}</span>
                </button>
              ))}
            </div>
          </fieldset>
        </div>
      )}
      {info.wrongVersion && !working && (
        <p className="obs-alert">Para este PC, o certo é o OBS {info.version}, e você tem o {installed.version}. {why(info)} Para trocar, remova o OBS leve no fim desta página e instale de novo. As cenas e a conta configuradas nele vão junto para a Lixeira.</p>
      )}
      {changed && !working && (
        <p className="obs-alert">
          {info.running ? "Feche o OBS para trocar a configuração." : <>Você mudou a escolha. <button type="button" className="obs-link" onClick={configure}>Aplicar no OBS</button></>}
        </p>
      )}

      <ObsUsage installed={Boolean(installed) && !working} totalRamMb={info.ramMb} chosen={chosenLevel} names={Object.fromEntries(LEVELS)} />

      <section>
        <h2>O que já vem pronto</h2>
        <ul>
          {ready(info, chosenLevel).map(([name, detail]) => <li key={name}><i aria-hidden="true" /><div><h3>{name}</h3><p>{detail}</p></div></li>)}
        </ul>
      </section>

      <section>
        <h2>Para não travar no jogo</h2>
        <ul>
          {TIPS.map(([name, detail]) => <li key={name}><i aria-hidden="true" /><div><h3>{name}</h3><p>{detail}</p></div></li>)}
        </ul>
      </section>

      <p className="obs-note">
        Para continuar leve, evite fontes de navegador (alertas e chat na tela): cada uma abre um navegador inteiro dentro do OBS.
        O OBS Studio é um programa livre do OBS Project, sem ligação com este painel. O arquivo vem do GitHub oficial e é conferido antes de instalar.
      </p>
      {installed && !working && (
        <p className="obs-note">
          Fica em {info.folder}. <button type="button" className="obs-link" onClick={() => setConfirming(true)}>Remover o OBS leve</button>
        </p>
      )}
      <ConfirmDialog open={confirming} variant="danger" title="Remover o OBS leve?" confirmLabel="Mandar para a Lixeira"
        message={"O programa, as cenas e a conta configurada nele vão para a Lixeira.\nSuas gravações e o outro OBS, se você tiver, não mudam."}
        onCancel={() => setConfirming(false)}
        onConfirm={() => { setConfirming(false); void run("obs:remove", { confirmed: true }, () => ({ title: "OBS leve removido", message: "Está na Lixeira, caso mude de ideia." })); }} />
    </div>
  );
}
