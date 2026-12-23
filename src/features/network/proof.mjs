// Compara duas medições de ping. Só acusa diferença maior que a variação normal da rede.
export function compareQuality(before, after) {
  if (!before || !after) return null;
  const delta = {
    avg: Math.round((after.avg - before.avg) * 10) / 10,
    jitter: Math.round((after.jitter - before.jitter) * 10) / 10,
    loss: Math.round((after.loss - before.loss) * 10) / 10,
  };
  const margin = { avg: Math.max(2, before.avg * 0.1), jitter: Math.max(2, before.jitter * 0.25), loss: 3 };
  const keys = Object.keys(delta);
  const verdict = keys.some(k => delta[k] >= margin[k]) ? "worse" : keys.some(k => delta[k] <= -margin[k]) ? "better" : "same";
  return { delta, verdict };
}
// Passos para o roteador, com o limite calculado pela velocidade medida. null quando o ping quase não sobe.
export function routerPlan({ worstDeltaMs, download, upload }) {
  if (!(worstDeltaMs > 15)) return null;
  const limit = mbps => Math.max(1, Math.floor(mbps * 0.85)).toLocaleString("pt-BR") + " Mb/s";
  const values = download.mbps > 1 && upload.mbps > 1
    ? "Coloque " + limit(download.mbps) + " de download e " + limit(upload.mbps) + " de envio. É 85% do que foi medido agora. Se um teste de velocidade mostrar mais, use 85% dele."
    : "Coloque 85% da sua velocidade real de download e de envio, vista em um teste de velocidade.";
  return [
    "Abra no navegador o endereço do roteador, que costuma ser 192.168.0.1 ou 192.168.1.1. A senha fica na etiqueta dele.",
    "Procure SQM, Smart Queue, QoS ou Controle de banda. Se puder escolher a fila, prefira CAKE ou fq_codel.",
    values,
    "Se só existir QoS por aparelho, dê prioridade alta a este PC.",
    "Salve, espere a internet voltar e meça de novo aqui.",
  ];
}
