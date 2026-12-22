const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { execFileSync } = require("node:child_process");
const { launchVerifiedInstaller, registerPanelUpdateHandlers, pickInstaller, compareVersions } = require("../src/electron/handlers/panelUpdate.cjs");
const url = "https://github.com/Raultrinask/painelraulteste/releases/download/v7.6.7/Painel-Otimizador-Setup-7.6.7.exe";

test("updater rejects absent or invalid digest, size, and external URLs", () => {
  const valid = { name: "Painel-Otimizador-Setup-7.6.7.exe", browser_download_url: url, size: 1024, digest: "sha256:" + "a".repeat(64) };
  const release = (asset) => ({ assets: [asset] });
  assert.equal(pickInstaller(release({ ...valid, digest: undefined })), null);
  assert.equal(pickInstaller(release({ ...valid, digest: "sha256:deadbeef" })), null);
  assert.equal(pickInstaller(release({ ...valid, browser_download_url: "https://evil.example/Setup.exe" })), null);
  assert.equal(pickInstaller(release({ ...valid, size: 0 })), null);
  assert.equal(pickInstaller(release({ ...valid, size: 2 ** 40 })), null);
  assert.equal(pickInstaller(release(valid)).sha256, "a".repeat(64));
  assert.equal(compareVersions("7.6.7", "7.6.6"), 1);
});

test("download rejects concurrent requests and blocks a modified installer", async () => {
  const content = Buffer.from("not-a-real-executable-for-safety-test");
  const digest = crypto.createHash("sha256").update(content).digest("hex");
  const asset = { name: "Painel-Otimizador-Setup-7.6.7.exe", browser_download_url: url, size: content.length, digest: "sha256:" + digest };
  const release = { tag_name: "v7.6.7", draft: false, prerelease: false, assets: [asset] };
  const originalFetch = globalThis.fetch;
  const originalMkdtemp = fs.mkdtempSync;
  let directory;
  let downloadCalls = 0;
  let quitCalls = 0;
  globalThis.fetch = async (input) => {
    if (String(input).startsWith("https://api.github.com/")) {
      return { ok: true, status: 200, json: async () => [release] };
    }
    downloadCalls++;
    return { ok: true, status: 200, body: new ReadableStream({
      start(controller) { controller.enqueue(new Uint8Array(content)); controller.close(); },
    }) };
  };
  fs.mkdtempSync = (...args) => { directory = originalMkdtemp(...args); return directory; };
  try {
    const handlers = new Map();
    registerPanelUpdateHandlers({ handle: (name, fn) => handlers.set(name, fn) }, { getVersion: () => "7.6.6", quit: () => { quitCalls++; } }, () => null);
    const first = handlers.get("panel-update:download")();
    const concurrent = await handlers.get("panel-update:download")();
    assert.equal(concurrent.ok, false, "concurrent downloads must be rejected");
    const downloaded = await first;
    assert.equal(downloaded.ok, true, JSON.stringify(downloaded));
    assert.equal(downloaded.verified, true);
    assert.equal(downloadCalls, 1);
    const file = path.join(directory, asset.name);
    assert.equal(fs.readFileSync(file).toString(), content.toString());
    fs.writeFileSync(file, Buffer.alloc(content.length, 0x41));
    const rejected = await handlers.get("panel-update:install")();
    assert.equal(rejected.ok, false, "same-size replacement must not launch");
    assert.match(rejected.error, /Integridade|comprometida/i);
    assert.equal((await handlers.get("panel-update:download")()).ok, true);
    const unsigned = await handlers.get("panel-update:install")();
    assert.equal(unsigned.ok, false, "a valid digest alone cannot authorize execution");
    assert.match(unsigned.error, /assinatura/i);
    assert.match((await handlers.get("panel-update:install")()).error, /Baixe a atualização/);
    assert.equal(quitCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
    fs.mkdtempSync = originalMkdtemp;
    if (directory) fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("newer release without a digest is reported as blocked, not up to date", async () => {
  const originalFetch = globalThis.fetch;
  const asset = { name: "Painel-Otimizador-Setup-7.6.7.exe", browser_download_url: url, size: 1024 };
  let downloads = 0;
  globalThis.fetch = async input => {
    if (!String(input).startsWith("https://api.github.com/")) {
      downloads++;
      throw new Error("blocked release must not download");
    }
    return { ok: true, status: 200, json: async () => [{ tag_name: "v7.6.7", assets: [asset] }] };
  };
  try {
    const handlers = new Map();
    registerPanelUpdateHandlers({ handle: (name, fn) => handlers.set(name, fn) }, { getVersion: () => "7.6.6" }, () => null);
    const check = await handlers.get("panel-update:check")();
    assert.equal(check.ok, true);
    assert.equal(check.updateAvailable, false);
    assert.equal(check.updateBlocked, true);
    const result = await handlers.get("panel-update:download")();
    assert.equal(result.ok, false);
    assert.match(result.error, /SHA-256/);
    assert.equal(downloads, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("a failed retry invalidates the previous verified download before any new request", async () => {
  const content = Buffer.from("only-a-test-fixture-not-an-executable");
  const asset = {
    name: "Painel-Otimizador-Setup-7.6.7.exe", browser_download_url: url,
    size: content.length, digest: "sha256:" + crypto.createHash("sha256").update(content).digest("hex"),
  };
  const release = { tag_name: "v7.6.7", assets: [asset] };
  const originalFetch = globalThis.fetch;
  const originalMkdtemp = fs.mkdtempSync;
  let directory, failMetadata = false, quitCalls = 0;
  fs.mkdtempSync = (...args) => { directory = originalMkdtemp(...args); return directory; };
  globalThis.fetch = async input => {
    if (String(input).startsWith("https://api.github.com/")) {
      if (failMetadata) throw new Error("metadata unavailable");
      return { ok: true, status: 200, json: async () => [release] };
    }
    return { ok: true, status: 200, body: new ReadableStream({
      start(controller) { controller.enqueue(new Uint8Array(content)); controller.close(); },
    }) };
  };
  try {
    const handlers = new Map();
    registerPanelUpdateHandlers({ handle: (name, fn) => handlers.set(name, fn) },
      { getVersion: () => "7.6.6", quit: () => { quitCalls++; } }, () => null);
    assert.equal((await handlers.get("panel-update:download")()).ok, true);
    assert.equal(fs.existsSync(path.join(directory, asset.name)), true);
    failMetadata = true;
    assert.equal((await handlers.get("panel-update:download")()).ok, false);
    assert.equal(fs.existsSync(directory), false, "old staging must be discarded");
    assert.match((await handlers.get("panel-update:install")()).error, /Baixe a atualização/);
    assert.equal(quitCalls, 0);
    failMetadata = false;
    assert.equal((await handlers.get("panel-update:check")()).downloaded, false);
  } finally {
    globalThis.fetch = originalFetch;
    fs.mkdtempSync = originalMkdtemp;
    if (directory) fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("cancel aborts the initial metadata request and releases the download lock", async () => {
  const originalFetch = globalThis.fetch;
  let observedSignal, calls = 0;
  globalThis.fetch = async (_url, options) => {
    calls++;
    observedSignal = options?.signal;
    assert.ok(observedSignal instanceof AbortSignal);
    return new Promise((resolve, reject) => {
      if (observedSignal.aborted) reject(observedSignal.reason);
      else observedSignal.addEventListener("abort", () => reject(observedSignal.reason), { once: true });
    });
  };
  try {
    const handlers = new Map();
    registerPanelUpdateHandlers({ handle: (name, fn) => handlers.set(name, fn) },
      { getVersion: () => "7.6.6" }, () => null);
    const pending = handlers.get("panel-update:download")();
    assert.equal(calls, 1);
    assert.equal((await handlers.get("panel-update:cancel")()).ok, true);
    assert.equal(observedSignal.aborted, true);
    const cancelled = await pending;
    assert.equal(cancelled.ok, false);
    assert.equal(cancelled.cancelled, true);
    globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => [] });
    assert.match((await handlers.get("panel-update:download")()).error, /Nenhuma versão/);
    assert.equal((await handlers.get("panel-update:check")()).downloading, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Windows: painel sem assinatura atualiza pelo SHA-256; painel assinado exige o mesmo certificado", { skip: process.platform !== "win32", timeout: 120_000 }, async () => {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "raul-updater-")));
  const setup = path.join(dir, "setup.exe");
  const marker = path.join(dir, "abriu.txt");
  try {
    // Executável de teste sem assinatura: só grava um arquivo ao lado dele.
    execFileSync("powershell.exe", ["-NoProfile", "-Command",
      "Add-Type -OutputType ConsoleApplication -OutputAssembly $env:OUT -TypeDefinition 'public class P { public static void Main() { System.IO.File.WriteAllText(System.IO.Path.Combine(System.AppDomain.CurrentDomain.BaseDirectory, \"abriu.txt\"), \"ok\"); } }'"],
    { env: { ...process.env, OUT: setup } });
    const bytes = fs.readFileSync(setup);
    const digest = crypto.createHash("sha256").update(bytes).digest("hex");
    const unsignedPanel = path.join(dir, "painel.exe");
    fs.copyFileSync(setup, unsignedPanel);

    await assert.rejects(launchVerifiedInstaller(setup, "0".repeat(64), bytes.length, unsignedPanel), /bloqueada/);
    // O node.exe oficial é assinado e faz o papel de um painel assinado.
    await assert.rejects(launchVerifiedInstaller(setup, digest, bytes.length, process.execPath), /bloqueada/);
    assert.equal(fs.existsSync(marker), false);

    await launchVerifiedInstaller(setup, digest, bytes.length, unsignedPanel);
    for (let i = 0; i < 50 && !fs.existsSync(marker); i += 1) await new Promise((resolve) => setTimeout(resolve, 200));
    assert.equal(fs.existsSync(marker), true, "o instalador verificado abre");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  }
});
