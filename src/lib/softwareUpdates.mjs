// O scan lista todos os programas instalados; a aba mostra só os que o Winget consegue atualizar.
const text = (value) => String(value ?? "").trim();

function updateType(current, next) {
  const from = current.match(/\d+/g) || [];
  const to = next.match(/\d+/g) || [];
  if (Number(from[0] || 0) !== Number(to[0] || 0)) return "major";
  if (Number(from[1] || 0) !== Number(to[1] || 0)) return "minor";
  return "patch";
}

export function pendingUpdates(list) {
  const unique = new Map();
  for (const raw of Array.isArray(list) ? list : []) {
    const id = text(raw?.id);
    const currentVersion = text(raw?.currentVersion);
    const newVersion = text(raw?.newVersion);
    // Sem versão instalada conhecida, o "winget upgrade" se recusa a atualizar.
    if (!id || unique.has(id) || raw.updateAvailable !== true || raw.source !== "winget") continue;
    if (!/\d/.test(currentVersion) || !newVersion || newVersion === currentVersion) continue;
    unique.set(id, {
      ...raw, id, currentVersion, newVersion,
      name: text(raw.name) || id,
      type: updateType(currentVersion, newVersion),
    });
  }
  return [...unique.values()];
}
