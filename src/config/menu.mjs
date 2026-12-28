export const menu = [
  { id: "main", title: "Comece por aqui", items: [
    { path: "/", label: "Início", subLabel: "Resumo do PC e diagnóstico", icon: "Home" },
    { path: "/otimizacao", label: "FPS Boost", subLabel: "Otimizar Windows em 1 clique", icon: "Zap" },
    { path: "/limpeza", label: "Limpeza", subLabel: "Apagar arquivos inúteis e cache", icon: "Broom" },
    { path: "/memoria", label: "Memória RAM", subLabel: "Liberar RAM e limpeza a cada 5 min", icon: "Cpu" },
    { path: "/network-cleanup", label: "Rede e Ping", subLabel: "Melhor DNS e menor ping (Grátis)", icon: "Wifi" },
  ] },
  { id: "games", title: "Jogos e FPS", items: [
    { path: "/games", label: "Meus Jogos", subLabel: "Perfis de CS2, Valorant, Fortnite...", icon: "Gamepad2" },
    { path: "/benchmark", label: "Benchmark FPS", subLabel: "Medir FPS antes e depois", icon: "Timer" },
    { path: "/obs", label: "OBS leve", subLabel: "Live e gravação sem pesar (VIP)", icon: "Video" },
    { path: "/componentes", label: "Componentes de Jogos", subLabel: "DirectX, Visual C++ e .NET", icon: "PackageCheck" },
  ] },
  { id: "apps", title: "Programas e Apps", items: [
    { path: "/apps", label: "Apps e Inicialização", subLabel: "Acelerar programas e cache", icon: "AppWindow" },
    { path: "/software-updater", label: "Atualizar Programas", subLabel: "Atualizar tudo em 1 clique", icon: "CloudDownload" },
    { path: "/uninstaller", label: "Desinstalador", subLabel: "Remover programas e sobras", icon: "AppWindow" },
    { path: "/debloater", label: "Remover Bloatware", subLabel: "Tirar apps inúteis do Windows", icon: "ShieldCheck" },
  ] },
  { id: "hardware", title: "Hardware e Sistema", items: [
    { path: "/discos", label: "Discos e SSD", subLabel: "TRIM, saúde e espaço reservado", icon: "HardDrive" },
    { path: "/drivers", label: "Drivers de Vídeo", subLabel: "GPU NVIDIA, AMD e Intel", icon: "Layers" },
    { path: "/otimizacao-bios", label: "Hardware e BIOS", subLabel: "Ver XMP, TPM e placa-mãe", icon: "Sliders" },
    { path: "/servicos", label: "Serviços do Windows", subLabel: "Processos em segundo plano", icon: "Activity" },
    { path: "/system-repair", label: "Reparo do Windows", subLabel: "Corrigir sistema (SFC/DISM)", icon: "Wrench" },
    { path: "/registry-system", label: "Registro do Windows", subLabel: "Limpeza e backup do registro", icon: "Database" },
    { path: "/recuperacao", label: "Recuperação e Backups", subLabel: "Desfazer qualquer alteração", icon: "ShieldCheck" },
  ] },
];

const paths = menu.flatMap(group => group.items.map(item => item.path));
export function normalizeMenu(input) {
  const known = list => [...new Set(Array.isArray(list) ? list.filter(path => paths.includes(path)) : [])];
  const hidden = known(input?.hidden).filter(path => path !== "/");
  return {
    hidden,
    order: [...new Set([...known(input?.order), ...paths])],
    pinned: known(input?.pinned).filter(path => path !== "/" && !hidden.includes(path)),
    expanded: menu.slice(1).map(group => group.id).filter(id => input?.expanded?.includes?.(id)),
  };
}
const clean = text => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export function matches(item, query) {
  return clean([item.label,item.subLabel,item.path].join(" ")).includes(clean(query.trim()));
}
export function visibleMenu(prefs, query = "") {
  const all = menu.flatMap(group => group.items);
  const sort = (a,b) => prefs.order.indexOf(a.path) - prefs.order.indexOf(b.path);
  if (query.trim()) return [{ id:"results", title:"Busca", items:all.filter(i => matches(i,query)).sort(sort) }];
  const starred = all.filter(i => prefs.pinned.includes(i.path)).sort(sort);
  return menu.map(group => {
    const regular = group.items.filter(i => !prefs.hidden.includes(i.path) && !prefs.pinned.includes(i.path)).sort(sort);
    return { ...group, items:group.id === "main" ? [...starred, ...regular] : regular };
  }).filter(group => group.items.length);
}
export function reorder(prefs, items, index, direction) {
  const current = items[index], other = items[index+direction];
  if (!other || !current) return prefs;
  const order = prefs.order.slice();
  const a = order.indexOf(current.path), b = order.indexOf(other.path);
  [order[a],order[b]] = [order[b],order[a]];
  return { ...prefs,order };
}
