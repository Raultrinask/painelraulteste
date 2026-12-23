export function compare(before,after) {
  if (!before?.id || after?.baselineId!==before.id || before.exe!==after.exe || before.duration!==after.duration) return null;
  const change=key=>Number.isFinite(after[key]) && before[key]>0?100*(after[key]/before[key]-1):null;
  const delta={avgFps:change("avgFps"),p1Low:change("p1Low"),p01Low:change("p01Low"),
    frameMs:change("frameMs"),slowMs:change("slowMs"),ramAvg:change("ramAvg"),ramPeak:change("ramPeak")};
  const regression=delta.avgFps<=-5 || delta.p1Low<=-10;
  return {delta,regression};
}
// 3% no FPS médio e 5% no 1% Low ficam acima da variação comum entre duas capturas da mesma cena.
export function verdict(report) {
  if (!report) return null;
  const {avgFps,p1Low}=report.delta;
  if (avgFps<=-3 || p1Low<=-5) return "worse";
  return avgFps>=3 || p1Low>=5 ? "better" : "same";
}
const MiB=1048576;
export function bottleneckText(entry) {
  if (!entry) return null;
  if (entry.ramTotal>0 && entry.ramTotal-entry.ramPeak<Math.max(750*MiB,entry.ramTotal*0.06))
    return ["Memória RAM","A RAM ficou quase cheia durante o teste. Feche apps pesados antes de baixar gráficos."];
  if (entry.limit==="gpu") return ["Placa de vídeo","Ela trabalhou "+entry.gpuBusy+"% do tempo. Baixe resolução, sombras ou use DLSS, FSR ou XeSS."];
  if (entry.limit==="cpu") return ["Processador ou limite de FPS","A placa de vídeo ficou ocupada só "+entry.gpuBusy+"% do tempo. Se não há limite de FPS nem V-Sync, o processador segura o jogo: ligue o Modo Partida e reduza distância de visão e física."];
  if (entry.limit==="balanced") return ["Equilibrado","A placa de vídeo ficou ocupada "+entry.gpuBusy+"% do tempo. Processador e vídeo dividem a carga."];
  return null;
}
