// Faixas únicas para as barras de disco e RAM do painel.
export function usageLevel(percent) {
  const used = Number(percent);
  if (used >= 85) return "full";
  if (used >= 70) return "warn";
  return "ok";
}
export const DISK_LABEL = { ok: "", warn: "Enchendo · ", full: "Quase cheio · " };
