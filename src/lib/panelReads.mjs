// Somente consultas. TTL em milissegundos. Leituras ao vivo não usam dados antigos.
const ttl = new Map([
  ["system:isAdmin", 120000], ["system:info", 900], ["memory:usage", 500],
  ["memory:compression", 20000], ["memory:standbylist", 20000], ["memory:xmp-status", 60000],
  ["software:scan",45000], ["debloater:scan",25000],
  ["network:get-details",6000], ["network:get-adapters",6000],
  ["hardware:info", 60000], ["apps:list", 25000], ["services:list", 15000],
  ["drivers:scan", 45000], ["components:list", 30000], ["uninstaller:scan", 25000],
  ["system:bios-diagnostics", 45000], ["disk:list", 15000], ["disk:kinds", 15000], ["power_manager:getPlans", 5000],
  ["optimization:hardwareStatus", 10000], ["disk:reservedStorageStatus", 10000],
]);
const slots = new Map();
const lastKnown = new Map();
let warmRun = 0;
let warming = false;
const asked = new Set();
export function peekPanelRead(key) {
  return lastKnown.has(key) ? lastKnown.get(key) : null;
}
export function dropRead(...keys) {
  for (const key of keys) {
    slots.delete(key);
    lastKnown.delete(key);
  }
}
export function clearPanelReads() {
  warmRun += 1;
  slots.clear();
  lastKnown.clear();
}

export function panelRead(key, arg, force=false) {
  if (!ttl.has(key) || (["memory:compression","memory:standbylist"].includes(key) && arg!=="status"))
    throw new TypeError("Apenas consultas do painel podem ser reutilizadas.");
  const old=slots.get(key);
  const byTab=!warming;
  if (!force && old) {
    if (old.task) {
      if (byTab) hold(old.task);
      return old.task;
    }
    if (old.until > Date.now()) return Promise.resolve(old.value);
  }
  const slot={};
  slots.set(key,slot);
  slot.task=Promise.resolve().then(()=>arg===undefined ? window.api.invoke(key) : window.api.invoke(key,arg))
    .then(value=>{
      if (slots.get(key)===slot) {
        if (value==null || value.ok===false || value.error) slots.delete(key);
        else {
          slot.value=value;
          slot.until=Date.now()+ttl.get(key);
          lastKnown.set(key,value);
          delete slot.task;
        }
      }
      return value;
    },err=>{
      if (slots.get(key)===slot) slots.delete(key);
      throw err;
    });
  if (byTab) hold(slot.task);
  return slot.task;
}

// Leitura pedida por uma aba aberta: as adiantadas esperam ela terminar.
function hold(task) {
  if (asked.has(task)) return;
  asked.add(task);
  const done=()=>asked.delete(task);
  task.then(done,done);
}

// As consultas que mais demoram para abrir uma aba, na ordem em que valem a pena.
const WARM = [
  ["uninstaller:scan"], ["services:list"], ["drivers:scan"], ["system:bios-diagnostics", { force: false }],
  ["apps:list", { force: false }], ["debloater:scan"], ["components:list"], ["software:scan"],
];

/**
 * Adianta as leituras das abas logo depois da abertura, poucas por vez para não pesar em PC lento.
 * A aba mostra o que já foi lido e confere de novo com o Windows por trás.
 * Enquanto uma aba espera uma leitura dela, a fila não começa nada novo.
 */
export async function warmPanelReads(parallel = 2) {
  const run = ++warmRun;
  const pending = WARM.filter(([key]) => !slots.has(key));
  const next = async () => {
    while (pending.length && run === warmRun) {
      if (asked.size) { await Promise.allSettled(asked); continue; }
      const [key, arg] = pending.shift();
      if (slots.has(key)) continue;
      warming = true;
      const task = panelRead(key, arg);
      warming = false;
      await task.catch(() => {});
    }
  };
  await Promise.all(Array.from({ length: parallel }, next));
}
