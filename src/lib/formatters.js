// ============================================================
// RAUL OTIMIZAÇÃO — FORMATADORES COMPARTILHADOS
// ============================================================

export function formatBytes(bytes) {
  const num = Number(bytes || 0);
  if (!Number.isFinite(num) || num <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(num) / Math.log(1024)));
  const val = num / 1024 ** idx;
  return `${val >= 100 || idx === 0 ? Math.round(val) : val.toFixed(val >= 10 ? 1 : 2)} ${units[idx]}`;
}

export function formatKb(kb) {
  return formatBytes(Number(kb || 0) * 1024);
}

export function formatMb(mb) {
  const num = Number(mb || 0);
  if (!Number.isFinite(num) || num <= 0) return "0 MB";
  if (num >= 1024) return `${(num / 1024).toFixed(1)} GB`;
  return `${Math.round(num)} MB`;
}

export function formatDuration(ms) {
  const num = Number(ms || 0);
  if (!Number.isFinite(num) || num < 0) return "--";
  if (num < 1000) return `${Math.round(num)} ms`;
  return `${(num / 1000).toFixed(1)} s`;
}
