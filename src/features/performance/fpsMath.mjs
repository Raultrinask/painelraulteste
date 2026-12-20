function median(text) {
  const v=text.trim().split(/[,\s]+/).map(Number).sort((a,b)=>a-b);
  return v.length===3 && v.every(x=>Number.isFinite(x)&&x>0&&x<10000) ? v[1] : null;
}
export function compareFps(a,b) {
  const before=median(a),after=median(b);
  if (!before || !after) return null;
  return {before,after,percent:Math.round(1000*(after-before)/before)/10};
}
