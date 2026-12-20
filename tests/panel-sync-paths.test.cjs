const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const crypto = require("node:crypto");
const path = require("node:path");
const { startServer } = require("../backend/src/server.js");
const { Database } = require("../backend/src/db/database.js");
const { registerGamePaths, publicV4 } = require("../src/electron/handlers/gamePaths.cjs");

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "raul-panel-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return { dir, app: { getPath: () => dir, isPackaged: false } };
}

test("sessão desktop segue o portal, revogação e reabertura com cache assinado", async t => {
  const { dir, app } = fixture(t);
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const db = new Database(path.join(dir, "database.json"));
  const user = db.createUser({ username: "Teste" });
  const token = crypto.randomBytes(32).toString("hex");
  db.createSession({ token, userId: user.id });
  const server = await startServer(0, db, { loadEnv: false, host: "127.0.0.1", privateKeyPem: privateKey });
  t.after(() => server.close());
  process.env.RAUL_API_URL = "http://127.0.0.1:" + server.address().port;
  process.env.RAUL_ENTITLEMENTS_PUBLIC_KEY = publicKey.export({ type: "spki", format: "pem" });
  const electron = require.resolve("electron");
  const secret = crypto.randomBytes(32);
  require.cache[electron] = { loaded: true, exports: { app, shell: {}, safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: data => { const iv = crypto.randomBytes(16); const cipher = crypto.createCipheriv("aes-256-cbc", secret, iv);
      return Buffer.concat([iv, cipher.update(data), cipher.final()]); },
    decryptString: data => { const cipher = crypto.createDecipheriv("aes-256-cbc", secret, data.subarray(0,16));
      return Buffer.concat([cipher.update(data.subarray(16)), cipher.final()]).toString(); }
  } } };
  const mod = require.resolve("../src/electron/handlers/authDesktop.cjs");
  let auth = require(mod);
  auth.saveSecureSession(app, { sessionToken: token, user });
  for (const plan of ["FREE", "VIP", "FREE", "VIP"]) {
    db.updateUserPlan(user.id, plan, "TEST");
    delete require.cache[mod];
    auth = require(mod);
    const result = await auth.validateStoredSession(app);
    assert.equal(result.isAuthenticated, true);
    assert.equal(result.user.planSyncError, false);
    assert.equal(result.user.isVip, plan === "VIP");
    assert.equal(result.entitlements.plan, plan);
  }
  assert.equal(fs.readFileSync(path.join(dir,"auth-session-secure.dat")).includes(token), false);
  db.revokeSession(token);
  assert.equal((await auth.validateStoredSession(app)).isAuthenticated, false);
  assert.equal(fs.existsSync(path.join(dir,"user-entitlements.json")), false);
});

test("rotas só aceitam opções testadas e persistem a restauração", async t => {
  const { app } = fixture(t);
  const handlers = {};
  const ipc = { handle: (key, fn) => { handlers[key] = payload => fn({},payload); } };
  const actions = [];
  const mock = async (action, rec) => {
    actions.push(action);
    if (action === "probe") return { paths: [
      { index: 2, name: "A", gateway: "192.168.1.1", samples: [10,11,12,11] },
      { index: 4, name: "B", gateway: "192.168.2.1", samples: [2] }
    ] };
    assert.equal(rec.index, 2);
    return { active: action !== "restore" };
  };
  registerGamePaths(ipc,app,s => s,mock);
  for (const ip of ["127.0.0.1","192.168.0.1","169.254.169.254","::1","0.0.0.0"]) assert.equal(publicV4(ip),false);
  const res = await handlers["routing:paths"]({ host: "1.1.1.1", port: 443 });
  assert.equal(res.rows[0].name, "A");
  assert.equal(res.rows[1].score, null);
  assert.equal((await handlers["routing:pin-path"]({ key: res.rows[1].key })).ok, false);
  assert.equal((await handlers["routing:pin-path"]({ key: res.rows[0].key })).active.name, "A");
  registerGamePaths(ipc,app,s => s,mock);
  assert.equal((await handlers["routing:path-status"]()).active.name, "A");
  assert.equal((await handlers["routing:restore-path"]()).active, null);
  assert.equal((await handlers["routing:path-status"]()).active, null);
  assert.deepEqual(actions, ["probe","pin","status","restore"]);
});

test("scan completo normaliza tarefas, inclui GPU e não inicia limpeza", async t => {
  const runner = require("../src/electron/handlers/_runner.cjs");
  const calls = [];
  const categories = ["sistema","navegadores","aplicativos","gaming","lixeira","troubleshooting"];
  const ids = ["temp_user","chrome_cache","discord_cache","steam_htmlcache","recycle_bin","gpu_cache"];
  t.mock.method(runner,"runPowerShell",(script,args) => {
    calls.push([script,args]);
    const items = categories.map((category,i) => ({ category,id:ids[i],bytes:100,files:1 }));
    return { promise: Promise.resolve({ ok:true,stdout:JSON.stringify({ok:true,items}) }) };
  });
  const api = {};
  require("../src/electron/handlers/cleanup.cjs").registerCleanupHandlers({handle:(key,fn)=>{api[key]=fn;}},runner.getScriptPath);
  const res = await api["cleanup:scan"]({}, { category:"complete" });
  assert.deepEqual(res.items.map(x=>x.category),categories);
  assert.deepEqual(res.items.map(x=>x.taskId), ["temp_user","browser_chrome_cache","app_discord_cache","app_steam_cache","recycle_bin","gpu_cache"]);
  assert.equal(res.totalBytes,600);
  assert.equal((await api["cleanup:scan"]({}, { category:"troubleshooting" })).ok,true);
  assert.deepEqual(calls,[["scan-cleanup.ps1",["-Category","complete"]],["scan-cleanup.ps1",["-Category","troubleshooting"]]]);
});
