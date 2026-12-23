import { usageLevel } from "../../lib/usageLevel.mjs";

const pick = (count, total) => {
  const chosen = new Set();
  for (let i = 0; i < count; i++) chosen.add(Math.floor(((i + 0.5) * total) / count));
  return chosen;
};

/**
 * Divide um triângulo em exatamente `count` triângulos, para qualquer quantidade de ajustes.
 * Um triângulo de k linhas tem k² partes; as que faltam vêm de partir ao meio peças das
 * últimas linhas. Cada peça é uma lista de três pontos [x, y] entre 0 e 1.
 */
export function triangleCells(count) {
  if (!Number.isInteger(count) || count < 1) return [];
  const rows = Math.floor(Math.sqrt(count));
  let extra = count - rows * rows;
  const splits = new Map();
  for (let row = rows - 1; row >= 0 && extra > 0; row--) {
    const size = 2 * row + 1;
    const here = Math.min(extra, size);
    splits.set(row, pick(here, size));
    extra -= here;
  }
  // Só acontece com 2 ou 3 ajustes: um triângulo sozinho não rende tantas metades.
  if (extra > 0) return Array.from({ length: count }, (_, i) => [[0.5, 0], [(i + 1) / count, 1], [i / count, 1]]);

  const point = (x, y) => [(x + (rows - y) / 2) / rows, y / rows];
  const cells = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < 2 * row + 1; col++) {
      const i = col >> 1;
      const up = col % 2 === 0;
      const [tip, left, right] = up
        ? [point(i, row), point(i, row + 1), point(i + 1, row + 1)]
        : [point(i + 1, row + 1), point(i, row), point(i + 1, row)];
      if (splits.get(row)?.has(col)) {
        const middle = [(left[0] + right[0]) / 2, left[1]];
        cells.push([tip, middle, left], [tip, right, middle]);
      } else cells.push([tip, right, left]);
    }
  }
  return cells;
}

/** Ajustes que contam na tela: os de diagnóstico e os que o PC não oferece ficam de fora. */
export function countableTweaks(tweaks, statuses = {}) {
  return tweaks
    .filter(t => !t.troubleshooting && t.compatible !== false && statuses[t.id]?.status !== "unsupported")
    .map(t => ({ ...t, applied: statuses[t.id]?.status === "applied" }));
}

/** Ajustes que o botão "Ligar" pode aplicar em lote com segurança. */
export function pendingBasics(tweaks, statuses, batch) {
  return tweaks.filter(t => {
    const check = statuses[t.id];
    return batch.includes(t.id) && check?.status === "not-applied" && !check.canRestore && check.backup !== "invalid";
  }).map(t => t.id);
}

/** Ajustes que o painel ligou e que aparecem desligados agora: atualização, driver ou outro programa voltou atrás. */
export function undoneTweaks(tweaks, statuses, ignored = []) {
  return tweaks.filter(t => {
    const check = statuses[t.id];
    return check?.status === "not-applied" && check.backup === "valid" && !check.manualGameBar && !ignored.includes(t.id);
  });
}

export function firstName(user) {
  if (!user || user.provider === "guest" || !user.name || user.name === "Usuário Raul") return "";
  return String(user.name).trim().split(/\s+/)[0].slice(0, 20);
}

const capital = text => text[0].toUpperCase() + text.slice(1);

/** Frase principal: diz como o PC está usando só o que foi lido. */
export function headline({ name = "", ready, disk, memory, offline }) {
  const say = text => (name ? `${name}, ${text}` : capital(text));
  if (!ready) return say("estou lendo o seu PC.");
  const diskFull = disk != null && usageLevel(disk) === "full";
  const memoryFull = memory != null && usageLevel(memory) === "full";
  if (offline) return say("seu PC está sem internet agora.");
  if (diskFull && memoryFull) return say("vale arrumar antes de jogar. O disco C: e a memória estão quase cheios.");
  if (memoryFull) return say("vale arrumar antes de jogar. A memória está quase cheia.");
  if (diskFull) return say("seu PC está pronto para jogar. Só o disco C: está quase cheio.");
  return say("seu PC está pronto para jogar.");
}

const plural = (n, one, many) => (n === 1 ? one : many);
const gb = value => Number(value).toLocaleString("pt-BR", { maximumFractionDigits: 1 });

/** Até três tarefas, da mais urgente para a menos urgente. */
export function buildTasks({ disk, diskFree, diskTotal, memory, offline, tempMb, pending = 0, basics = 0, undone = 0, game = "" }) {
  const tasks = [];
  if (offline) tasks.push({ id: "network", title: "Confira a sua internet", detail: "O painel não conseguiu medir o ping.", action: "Ver rede" });
  if (disk != null && usageLevel(disk) === "full") tasks.push({
    id: "disk", title: "Libere espaço no disco C:",
    detail: `Sobram ${gb(diskFree)} GB de ${gb(diskTotal)} GB. Nada é apagado sem você confirmar.`, action: "Limpar",
  });
  if (memory != null && usageLevel(memory) === "full") tasks.push({
    id: "memory", title: "Libere memória RAM", detail: "Esvazia a memória em espera sem fechar nenhum programa.", action: "Liberar",
  });
  if (undone > 0) tasks.push({
    id: "undone", title: plural(undone, "1 ajuste voltou atrás", `${undone} ajustes voltaram atrás`),
    detail: "Costuma ser atualização do Windows ou de driver. Você decide se liga de novo.", action: "Rever",
  });
  if (basics > 0) tasks.push({
    id: "basics", title: plural(basics, "Ligue 1 ajuste básico", `Ligue ${basics} ajustes básicos`),
    detail: `${plural(pending, "Falta 1 ajuste", `Faltam ${pending} ajustes`)} no total. Dá para desfazer depois.`, action: "Ligar",
  });
  else if (pending > 0) tasks.push({
    id: "tweaks", title: plural(pending, "Veja o ajuste que falta", `Veja os ${pending} ajustes que faltam`),
    detail: "Você escolhe quais ligar e pode desfazer depois.", action: "Ver ajustes",
  });
  tasks.push({
    id: "game", title: "Prepare o PC antes da partida",
    detail: game ? `Modo Partida ligado em ${game}.` : "Perfil do jogo e Modo Partida.", action: "Preparar",
  });
  if (tempMb >= 500 && !tasks.some(t => t.id === "disk")) tasks.push({
    id: "temp", title: "Limpe os arquivos temporários",
    detail: `${tempMb >= 1024 ? `${gb(tempMb / 1024)} GB` : `${Math.round(tempMb)} MB`} para você revisar antes de apagar.`, action: "Limpar",
  });
  return tasks.slice(0, 3);
}
