const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { randomUUID } = require("node:crypto");
const exec = promisify(execFile);
const GUID = /\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/i;
const HIGH_PERFORMANCE = "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c";

async function powercfg(...args) {
  const { stdout } = await exec("powercfg.exe", args, { windowsHide: true, timeout: 15000 });
  return stdout;
}

function parsePlans(text, active) {
  const activeGuid = active.match(GUID)?.[0].toLowerCase();
  if (!activeGuid) throw new Error("O Windows não informou o plano ativo.");
  const plans = [];
  for (const line of text.split(/\r?\n/)) {
    const guid = line.match(GUID)?.[0].toLowerCase();
    if (!guid) continue;
    const name = line.match(/\((.*)\)\s*\*?\s*$/)?.[1].trim() || guid;
    const raul = /^RAUL\s+OTIMIZA/i.test(name);
    plans.push({ guid, name: raul ? "RAUL OTIMIZAÇÃO" : name, active: guid === activeGuid, raul });
  }
  if (!plans.some(p => p.active)) throw new Error("A lista de planos mudou. Atualize e tente de novo.");
  return plans;
}

function createManager(run = powercfg) {
  let writing = false;
  async function getPlans() {
    return parsePlans(await run("/list"), await run("/getactivescheme"));
  }

  async function change(requested) {
    if (writing) return { ok: false, error: "Aguarde a troca de plano em andamento." };
    writing = true;
    try {
      const plans = await getPlans();
      const current = plans.find(p => p.active);
      let target;
      if (requested === null) {
        target = current.raul ? current : plans.find(p => p.raul);
        if (!target) {
          const guid = randomUUID();
          await run("/duplicatescheme", HIGH_PERFORMANCE, guid);
          try {
            await run("/changename", guid, "RAUL OTIMIZACAO");
          } catch (error) {
            // Apenas a cópia ainda sem nome criada nesta operação.
            await run("/delete", guid).catch(() => {});
            throw error;
          }
          target = { guid, name: "RAUL OTIMIZAÇÃO" };
        }
      } else {
        target = plans.find(p => p.guid === requested);
        if (!target) return { ok: false, error: "O plano selecionado não existe mais." };
      }
      if (target.guid !== current.guid) await run("/setactive", target.guid);
      const confirmed = await getPlans();
      const active = confirmed.find(p => p.active);
      if (active.guid !== target.guid) {
        return { ok: false, error: "O Windows manteve o plano " + active.name + ". Verifique as políticas de energia do dispositivo.", plans: confirmed };
      }
      return { ok: true, guid: active.guid, plans: confirmed, message: "Plano ativo confirmado pelo Windows · " + active.name };
    } catch (error) {
      const detail = (error.stderr || error.stdout || error.message || "").trim();
      return { ok: false, error: "Não foi possível confirmar a troca de plano. " + detail };
    } finally { writing = false; }
  }

  return {
    getPlans,
    activateRaul: () => change(null),
    setPlan: guid => {
      const value = String(guid || "").trim().toLowerCase();
      if (value.length !== 36 || !GUID.test(value)) return Promise.resolve({ ok: false, error: "GUID de plano inválido." });
      return change(value);
    },
  };
}
module.exports = { ...createManager(), createManager, parsePlans };
