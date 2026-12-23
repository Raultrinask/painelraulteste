// Guias manuais: mexem na BIOS ou no programa da placa, então o painel só ensina. Nada aqui tem botão automático.
const guide=(id,title,gain,risk,steps)=>({id,title,gain,risk,steps});
function advancedGuides({cpu="",gpu="",brand=null,laptop=false}) {
  const list=[];
  const ryzen=Number(cpu.match(/Ryzen\s+(?:\w+\s+)?\d\s+(?:PRO\s+)?(\d)\d{3}/i)?.[1]||0);
  const x3d=/X3D/i.test(cpu), intel=/Intel/i.test(cpu);
  const hot=/i[579]-1[34]\d{3}K?/i.test(cpu);
  if (!laptop) list.push(guide("xmp","Memória na velocidade certa (XMP ou EXPO)",
    "Sem isso, a RAM costuma rodar abaixo do que você comprou. Ajuda mais quando o processador limita o FPS.",
    "Se o PC não ligar ou travar, desligue o perfil na BIOS.",
    ["Veja na aba BIOS do painel a velocidade atual da memória.","Reinicie e entre na BIOS (Del ou F2).",
      (/AMD/i.test(cpu)?"Ligue EXPO ou DOCP.":"Ligue XMP.")+" Escolha o perfil 1.","Salve, volte ao Windows e jogue por uma hora para confirmar que está estável."]));
  if (!laptop && intel && hot) list.push(guide("intel","Intel de 13ª e 14ª geração: proteção primeiro",
    "Evita a instabilidade conhecida desses processadores, que derruba jogos.","A atualização de BIOS não pode ser interrompida.",
    ["Atualize a BIOS no site da fabricante da placa-mãe.","Na BIOS, escolha Intel Default Settings.","Não aumente voltagem nem limite de energia."]));
  if (!laptop && ryzen>=5 && !(ryzen===5 && x3d)) list.push(guide("pbo","Curve Optimizer do Ryzen",
    "O processador esquenta menos e segura frequências maiores.","Valor agressivo demais causa reinícios, às vezes só com o PC parado.",
    ["Na BIOS, abra Precision Boost Overdrive e escolha Advanced.","Em Curve Optimizer, escolha All Cores e Negative.",
      "Comece com 10. Use o PC por alguns dias antes de tentar 15 ou 20.","Se reiniciar sozinho, volte 5 pontos."]));
  if (x3d) list.push(guide("x3d","Ryzen X3D","O cache grande já faz o trabalho. O segredo é não atrapalhar.","Não aumente a voltagem deste processador.",
    ["Mantenha a BIOS e o driver de chipset atualizados.","Use o plano de energia Equilibrado do Windows.","Mantenha o Modo de Jogo ligado."]));
  const card={nvidia:["Baixe e abra o MSI Afterburner pelo site da MSI.","Aperte Ctrl+F para abrir a curva.",
      "Escolha o ponto de 900 a 950 mV e suba até a frequência que a placa já alcança em jogo.","Achate a curva dali para a frente e aplique.","Jogue por uma hora. Se fechar sozinho, baixe 30 MHz."],
    amd:["Abra AMD Software > Desempenho > Ajuste.","Escolha Personalizado e ligue o ajuste de GPU.","Baixe a voltagem em passos de 25 mV.","Jogue por uma hora a cada passo. Se travar, volte um passo."],
    intel:/\barc\b/i.test(gpu)?["Abra o Intel Graphics Software > Desempenho.","Aumente o limite de energia primeiro.","Suba a frequência em passos pequenos e jogue por uma hora a cada passo."]:null}[brand];
  if (card) list.push(guide("gpu",brand==="intel"?"Ajuste da placa Intel Arc":"Menos voltagem na placa de vídeo",
    brand==="intel"?"Pode render um pouco mais de FPS.":"A placa esquenta menos, faz menos barulho e segura o FPS por mais tempo.",
    "Um valor instável fecha o jogo. Reiniciar a placa no padrão resolve.",card));
  return list;
}
module.exports={advancedGuides};
