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
