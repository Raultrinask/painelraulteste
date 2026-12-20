const { runPowerShell } = require("./_runner.cjs");

let pending = null;
async function getState(operation) {
  try {
    const result = await runPowerShell("reserved-storage.ps1", ["-Operation", operation], { timeoutMs: 120000 }).promise;
    if (!result.ok) throw new Error(result.stderr || "O DISM não concluiu a consulta.");
    const data = JSON.parse(result.stdout.trim());
    if (!data.ok || typeof data.enabled !== "boolean") throw new Error(data.error || "Reserva indisponível.");
    if (operation !== "status" && data.enabled !== (operation === "enable")) throw new Error("O Windows não confirmou o novo estado da reserva.");
    return { ...data, message: data.enabled ? "Reserva do Windows ativada." : "Reserva do Windows desativada." };
  } catch (error) {
    return { ok: false, enabled: null, error: error.message };
  }
}

function change(enable) {
  if (typeof enable !== "boolean") return Promise.resolve({ ok: false, error: "Informe o estado desejado." });
  if (pending) return Promise.resolve({ ok: false, error: "O DISM já está alterando a reserva." });
  pending = getState(enable ? "enable" : "disable").finally(() => { pending = null; });
  return pending;
}
module.exports = { status: () => pending || getState("status"), change };
