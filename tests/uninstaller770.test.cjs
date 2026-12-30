const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { pathToFileURL } = require("node:url");
const rules = require("../src/electron/handlers/leftoverRules.cjs");
const { registerUninstallerHandlers } = require("../src/electron/handlers/uninstaller.cjs");
const { listUsage, measureFolder } = require("../src/electron/handlers/diskUsage.cjs");

const known = {
  windows: "C:\\Windows",
  panel: "C:\\Program Files\\Raul Otimização",
  panelData: "C:\\Users\\ana\\AppData\\Roaming\\painel-otimizador-windows",
  roots: ["C:\\Program Files", "C:\\Program Files (x86)", "C:\\ProgramData", "C:\\Users\\ana\\AppData\\Roaming", "C:\\Users\\ana\\AppData\\Local", "C:\\Users\\ana\\AppData\\Local\\Programs"],
  personal: ["C:\\Users\\ana\\Documents", "C:\\Users\\ana\\Desktop", "C:\\Users\\ana\\Downloads"],
};
const treeOf = (folders) => ({
  exists: (p) => folders.some((f) => f.toLowerCase() === p.toLowerCase() || rules.isInside(f, p)),
  dirs: (p) => [...new Set(folders.filter((f) => rules.isInside(f, p)).map((f) => f.slice(p.length + 1).split("\\")[0]))],
  isEmpty: (p) => !folders.some((f) => rules.isInside(f, p)),
});
const scan = (program, folders, others = [], dump = {}) => {
  const identity = rules.dropSharedNames(rules.identityOf(program), others);
  const context = { identity, others, known, dump, tree: treeOf(folders) };
  return {
    folders: rules.folderCandidates(context).map((i) => i.path),
    registry: rules.registryCandidates(context).map((i) => (i.name === undefined ? i.path : `${i.path}|${i.name}`)),
    shortcuts: rules.shortcutCandidates(context).map((i) => i.path),
  };
};

test("nomes e disco do programa são lidos do que o instalador gravou", () => {
  assert.equal(rules.normalizeName("7-Zip 26.01 (x64)"), "7zip");
  assert.equal(rules.normalizeName("Python 3.11.4 (64-bit)"), "python");
  assert.equal(rules.normalizePublisher("Discord Inc."), "discord");
  assert.equal(rules.programLocation({ installLocation: '"D:\\Jogos\\Foo\\"' }).dir, "D:\\Jogos\\Foo");
  assert.equal(rules.programLocation({ displayIcon: "E:\\Apps\\Foo\\bin\\foo.exe,0" }).dir, "E:\\Apps\\Foo");
  assert.equal(rules.programLocation({ uninstallString: '"D:\\Foo\\unins000.exe" /SILENT' }).dir, "D:\\Foo");
  // Jogo da Steam: o comando aponta para a Steam, não para o jogo.
  assert.equal(rules.programLocation({ uninstallString: '"C:\\Steam\\steam.exe" steam://uninstall/730' }).dir, "");
  assert.equal(rules.programLocation({ uninstallString: "MsiExec.exe /X{0}", displayIcon: "C:\\Windows\\Installer\\{0}\\a.ico" }).dir, "");
});

test("caminhos do Windows, pessoais, do painel e raízes nunca entram na lista", () => {
  for (const target of ["C:\\", "C:\\Windows\\System32", "C:\\Users", "C:\\Users\\ana", "C:\\Users\\ana\\AppData", "C:\\Program Files", "D:\\Program Files",
    "C:\\ProgramData", "C:\\Users\\ana\\Documents", known.panel, `${known.panel}\\resources`, known.panelData, "D:\\Steam\\steamapps\\common",
    "C:\\Program Files\\Common Files\\Foo", "D:\\Foo\\..\\Windows", "\\\\servidor\\x", "relativo\\x", "C:\\Foo. ", ""]) {
    assert.equal(rules.isProtectedPath(target, known), true, target);
  }
  assert.equal(rules.isProtectedPath("D:\\Jogos\\Foo", known), false);
  assert.deepEqual(scan({ name: "Foo App", installLocation: "C:\\Users\\ana\\Documents\\Foo App" }, ["C:\\Users\\ana\\Documents\\Foo App\\x"]).folders, []);
});

test("sobras do programa aparecem e as de outros programas ficam de fora", () => {
  const program = { id: "Foo_is1", name: "Foo Studio 2.1", publisher: "Acme Inc.", installLocation: "D:\\Apps\\Foo Studio" };
  const folders = ["D:\\Apps\\Foo Studio\\plugins", "C:\\Users\\ana\\AppData\\Roaming\\Foo Studio\\cfg", "C:\\Users\\ana\\AppData\\Local\\Acme\\Foo Studio",
    "C:\\Users\\ana\\AppData\\Local\\Acme\\Bar", "C:\\ProgramData\\Foo Studio Canary\\x", "C:\\ProgramData\\Microsoft\\Foo Studio"];
  assert.deepEqual(scan(program, folders).folders.sort(), ["C:\\Users\\ana\\AppData\\Local\\Acme\\Foo Studio", "C:\\Users\\ana\\AppData\\Roaming\\Foo Studio", "D:\\Apps\\Foo Studio"].sort());

  // Outro programa mora dentro da pasta, ou usa o mesmo nome.
  assert.equal(scan(program, folders, [{ name: "Mod", installLocation: "D:\\Apps\\Foo Studio\\plugins" }]).folders.includes("D:\\Apps\\Foo Studio"), false);
  assert.deepEqual(scan({ name: "Python 3.11.4", publisher: "PSF" }, ["C:\\Users\\ana\\AppData\\Local\\Python\\x"], [{ name: "Python 3.12.1" }]).folders, []);
  // Pasta genérica com vários programas.
  assert.deepEqual(scan({ name: "Foo Studio", installLocation: "D:\\Jogos" }, ["D:\\Jogos\\Outro"]).folders, []);
  assert.deepEqual(scan({ name: "Google Chrome", publisher: "Google LLC" }, ["C:\\Users\\ana\\AppData\\Local\\Google\\Chrome", "C:\\Users\\ana\\AppData\\Local\\Google\\Drive"]).folders, ["C:\\Users\\ana\\AppData\\Local\\Google\\Chrome"]);
});

test("registro: só chaves do programa e valores que apontam para a pasta dele", () => {
  const program = { name: "Foo Studio", publisher: "Acme", installLocation: "D:\\Foo Studio" };
  const run = "HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run";
  const services = "HKLM\\SYSTEM\\CurrentControlSet\\Services";
  const dump = {
    software: [{ root: "HKCU\\SOFTWARE", name: "Acme", children: ["Foo Studio", "Bar"], values: 0 }, { root: "HKLM\\SOFTWARE", name: "Foo Studio", children: [], values: 1 }, { root: "HKLM\\SOFTWARE", name: "Google", children: [], values: 0 }],
    run: [{ key: run, name: "Foo", data: '"D:\\Foo Studio\\foo.exe" --min' }, { key: run, name: "Outro", data: "D:\\Foo Studio 2\\x.exe" }],
    services: [{ key: `${services}\\FooSvc`, data: '"D:\\Foo Studio\\svc.exe"', type: 16 }, { key: `${services}\\FooDrv`, data: "\\??\\D:\\Foo Studio\\drv.sys", type: 1 }],
    shortcuts: [{ path: "C:\\Users\\ana\\Desktop\\Foo.lnk", target: "D:\\Foo Studio\\foo.exe" }, { path: "C:\\Users\\ana\\Desktop\\X.lnk", target: "D:\\X\\x.exe" }],
  };
  const found = scan(program, [], [], dump);
  assert.deepEqual(found.registry, ["HKCU\\SOFTWARE\\Acme\\Foo Studio", "HKLM\\SOFTWARE\\Foo Studio", `${run}|Foo`, `${services}\\FooSvc`]);
  assert.deepEqual(found.shortcuts, ["C:\\Users\\ana\\Desktop\\Foo.lnk"]);

  for (const key of ["HKLM\\SOFTWARE", "HKLM\\SOFTWARE\\Microsoft", "HKLM\\SOFTWARE\\Microsoft\\Windows", "HKLM\\SOFTWARE\\WOW6432Node", "HKLM\\SOFTWARE\\Google", "HKLM\\SYSTEM\\CurrentControlSet\\Services", "HKCU\\SOFTWARE\\Classes\\.txt", "HKLM\\SOFTWARE\\A\\B\\C"]) {
    assert.equal(rules.isRemovableKey(key), false, key);
  }
});

test("nada é desinstalado, removido ou restaurado sem confirmação", async () => {
  const handlers = new Map();
  registerUninstallerHandlers({ handle: (name, fn) => handlers.set(name, fn) }, () => { throw Error("não deveria executar"); }, null, { userData: os.tmpdir() });
  for (const [channel, payload] of [["uninstall", { key: "HKCU\\X" }], ["uninstall", { key: "HKCU\\X", confirmed: "sim" }], ["leftovers", { key: "HKCU\\X" }],
    ["remove-leftovers", { scanId: "x", ids: ["1"], confirmed: true }], ["restore-registry", { id: "20261222-101010-abcdef" }], ["restore-registry", { id: "..\\..", confirmed: true }]]) {
    assert.equal((await handlers.get(`uninstaller:${channel}`)({}, payload)).ok, false, channel);
  }
  const debloater = fs.readFileSync(path.join(__dirname, "../src/pages/Debloater.jsx"), "utf8");
  assert.match(debloater, /onConfirm=\{removeSelected\}/);
  assert.equal((debloater.match(/removeSelected/g) || []).length, 2, "remover só pelo diálogo");
});

test("medição de espaço soma arquivos, ordena e não segue atalhos de pasta", async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "raul-uso-"));
  try {
    fs.mkdirSync(path.join(base, "a", "b"), { recursive: true });
    fs.mkdirSync(path.join(base, "c"));
    fs.writeFileSync(path.join(base, "a", "b", "x"), Buffer.alloc(3000));
    fs.writeFileSync(path.join(base, "c", "y"), Buffer.alloc(10));
    fs.symlinkSync(path.join(base, "a"), path.join(base, "c", "link"), "junction");
    const items = await listUsage(base);
    assert.deepEqual(items.map((i) => [i.name, i.bytes]), [["a", 3000], ["c", 10]]);
    assert.equal((await measureFolder(base, { deadline: 0 })).partial, true);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test("lista filtra por disco e ordena", async () => {
  const { visiblePrograms, driveCounts } = await import(pathToFileURL(path.join(__dirname, "../src/lib/uninstallerView.mjs")).href);
  const apps = [{ name: "B", drive: "C:", size: 1 }, { name: "A", drive: "D:", size: 5 }, { name: "C", drive: "", size: 9 }];
  assert.deepEqual(visiblePrograms(apps, { drive: "D:" }).map((a) => a.name), ["A"]);
  assert.deepEqual(visiblePrograms(apps, { sort: "size" }).map((a) => a.name), ["C", "A", "B"]);
  assert.deepEqual(driveCounts(apps), { "C:": 1, "D:": 1, none: 1 });
});

// Usa um programa de mentira criado só para o teste, no perfil do usuário atual.
test("Windows: desinstala, acha as sobras, remove o que foi marcado e restaura o registro", { skip: process.platform !== "win32", timeout: 180_000 }, async () => {
  const tag = `RaulTeste${process.pid}`;
  const name = `${tag} Editor`;
  const local = process.env.LOCALAPPDATA;
  const install = path.join(local, "Programs", name);
  const data = path.join(process.env.APPDATA, name);
  const neighbour = path.join(process.env.APPDATA, `${tag} Outro`);
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), "raul-desinst-"));
  const trash = path.join(userData, "lixeira");
  fs.mkdirSync(trash);
  const reg = (...args) => execFileSync("reg.exe", args, { stdio: "pipe", encoding: "utf8" });
  const has = (...args) => { try { reg("query", ...args); return true; } catch (_) { return false; } };
  const uninstallKey = `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${tag}`;
  const runKey = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
  const vendor = `HKCU\\Software\\${tag} Fabricante`;
  const lnk = path.join(process.env.APPDATA, "Microsoft\\Windows\\Start Menu\\Programs", `${name}.lnk`);

  const createProgram = (withUninstaller) => {
    for (const dir of [install, data, neighbour]) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, "ação.txt"), "x".repeat(2048)); }
    const bat = path.join(install, "uninstall.cmd");
    if (withUninstaller) fs.writeFileSync(bat, `@reg delete "${uninstallKey}" /f >nul\r\n@schtasks /query /fo csv /nh > "${path.join(userData, "tarefas.csv")}"\r\n@exit /b 3010\r\n`);
    else fs.rmSync(bat, { force: true });
    for (const [n, v] of [["DisplayName", name], ["Publisher", `${tag} Fabricante`], ["InstallLocation", install], ["UninstallString", `"${bat}"`]]) reg("add", uninstallKey, "/v", n, "/d", v, "/f");
    reg("add", `${vendor}\\${name}`, "/v", "Configuração", "/d", "olá", "/f");
    reg("add", runKey, "/v", tag, "/t", "REG_EXPAND_SZ", "/d", `"${install}\\app.exe" %TEMP%`, "/f");
    execFileSync("powershell.exe", ["-NoProfile", "-Command", "$s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:LNK);$s.TargetPath=$env:TGT;$s.Save()"], { env: { ...process.env, LNK: lnk, TGT: path.join(install, "app.exe") } });
  };

  const handlers = new Map();
  registerUninstallerHandlers({ handle: (channel, fn) => handlers.set(channel, fn) }, (file) => path.join(__dirname, "../resources/scripts", file), null, {
    userData, isAdmin: () => true, canRemoveLeftovers: () => true, panelFolders: () => ({}),
    trashItem: async (target) => fs.renameSync(target, path.join(trash, `${Date.now()}-${path.basename(target)}`)),
  });
  const call = (channel, payload) => handlers.get(`uninstaller:${channel}`)({}, payload);

  try {
    createProgram(true);
    const program = (await call("scan", { force: true })).find((item) => item.id === tag);
    assert.ok(program, "programa listado");
    assert.equal(program.drive, local.slice(0, 2).toUpperCase());
    assert.equal((await call("leftovers", { key: program.key })).ok, false, "não procura sobras de programa instalado");

    const removed = await call("uninstall", { key: program.key, confirmed: true });
    assert.equal(removed.status, "removed", JSON.stringify(removed));
    assert.equal(removed.needsRestart, true, "o código de saída chega ao painel");
    let elevated = true;
    try { execFileSync("net.exe", ["session"], { stdio: "pipe" }); } catch (_) { elevated = false; }
    const tasks = fs.readFileSync(path.join(userData, "tarefas.csv"), "utf8");
    assert.equal(tasks.includes("RaulOtimizacao-Desinstalar-"), elevated, "como administrador, roda pela tarefa sem elevação");
    assert.equal(execFileSync("schtasks.exe", ["/query", "/fo", "csv", "/nh"], { encoding: "utf8" }).includes("RaulOtimizacao-Desinstalar-"), false, "a tarefa temporária é removida");

    const found = await call("leftovers", { key: program.key });
    assert.equal(found.ok, true, JSON.stringify(found));
    const paths = found.items.map((item) => item.path.toLowerCase());
    for (const expected of [install, data, lnk, `HKCU\\SOFTWARE\\${tag} Fabricante\\${name}`]) assert.ok(paths.includes(expected.toLowerCase()), `${expected}\n${paths.join("\n")}`);
    assert.ok(found.items.some((item) => item.kind === "value" && item.name === tag));
    assert.equal(paths.includes(neighbour.toLowerCase()), false);
    assert.equal(found.items.length, 5, paths.join("\n"));

    const keep = found.items.find((item) => item.path.toLowerCase() === data.toLowerCase());
    const ids = found.items.filter((item) => item !== keep).map((item) => item.id);
    assert.equal((await call("remove-leftovers", { scanId: found.scanId, ids })).ok, false, "exige confirmação");
    assert.equal(fs.existsSync(install), true);
    const result = await call("remove-leftovers", { scanId: found.scanId, ids, confirmed: true });
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(fs.existsSync(install), false);
    assert.equal(fs.existsSync(lnk), false);
    assert.equal(fs.existsSync(data), true, "o que não foi marcado fica");
    assert.equal(fs.existsSync(neighbour), true);
    assert.equal(has(`${vendor}\\${name}`), false);
    assert.equal(has(runKey, "/v", tag), false);

    const forged = path.join(userData, "desinstalador-copias", "20991231-235959-abcdef");
    fs.mkdirSync(forged, { recursive: true });
    fs.writeFileSync(path.join(forged, "info.json"), JSON.stringify({ program: "fora da pasta protegida" }));
    const backups = await call("backups");
    assert.equal(backups.items.some(b => b.id === path.basename(forged)), false);
    assert.equal(backups.items[0].program, name);
    const restored = await call("restore-registry", { id: backups.items[0].id, confirmed: true });
    assert.equal(restored.ok, true, JSON.stringify(restored));
    assert.equal(has(`${vendor}\\${name}`), true);
    assert.match(reg("query", runKey, "/v", tag), /REG_EXPAND_SZ\s+.*%TEMP%/);

    // Desinstalador apagado: o registro do programa também entra na lista.
    createProgram(false);
    const broken = (await call("scan", { force: true })).find((item) => item.id === tag);
    assert.equal((await call("uninstall", { key: broken.key, confirmed: true })).status, "broken");
    const forced = await call("leftovers", { key: broken.key });
    assert.ok(forced.items.some((item) => item.path === broken.key), JSON.stringify(forced));
    const all = await call("remove-leftovers", { scanId: forced.scanId, ids: forced.items.map((item) => item.id), confirmed: true });
    assert.equal(all.ok, true, JSON.stringify(all));
    assert.equal(has(uninstallKey), false);
  } finally {
    const profile = require("node:crypto").createHash("sha256").update(userData).digest("hex");
    const root = await require("../src/electron/handlers/backupManager.cjs").uninstallerDirectory(profile).catch(() => null);
    if (root) fs.rmSync(root, { recursive: true, force: true });
    for (const key of [uninstallKey, vendor]) { try { reg("delete", key, "/f"); } catch (_) {} }
    try { reg("delete", runKey, "/v", tag, "/f"); } catch (_) {}
    for (const target of [install, data, neighbour, userData, lnk]) fs.rmSync(target, { recursive: true, force: true });
  }
});
