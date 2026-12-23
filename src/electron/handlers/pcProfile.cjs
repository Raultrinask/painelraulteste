// Escolhe os ajustes do Modo Partida pelo hardware. Sem adivinhar: usa só RAM e núcleos lidos do Windows.
const {processorProfile}=require("./processorProfile.cjs");
const GB=1024**3;
function pcProfile({threads=0,total=0,cpu=""}={}) {
  const {isDualCCD}=processorProfile(cpu);
  // O Windows informa um pouco menos que a RAM instalada.
  const ram=Math.round(total/GB);
  const lowRam=ram>0 && ram<=8;
  const weakCpu=threads>0 && threads<=8;
  const notes=[];
  if (weakCpu) notes.push("Processador com "+threads+" threads: tirar carga dos apps de fundo é o que mais ajuda.");
  else if (threads) notes.push("Processador com "+threads+" threads: sobra espaço, então o ganho tende a ser menor.");
  if (lowRam) notes.push(ram+" GB de RAM: feche o que não usa antes de jogar.");
  else if (ram>=16) notes.push(ram+" GB de RAM: o cache da memória fica intacto e só é limpo se faltar espaço.");
  if (isDualCCD) notes.push("Ryzen X3D de dois blocos: deixe o plano de energia no Equilibrado para o jogo usar o bloco certo.");
  return {dualCcd:isDualCCD,ram,threads,lowRam,weakCpu,notes,
    recommended:{efficiency:true,pause:true,power:!isDualCCD,cores:threads>=12 && !isDualCCD,wifi:true,uploadLimit:weakCpu || lowRam ? 1 : 2}};
}
module.exports={pcProfile};
