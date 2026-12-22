// Regras da busca de sobras do desinstalador.
// Só funções puras: nada aqui lê ou apaga arquivos. Em caso de dúvida, o item fica de fora.
const path = require("path");
const win = path.win32;

const GENERIC_NAMES = new Set([
  "app", "application", "apps", "bin", "client", "common", "commonfiles", "data", "drivers", "driver", "files",
  "game", "games", "jogos", "programas", "install", "installer", "launcher", "lib", "program", "programs",
  "programfiles", "setup", "software", "system", "temp", "tools", "uninstall", "update", "updater", "x64", "x86",
  "win32", "win64", "windows", "desktop", "documents", "downloads", "users", "public", "default", "cache", "packages",
]);

// Pastas e chaves compartilhadas por muitos programas: nunca saem inteiras.
const SHARED_VENDORS = new Set([
  "microsoft", "windows", "windowsnt", "google", "intel", "nvidia", "nvidiacorporation", "amd", "ati", "realtek",
  "adobe", "apple", "appleinc", "mozilla", "oracle", "java", "javasoft", "classes", "policies", "wow6432node",
  "registeredapplications", "clients", "odbc", "khronos", "openssh", "dotnet", "packagecache", "windowsapps",
  "modifiablewindowsapps", "microsoftshared", "commonfiles", "startmenu", "systemcertificates", "connections",
  "steam", "steamapps", "epicgames", "gigabyte", "asus", "msi", "dell", "hp", "lenovo", "logitech", "corsair", "razer",
]);

const COMPANY_SUFFIX = /\b(incorporated|inc|llc|ltda?|limited|corporation|corp|company|co|gmbh|ag|s\.?a\.?|s\.?r\.?l\.?|pty|plc|bv|ab|oy|the)\b\.?/g;

function plain(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function normalizeName(value) {
  return plain(value)
    .replace(/\([^)]*\)/g, " ")
    .replace(/\b(x64|x86|amd64|arm64|64[- ]?bits?|32[- ]?bits?)\b/g, " ")
    .replace(/\b(version|versao)\b/g, " ")
    .replace(/\bv?\d+(\.\d+)+\b/g, " ")
    .replace(/[^a-z0-9\u0400-\uffff]+/g, "");
}

function normalizePublisher(value) {
  return normalizeName(plain(value).replace(/[,]/g, " ").replace(COMPANY_SUFFIX, " "));
}

function cleanPath(value) {
  let text = String(value || "").trim().replace(/^"+|"+$/g, "").replace(/\//g, "\\");
  if (!/^[a-z]:\\/i.test(text) || /[\0-\x1f<>|?*]/.test(text) || text.slice(2).includes(":")) return "";
  if (text.split("\\").some((part) => part === ".." || part === "." || /[. ]$/.test(part))) return "";
  text = win.normalize(text);
  return text.length > 3 ? text.replace(/\\+$/, "") : text;
}

const same = (a, b) => Boolean(a && b) && a.toLowerCase() === b.toLowerCase();
function isInside(child, parent) {
  if (!child || !parent) return false;
  const base = parent.toLowerCase().replace(/\\+$/, "") + "\\";
  return child.toLowerCase().startsWith(base);
}

function driveOf(value) {
  const match = /^([a-z]):/i.exec(cleanPath(value));
  return match ? `${match[1].toUpperCase()}:` : "";
}

// Aceita `"C:\x\unins.exe" /S`, `C:\x y\unins.exe /S` e `C:\x\app.ico,0`.
function executableFrom(command) {
  const text = String(command || "").trim();
  const match = /^"([^"]+)"/.exec(text) || /^([a-z]:\\.+?\.(?:exe|ico|dll|cmd|bat|msi))(?=$|[\s,])/i.exec(text);
  return match ? cleanPath(match[1]) : "";
}

// Descobre a pasta do programa. `declared` = informada pelo próprio instalador.
function programLocation(program, windowsDir = "C:\\Windows") {
  const usable = (dir) => dir && dir.length > 3 && !same(dir, windowsDir) && !isInside(dir, windowsDir) &&
    !/\\(package cache|installshield installation information|common files)(\\|$)/i.test(dir);
  const declared = cleanPath(program?.installLocation);
  if (usable(declared)) return { dir: declared, declared: true };

  const uninstaller = executableFrom(program?.uninstallString);
  const candidates = [
    executableFrom(program?.displayIcon),
    // Um .exe comum (steam.exe, por exemplo) pertence a outro programa.
    /(unins|setup|remove)/i.test(win.basename(uninstaller)) ? uninstaller : "",
  ];
  for (const file of candidates) {
    if (!file) continue;
    let dir = win.dirname(file);
    if (/^(bin|x64|x86|win64|win32|uninstall|uninst|uninstaller|resources|icons?)$/i.test(win.basename(dir))) dir = win.dirname(dir);
    if (usable(dir)) return { dir, declared: false };
  }
  return { dir: "", declared: false };
}

function identityOf(program, windowsDir) {
  const location = programLocation(program, windowsDir);
  const publisher = normalizePublisher(program?.publisher);
  const fullName = normalizeName(program?.name);
  const names = new Set();
  const add = (value) => {
    if (value.length >= 3 && !GENERIC_NAMES.has(value) && !SHARED_VENDORS.has(value)) names.add(value);
  };
  add(fullName);
  const rawId = String(program?.id || "");
  const idName = /^\{?[0-9a-f]{8}-/i.test(rawId) ? "" : normalizeName(rawId.replace(/_is1$/i, ""));
  if (related(idName, fullName)) add(idName);
  const folder = location.dir ? normalizeName(win.basename(location.dir)) : "";
  const ownFolder = Boolean(folder) && !GENERIC_NAMES.has(folder) && !SHARED_VENDORS.has(folder) &&
    (related(folder, fullName) || related(folder, idName));
  if (ownFolder) add(folder);
  // Dentro da pasta do fabricante o nome costuma vir sem a marca: Mozilla\Firefox.
  const inner = new Set(names);
  if (publisher && fullName.startsWith(publisher) && fullName.length - publisher.length >= 3) {
    const rest = fullName.slice(publisher.length);
    if (!GENERIC_NAMES.has(rest)) inner.add(rest);
  }
  return { ...location, ownFolder, publisher, names, inner };
}

function related(a, b) {
  return Boolean(a && b) && Math.min(a.length, b.length) >= 3 && (a.includes(b) || b.includes(a));
}

// Nomes usados também por outro programa instalado não servem para procurar sobras.
function dropSharedNames(identity, others) {
  const taken = new Set();
  let publisherShared = false;
  for (const other of others) {
    const id = identityOf(other);
    for (const name of [...id.names, ...id.inner, normalizeName(other.name)]) taken.add(name);
    if (identity.publisher && id.publisher === identity.publisher) publisherShared = true;
  }
  const keep = (set) => new Set([...set].filter((name) => !taken.has(name) && !(publisherShared && name === identity.publisher)));
  return { ...identity, names: keep(identity.names), inner: keep(identity.inner), publisherShared };
}

// known = { windows, panel, roots: [...], personal: [...] }
function isProtectedPath(value, known) {
  const target = cleanPath(value);
  if (!target || target.length <= 3) return true;
  if (same(target, known.windows) || isInside(target, known.windows)) return true;
  if (/\\(\$recycle\.bin|system volume information|windowsapps|package cache|common files|\$winreagent|recovery|boot)(\\|$)/i.test(target)) return true;
  if (/\\(steamapps|steamapps\\common|steamlibrary|epic games|xboxgames|gog games)$/i.test(target)) return true;
  if (/^[a-z]:\\(windows|users|program files|program files \(x86\)|programdata)$/i.test(target)) return true;
  if (/^[a-z]:\\users\\[^\\]+$/i.test(target)) return true;
  for (const folder of [...(known.roots || []), ...(known.personal || []), known.panel, known.panelData]) {
    // A própria pasta conhecida ou qualquer pasta que a contenha.
    if (folder && (same(target, folder) || isInside(folder, target))) return true;
  }
  if (known.panel && isInside(target, known.panel)) return true;
  if (known.panelData && isInside(target, known.panelData)) return true;
  return false;
}

const isPersonalPath = (value, known) =>
  (known.personal || []).some((folder) => same(value, folder) || isInside(value, folder));

// Uma pasta só pode sair se não for, contiver ou estiver dentro da pasta de outro programa.
function belongsToOther(target, others, ownDir) {
  return others.some((other) => {
    const { dir } = programLocation(other);
    if (!dir) return false;
    if (same(dir, target) || isInside(dir, target)) return true;
    return isInside(target, dir) && !same(target, ownDir) && !isInside(target, ownDir);
  });
}

const SOFTWARE_KEY = /^(HKLM|HKCU)\\SOFTWARE\\(?:WOW6432Node\\)?([^\\]+)(?:\\([^\\]+))?$/i;
const EXACT_KEYS = [
  /^(HKLM|HKCU)\\SOFTWARE\\(?:WOW6432Node\\)?Microsoft\\Windows\\CurrentVersion\\Uninstall\\[^\\]+$/i,
  /^(HKLM|HKCU)\\SOFTWARE\\(?:WOW6432Node\\)?Microsoft\\Windows\\CurrentVersion\\App Paths\\[^\\]+\.exe$/i,
  /^HKLM\\SYSTEM\\CurrentControlSet\\Services\\[^\\]+$/i,
];
const VALUE_KEYS = [
  /^(HKLM|HKCU)\\SOFTWARE\\(?:WOW6432Node\\)?Microsoft\\Windows\\CurrentVersion\\Run(Once)?$/i,
  /^HKLM\\SYSTEM\\CurrentControlSet\\Services\\SharedAccess\\Parameters\\FirewallPolicy\\FirewallRules$/i,
];

function isRemovableKey(key) {
  const text = String(key || "");
  if (/[\0-\x1f*?]/.test(text) || text.length > 500) return false;
  if (EXACT_KEYS.some((pattern) => pattern.test(text))) return true;
  const match = SOFTWARE_KEY.exec(text);
  if (!match) return false;
  // Chave de fabricante conhecido só sai em nível mais fundo, e nunca as da Microsoft.
  const top = normalizeName(match[2]);
  if (!match[3]) return !SHARED_VENDORS.has(top) && !GENERIC_NAMES.has(top);
  return !["microsoft", "classes", "policies", "wow6432node", "clients", "registeredapplications", "odbc"].includes(top);
}

const isRemovableValue = (key, name) =>
  VALUE_KEYS.some((pattern) => pattern.test(String(key || ""))) && typeof name === "string" && name.length > 0 && !/[\0-\x1f]/.test(name);

// Texto do registro que aponta para dentro da pasta do programa.
function pointsInside(text, dir) {
  if (!dir) return false;
  const value = String(text || "").toLowerCase().replace(/\//g, "\\");
  const base = dir.toLowerCase() + "\\";
  const at = value.indexOf(base);
  return at === 0 || (at > 0 && /["=\s?]/.test(value[at - 1]) || (at > 0 && value.slice(Math.max(0, at - 4), at).endsWith("\\??\\")));
}

function folderCandidates({ identity, others, known, tree }) {
  const found = new Map();
  const push = (target, reason, safe, data = false) => {
    const clean = cleanPath(target);
    if (!clean || isProtectedPath(clean, known) || isPersonalPath(clean, known)) return;
    if (belongsToOther(clean, others, identity.dir)) return;
    const id = clean.toLowerCase();
    if (!found.has(id)) found.set(id, { kind: "folder", path: clean, reason, safe, userData: data });
  };

  // "D:\\Jogos" informado como pasta de instalação guarda outras coisas: não entra na lista.
  const folderName = normalizeName(win.basename(identity.dir || ""));
  if (identity.dir && !GENERIC_NAMES.has(folderName) && !SHARED_VENDORS.has(folderName) && tree.exists(identity.dir)) {
    push(identity.dir, identity.ownFolder ? "Pasta onde o programa estava instalado" : "Pasta de instalação com nome diferente do programa: confira o conteúdo",
      identity.declared && identity.ownFolder);
  }
  for (const root of known.roots) {
    const userData = /\\(appdata|programdata)(\\|$)/i.test(root) && !/\\programs$/i.test(root);
    for (const name of tree.dirs(root)) {
      const norm = normalizeName(name);
      const full = win.join(root, name);
      if (identity.names.has(norm) && !SHARED_VENDORS.has(norm)) {
        push(full, userData ? "Dados do programa: pode ter configurações, contas ou saves" : "Pasta com o nome do programa", false, userData);
        continue;
      }
      if (!identity.publisher || norm !== identity.publisher) continue;
      const children = tree.dirs(full);
      for (const child of children) {
        if (identity.inner.has(normalizeName(child))) {
          push(win.join(full, child), userData ? "Dados do programa na pasta do fabricante: pode ter configurações ou saves" : "Pasta do programa dentro da pasta do fabricante", !userData, userData);
        }
      }
      if (!SHARED_VENDORS.has(norm) && !identity.publisherShared && tree.isEmpty(full)) push(full, "Pasta vazia do fabricante", true);
    }
  }
  // Quem está dentro de outro item da lista já sai junto.
  const list = [...found.values()];
  return list.filter((item) => !list.some((parent) => parent !== item && isInside(item.path, parent.path)));
}

function registryCandidates({ identity, others, dump, targetKey, forced }) {
  const found = [];
  const seen = new Set();
  const push = (item) => {
    const id = `${item.path}|${item.name ?? ""}`.toLowerCase();
    if (seen.has(id)) return;
    if (item.kind === "value" ? !isRemovableValue(item.path, item.name) : !isRemovableKey(item.path)) return;
    seen.add(id);
    found.push(item);
  };
  const { dir } = identity;
  // Sem pasta exclusiva, uma referência a ela poderia ser de outro programa.
  const ownDir = dir && identity.ownFolder && !belongsToOther(dir, others, dir) ? dir : "";

  if (forced && targetKey) push({ kind: "key", path: targetKey, reason: "Registro do programa na lista de instalados", safe: true });
  for (const entry of dump.software || []) {
    const norm = normalizeName(entry.name);
    const base = `${entry.root}\\${entry.name}`;
    if (identity.publisher && norm === identity.publisher) {
      const matched = (entry.children || []).filter((child) => identity.inner.has(normalizeName(child)));
      for (const child of matched) push({ kind: "key", path: `${base}\\${child}`, reason: "Configurações do programa no registro", safe: true });
      if (!SHARED_VENDORS.has(norm) && !identity.publisherShared && !(entry.children || []).length && !entry.values) {
        push({ kind: "key", path: base, reason: "Chave vazia do fabricante", safe: true });
      }
      if (matched.length) continue;
    }
    if (identity.names.has(norm)) push({ kind: "key", path: base, reason: "Chave com o nome do programa: confira", safe: false });
  }
  for (const entry of dump.run || []) {
    if (pointsInside(entry.data, ownDir)) push({ kind: "value", path: entry.key, name: entry.name, reason: "Iniciava junto com o Windows", safe: true });
  }
  for (const entry of dump.appPaths || []) {
    if (pointsInside(entry.data, ownDir)) push({ kind: "key", path: entry.key, reason: "Atalho de execução do programa", safe: true });
  }
  for (const entry of dump.services || []) {
    // Tipo 0x10/0x20: serviço comum. Drivers ficam de fora.
    if ((Number(entry.type) & 0x30) && pointsInside(entry.data, ownDir)) {
      push({ kind: "key", path: entry.key, reason: "Serviço do programa: some da lista depois de reiniciar", safe: false });
    }
  }
  for (const entry of dump.firewall || []) {
    if (pointsInside(entry.data, ownDir)) push({ kind: "value", path: entry.key, name: entry.name, reason: "Regra do firewall para o programa", safe: true });
  }
  return found;
}

function shortcutCandidates({ identity, others, dump }) {
  const ownDir = identity.dir && identity.ownFolder && !belongsToOther(identity.dir, others, identity.dir) ? identity.dir : "";
  return (dump.shortcuts || [])
    .filter((item) => cleanPath(item.path) && /\.lnk$/i.test(item.path) && ownDir && isInside(cleanPath(item.target), ownDir))
    .map((item) => ({ kind: "file", path: cleanPath(item.path), reason: "Atalho que aponta para o programa", safe: true }));
}

module.exports = {
  normalizeName, normalizePublisher, cleanPath, isInside, driveOf, executableFrom, programLocation, identityOf,
  dropSharedNames, isProtectedPath, isPersonalPath, belongsToOther, isRemovableKey, isRemovableValue,
  pointsInside, folderCandidates, registryCandidates, shortcutCandidates,
};
