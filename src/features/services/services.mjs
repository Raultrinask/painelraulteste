// Quanto maior, menos o serviço pesa na abertura do Windows.
const RANK = { automatic: 0, manual: 1, disabled: 2 };
const installed = s => s.isInstalled !== false && s.startupType !== "not_installed";

/** Só falta ajustar o que inicia mais cedo do que o recomendado. Quem já desativou foi além e fica como está. */
export function needsChange(service) {
  const now = RANK[service.startupType], goal = RANK[service.recommendation];
  return installed(service) && now !== undefined && goal !== undefined && now < goal;
}

/** Desativado, mas pode fazer falta: o painel avisa e não mexe sozinho. */
export function mayBeMissed(service) {
  return installed(service) && service.startupType === "disabled" && Boolean(service.neededFor);
}

const clean = text => String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function groupServices(services, query = "") {
  const q = clean(query.trim());
  const list = q ? services.filter(s => clean([s.name, s.id, s.description].join(" ")).includes(q)) : services;
  return {
    pending: list.filter(needsChange),
    done: list.filter(s => installed(s) && !needsChange(s)),
    missing: list.filter(s => !installed(s)),
  };
}

export function summary(pending) {
  if (!pending) return "Nenhum serviço da lista está iniciando sem precisar.";
  return pending === 1 ? "1 serviço inicia antes do recomendado." : `${pending} serviços iniciam antes do recomendado.`;
}
