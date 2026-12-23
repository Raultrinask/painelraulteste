// Núcleos para onde os apps de fundo vão durante a partida. Lista vazia = não mexe em nada.
// Intel híbrido: núcleos E. Demais: o último quarto dos núcleos, só com 8 ou mais.
function backgroundSets(cpus) {
  if (!Array.isArray(cpus) || !cpus.length || cpus.some(c=>c.group!==0)) return [];
  const slow=Math.min(...cpus.map(c=>c.eff)), hybrid=cpus.some(c=>c.eff!==slow);
  const cores=[...new Set(cpus.filter(c=>c.eff===slow).map(c=>c.core))].sort((a,b)=>a-b);
  if (hybrid?cores.length<4:cores.length<8) return [];
  const chosen=new Set(hybrid?cores:cores.slice(-Math.floor(cores.length/4)));
  return cpus.filter(c=>chosen.has(c.core)).map(c=>c.id);
}
module.exports={backgroundSets};
