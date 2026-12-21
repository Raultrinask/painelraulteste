// Transforma o texto em Markdown de uma release do GitHub em itens curtos.
export function notesToItems(markdown, limit = 8) {
  const lines = String(markdown || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const clean = (l) => l.replace(/^[-*•]\s+/, "").replace(/\*\*|__|`/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").trim();
  const bullets = lines.filter((l) => /^[-*•]\s+/.test(l));
  // Sem lista na nota: usa os parágrafos, sem títulos.
  const source = bullets.length ? bullets : lines.filter((l) => !/^#/.test(l));
  return source.map(clean).filter(Boolean).slice(0, limit);
}
