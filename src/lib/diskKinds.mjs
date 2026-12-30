// Junta o tipo de cada unidade à lista. Pen drives e cartões só existem na leitura de tipos.
export function withKinds(drives, kinds) {
  const known = new Map((kinds || []).map((k) => [k.DeviceID, k]));
  const seen = new Set(drives.map((d) => d.DeviceID));
  return [
    ...drives.map((d) => ({ ...d, kind: known.get(d.DeviceID) || null })),
    ...(kinds || []).filter((k) => k.removable && !seen.has(k.DeviceID)).map((k) => ({ ...k, kind: k })),
  ];
}
