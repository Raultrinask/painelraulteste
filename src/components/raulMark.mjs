// Letras da logo (caixa de 236 x 60). Fonte única: painel, tela de abertura e carregamento.
// O corte de velocidade fica entre y=19 e y=22,6, por isso cada letra tem duas metades.
export const LETTERS = [
  { x: 0, w: 59, d: "M0 0H44L56 12V27L47 35L59 60H40L30 39H17V60H0ZM17 14V26H37L40 23V17L37 14Z" },
  { x: 64, w: 61, d: "M64 60L85 0H104L125 60H107L94.5 21L82 60Z" },
  { x: 131, w: 53, d: "M131 0H148V44H167V0H184V50L174 60H141L131 50Z" },
  { x: 191, w: 45, d: "M191 0H208V44H236V60H191Z" },
];
const CUT = [19, 22.6];
const pct = (value, total) => `${+((value / total) * 100).toFixed(3)}%`;

function half({ x, w, d }, index, part) {
  const y = part === "t" ? 0 : CUT[1];
  const h = part === "t" ? CUT[0] : 60 - CUT[1];
  return `<i class="rl-half rl-${part}" style="--i:${index};left:${pct(x, 236)};width:${pct(w, 236)};top:${pct(y, 60)};height:${pct(h, 60)}">`
    + `<svg viewBox="${x} ${y} ${w} ${h}" preserveAspectRatio="none"><path class="rl-ink" fill-rule="evenodd" d="${d}"/></svg></i>`;
}

/** Conteúdo de `.rl-mark`. O estilo e o movimento ficam no index.html. */
export const MARK_HTML = LETTERS.map((letter, i) => half(letter, i, "t") + half(letter, i, "b")).join("")
  + `<i class="rl-tri" style="left:${pct(87, 236)};width:${pct(15, 236)};top:${pct(33, 60)};height:${pct(27, 60)}">`
  + `<svg viewBox="87 33 15 27" preserveAspectRatio="none"><path class="rl-red" d="M94.5 33L102 60H87Z"/></svg></i>`;

/** Linha vermelha que atravessa o corte e barra de 12 blocos. */
export const STREAK_HTML = `<i class="rl-streak"></i>`;
export const BAR_HTML = Array.from({ length: 12 }, (_, i) => `<i style="--i:${i}"></i>`).join("");
