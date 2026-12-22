// Regras de exibição da aba Desinstalador.
export function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value <= 0) return "0 KB";
  const units = ["KB", "MB", "GB", "TB"];
  let size = value / 1024;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) { size /= 1024; unit += 1; }
  return `${size.toLocaleString("pt-BR", { maximumFractionDigits: unit < 2 ? 0 : 1 })} ${units[unit]}`;
}

export const formatKb = (kb) => (Number(kb) > 0 ? formatBytes(Number(kb) * 1024) : "Não informado");

export function formatInstallDate(value) {
  const match = /^(\d{4})(\d{2})(\d{2})$/.exec(value || "");
  return match ? `${match[3]}/${match[2]}/${match[1]}` : "";
}

export const NO_DRIVE = "none";

export function driveCounts(apps) {
  const counts = {};
  for (const app of apps) {
    const drive = app.drive || NO_DRIVE;
    counts[drive] = (counts[drive] || 0) + 1;
  }
  return counts;
}

const SORTS = {
  name: (a, b) => a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" }),
  size: (a, b) => Number(b.size || 0) - Number(a.size || 0),
  date: (a, b) => String(b.installDate || "").localeCompare(String(a.installDate || "")),
};

export function visiblePrograms(apps, { drive = "all", search = "", sort = "name" } = {}) {
  const query = search.toLowerCase().trim();
  return apps
    .filter((app) => drive === "all" || (app.drive || NO_DRIVE) === drive)
    .filter((app) => !query || `${app.name} ${app.publisher || ""}`.toLowerCase().includes(query))
    .sort((a, b) => (SORTS[sort] || SORTS.name)(a, b) || SORTS.name(a, b));
}
