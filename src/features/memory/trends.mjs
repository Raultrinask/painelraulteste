export const MiB = 1024 ** 2;

export function recordSample(previous, entry) {
  return [...previous.filter(x => x.at > entry.at - 300000), entry].slice(-100);
}

export function growingApps(history, threshold=100) {
  const samples = history.slice(-4);
  const growing = new Set();
  if (samples.length < 4 || samples[3].at - samples[0].at < 75000) return growing;
  for (const app of samples[3].apps) {
    const values = samples.map(point => point.apps.find(a => a.name === app.name)?.bytes);
    if (values.every((n,i) => Number.isFinite(n) && (!i || n > values[i-1])) &&
        values[3] - values[0] >= threshold * MiB) growing.add(app.name);
  }
  return growing;
}

export function gamingTips(apps) {
  const hints = [
    [/^(chrome|msedge|brave|firefox|opera)$/i, "Salve o trabalho e suspenda abas sem uso."],
    [/^(discord|teams|ms-teams|slack)$/i, "Revise a sobreposição e a inicialização automática."],
    [/^(steamwebhelper|epicgameslauncher|battle.net|eaapp)$/i, "Feche apenas launchers dispensáveis para a partida."],
    [/^(spotify|vlc|obs64)$/i, "Confira se há reprodução ou gravação que pode ser pausada."],
  ];
  const result = [];
  for (const app of apps) {
    const hint = hints.find(([pattern]) => pattern.test(app.name))?.[1];
    if (hint && !result.some(item => item.hint === hint)) result.push({ ...app, hint });
  }
  return result.slice(0, 3);
}

export function ramProfile(bytes) {
  const gb=Math.round(bytes/(1024*MiB));
  if (!(gb>0)) return {name:"Analisando memória",interval:30000,threshold:100,tip:""};
  if (gb<=4) return {name:"Essencial · até 4 GB",interval:60000,threshold:50,
    tip:"Antes de jogar, salve suas abas e feche os navegadores sem uso. Revise a inicialização e mantenha a compactação ativa."};
  if (gb<=8) return {name:"Econômico · até 8 GB",interval:60000,threshold:75,
    tip:"Revise os launchers e mensageiros com o jogo aberto. Mantenha a compactação ativa."};
  if (gb<=16) return {name:"Equilibrado · até 16 GB",interval:30000,threshold:100,
    tip:"Compare a memória disponível antes e durante a partida. Ajuste apenas apps que competem com o jogo."};
  return {name:"Multitarefa · acima de 16 GB",interval:30000,threshold:200,
    tip:"Priorize os apps com crescimento contínuo. Com RAM disponível, evite esvaziar caches durante o jogo."};
}
export function changeInMiB(history,app) {
  const last=history.at(-1);
  if (!last) return null;
  const series=[];
  for (const point of history.slice().reverse()) {
    const entry=point.apps.find(a=>a.name===app.name);
    if (!entry || point.at<last.at-300000) break;
    series.push(entry);
  }
  if (series.length<2) return null;
  return Math.round((app.bytes-series.at(-1).bytes)/MiB);
}
