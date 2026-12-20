export function openExternalUrl(url) {
  if (typeof url !== "string" || !url.trim()) return;
  if (typeof window === "undefined") return;
  if (window.electronAPI?.openExternal) {
    window.electronAPI.openExternal(url);
  } else if (window.api?.openExternal) {
    window.api.openExternal(url);
  } else if (window.api?.invoke) {
    window.api.invoke("app:openExternal", url);
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}
