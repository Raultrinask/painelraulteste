// ============================================================
// ATUALIZAÇÃO DO PAINEL — consulta as releases do GitHub,
// baixa o instalador, confere tamanho e SHA-256 e o executa.
// O renderer nunca escolhe a URL: tudo é relido do GitHub aqui.
// ============================================================

const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const execFile = require("node:util").promisify(require("node:child_process").execFile);
const { getPowerShellPath } = require("./_powershell.cjs");
const { pipeline } = require("node:stream/promises");
const { Readable, Transform } = require("node:stream");

const REPO = "Raultrinask/painelraulteste";
const API_URL = `https://api.github.com/repos/${REPO}/releases?per_page=8`;
const DOWNLOAD_PREFIX = `https://github.com/${REPO}/releases/download/`;
const INSTALLER_RE = /setup.*\.exe$/i;

let electron = null;
try {
  electron = require("electron");
} catch (_) {}

const state = {
  downloading: false,
  received: 0,
  total: 0,
  file: null,
  directory: null,
  size: null,
  digest: null,
  installing: false,
  version: null,
  controller: null,
};

function parseVersion(raw) {
  const m = String(raw || "").trim().replace(/^v/i, "").match(/^(\d+)\.(\d+)\.(\d+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

function compareVersions(a, b) {
  const va = parseVersion(a);
  const vb = parseVersion(b);
  if (!va || !vb) return 0;
  for (let i = 0; i < 3; i += 1) {
    if (va[i] !== vb[i]) return va[i] > vb[i] ? 1 : -1;
  }
  return 0;
}

function doFetch(url, options = {}) {
  const fetcher = electron?.net?.fetch ? electron.net.fetch.bind(electron.net) : globalThis.fetch;
  return fetcher(url, {
    ...options,
    headers: {
      "User-Agent": "Raul-Otimizacao-Updater",
      Accept: "application/vnd.github+json",
      ...(options.headers || {}),
    },
  });
}

function pickInstaller(release) {
  const assets = Array.isArray(release?.assets) ? release.assets : [];
  const asset = assets.find((a) => INSTALLER_RE.test(a?.name || ""));
  if (!asset) return null;
  const url = String(asset.browser_download_url || "");
  if (!url.startsWith(DOWNLOAD_PREFIX)) return null;
  const digest = typeof asset.digest === "string" && /^sha256:[a-f0-9]{64}$/i.test(asset.digest)
    ? asset.digest.slice(7).toLowerCase()
    : null;
  if (!digest || !Number.isSafeInteger(asset.size) || asset.size <= 0 || asset.size > 1024 ** 3) return null;
  return { name: asset.name, size: asset.size, url, sha256: digest };
}

function summarize(release) {
  const installer = pickInstaller(release);
  return {
    version: String(release.tag_name || "").replace(/^v/i, ""),
    name: release.name || release.tag_name,
    publishedAt: release.published_at || null,
    notes: String(release.body || "").slice(0, 20000),
    url: String(release.html_url || "").startsWith(`https://github.com/${REPO}/`) ? release.html_url : null,
    installer: installer ? { name: installer.name, size: installer.size, verified: Boolean(installer.sha256) } : null,
  };
}

async function fetchReleases(signal = null) {
  const timeout = AbortSignal.timeout(15_000);
  const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const res = await doFetch(API_URL, { signal: requestSignal });
  requestSignal.throwIfAborted();
  if (res.status === 403 || res.status === 429) {
    throw new Error("O GitHub limitou as consultas por agora. Tente de novo em alguns minutos.");
  }
  if (!res.ok) throw new Error(`O GitHub respondeu com erro ${res.status}.`);
  const list = await res.json();
  requestSignal.throwIfAborted();
  if (!Array.isArray(list)) throw new Error("Resposta inesperada do GitHub.");
  return list
    .filter((r) => r && !r.draft && !r.prerelease && parseVersion(r.tag_name))
    .sort((a, b) => compareVersions(b.tag_name, a.tag_name));
}

function currentVersion(app) {
  try {
    return app?.getVersion?.() || require("../../../package.json").version;
  } catch (_) {
    return "0.0.0";
  }
}

function sendProgress(getWin) {
  try {
    const win = typeof getWin === "function" ? getWin() : null;
    if (win && !win.isDestroyed()) {
      win.webContents.send("panel-update:progress", {
        received: state.received,
        total: state.total,
        downloading: state.downloading,
      });
    }
  } catch (_) {}
}

// Only discard a staging directory created by this process. Reset authorization
// first so that a failed retry cannot expose a stale installer to the renderer.
function discardDownload() {
  const directory = state.directory;
  state.directory = null;
  state.file = null;
  state.digest = null;
  state.size = null;
  state.version = null;
  state.received = 0;
  state.total = 0;
  if (directory) {
    try { fs.rmSync(directory, { recursive: true, force: true }); } catch (_) {}
  }
}

async function downloadLatest(app, getWin) {
  if (state.downloading || state.installing) {
    return { ok: false, error: "Uma atualização já está em andamento." };
  }

  state.downloading = true;
  state.controller = new AbortController();
  const signal = state.controller.signal;
  let out = null;
  try {
    discardDownload();
    sendProgress(getWin);
    const releases = await fetchReleases(signal);
    signal.throwIfAborted();
    const latest = releases[0];
    if (!latest) return { ok: false, error: "Nenhuma versão publicada foi encontrada." };
    const version = String(latest.tag_name).replace(/^v/i, "");
    if (compareVersions(version, currentVersion(app)) <= 0) {
      return { ok: false, error: "Você já está na versão mais recente." };
    }
    const installer = pickInstaller(latest);
    if (!installer) return { ok: false, error: "Esta versão não possui um instalador com SHA-256 válido publicado." };

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "raul-otimizacao-update-"));
    state.directory = dir;
    const safeName = installer.name.replace(/[^A-Za-z0-9._-]/g, "_");
    const target = path.join(dir, safeName);
    const partial = target + ".part";
    state.total = installer.size;
    sendProgress(getWin);

    const hash = crypto.createHash("sha256");
    const res = await doFetch(installer.url, {
      signal,
      headers: { Accept: "application/octet-stream" },
    });
    signal.throwIfAborted();
    if (!res.ok || !res.body) throw new Error("Falha no download (erro " + res.status + ").");
    out = fs.createWriteStream(partial, { flags: "wx", mode: 0o600 });
    let lastSent = 0;
    const meter = new Transform({
      transform(chunk, encoding, callback) {
        state.received += chunk.length;
        if (state.received > installer.size) return callback(new Error("Download excedeu o tamanho esperado."));
        hash.update(chunk);
        if (Date.now() - lastSent > 150) {
          lastSent = Date.now();
          sendProgress(getWin);
        }
        callback(null, chunk);
      },
    });
    await pipeline(Readable.fromWeb(res.body), meter, out, { signal });
    out = null;
    signal.throwIfAborted();
    if (state.received !== installer.size) {
      throw new Error("O arquivo baixado veio incompleto. Tente de novo.");
    }
    if (hash.digest("hex") !== installer.sha256) {
      throw new Error("A verificação de integridade (SHA-256) falhou. O arquivo foi descartado.");
    }
    fs.renameSync(partial, target);
    state.file = target;
    state.digest = installer.sha256;
    state.size = installer.size;
    state.version = version;
    return { ok: true, version, verified: true };
  } catch (err) {
    try { out?.destroy(); } catch (_) {}
    discardDownload();
    const aborted = signal.aborted;
    return { ok: false, cancelled: aborted, error: aborted ? "Download cancelado." : err?.message || "Falha no download." };
  } finally {
    state.downloading = false;
    state.controller = null;
    sendProgress(getWin);
  }
}

// Mantenha o arquivo aberto sem compartilhamento de escrita ou exclusão até
// o Windows criar o processo. Painel assinado só aceita instalador com o mesmo
// certificado.
async function launchVerifiedInstaller(file, digest, size, panelExe = process.execPath) {
  const shell = getPowerShellPath();
  if (process.platform !== "win32" || !path.isAbsolute(shell)) {
    throw new Error("Não foi possível validar a assinatura do instalador no Windows.");
  }
  const script = `
    $ErrorActionPreference = 'Stop'
    $file = $env:RAUL_UPDATE_FILE
    $item = Get-Item -LiteralPath $file -Force
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Arquivo inválido' }
    for ($node = $item.Directory; $null -ne $node; $node = $node.Parent) {
      if ($node.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Pasta inválida' }
    }
    $stream = [IO.File]::Open($file, 'Open', 'Read', 'Read')
    try {
      if ($stream.Length -ne [long]$env:RAUL_UPDATE_SIZE -or
          (Get-FileHash -InputStream $stream -Algorithm SHA256).Hash -ne $env:RAUL_UPDATE_HASH) {
        throw 'Integridade inválida'
      }
      $panel = Get-AuthenticodeSignature -LiteralPath $env:RAUL_UPDATE_APP
      $setup = Get-AuthenticodeSignature -LiteralPath $file
      if ($panel.Status -ne 'Valid' -or $setup.Status -ne 'Valid' -or
          !$panel.SignerCertificate -or !$setup.SignerCertificate -or
          $panel.SignerCertificate.GetRawCertDataString() -ne $setup.SignerCertificate.GetRawCertDataString()) {
        throw 'Assinatura inválida'
      }
      $process = Start-Process -FilePath $file -WorkingDirectory $env:SystemRoot -PassThru
      if (!$process) { throw 'Falha ao iniciar' }
      Write-Output 'STARTED'
    } finally { $stream.Dispose() }
  `;
  const { stdout } = await execFile(shell, ["-NoProfile", "-NonInteractive", "-Command", script], {
    windowsHide: true, timeout: 90000, cwd: path.dirname(shell),
    env: { ...process.env, PSModulePath: path.join(path.dirname(shell), "Modules"),
      RAUL_UPDATE_APP: panelExe, RAUL_UPDATE_FILE: file,
      RAUL_UPDATE_HASH: digest, RAUL_UPDATE_SIZE: String(size) },
  }).catch(() => { throw new Error("Instalação bloqueada. Verifique a integridade e a assinatura digital do painel e do instalador."); });
  if (stdout.trim() !== "STARTED") throw new Error("O Windows não confirmou a instalação.");
}

async function signedPanel(app) {
  if (!app.isPackaged || process.platform !== "win32") return false;
  try {
    const { stdout } = await execFile(getPowerShellPath(), ["-NoProfile", "-NonInteractive", "-Command",
      "(Get-AuthenticodeSignature -LiteralPath $env:RAUL_PANEL_EXE -ErrorAction Stop).Status.ToString()"],
      { windowsHide: true, timeout: 10000, env: { ...process.env, RAUL_PANEL_EXE: process.execPath } });
    return stdout.trim() === "Valid";
  } catch { return false; }
}

function registerPanelUpdateHandlers(ipcMain, app, getWin) {
  ipcMain.handle("panel-update:check", async () => {
    const current = currentVersion(app);
    try {
      const releases = await fetchReleases();
      const latest = releases[0] ? summarize(releases[0]) : null;
      const currentRelease = releases.find((r) => compareVersions(r.tag_name, current) === 0);
      return {
        ok: true,
        current,
        latest,
        manualOnly: Boolean(latest && !(await signedPanel(app))),
        updateAvailable: Boolean(latest && compareVersions(latest.version, current) > 0 && latest.installer),
        updateBlocked: Boolean(latest && compareVersions(latest.version, current) > 0 && !latest.installer),
        currentNotes: currentRelease ? String(currentRelease.body || "").slice(0, 20000) : null,
        history: releases.slice(0, 6).map(summarize),
        downloaded: Boolean(state.file && state.version === latest?.version && fs.existsSync(state.file)),
        downloading: state.downloading,
        received: state.received,
        total: state.total,
      };
    } catch (err) {
      return { ok: false, current, error: err?.message || "Não foi possível consultar o GitHub." };
    }
  });

  ipcMain.handle("panel-update:download", async () => {
    try {
      return await downloadLatest(app, getWin);
    } catch (err) {
      return { ok: false, error: err?.message || "Falha no download." };
    }
  });

  ipcMain.handle("panel-update:cancel", async () => {
    try { state.controller?.abort(); } catch (_) {}
    return { ok: true };
  });

  ipcMain.handle("panel-update:install", async () => {
    const file = state.file;
    if (state.downloading || state.installing || !file || !state.digest || !fs.existsSync(file)) {
      return { ok: false, error: "Baixe a atualização antes de instalar." };
    }
    state.installing = true;
    let launched = false;
    try {
      const stat = fs.lstatSync(file);
      if (!stat.isFile() || stat.isSymbolicLink() || !Number.isSafeInteger(state.size) ||
          stat.size !== state.size || compareVersions(state.version, currentVersion(app)) <= 0) {
        throw new Error("Integridade do instalador comprometida ou versão inválida. Baixe novamente.");
      }
      const hash = crypto.createHash("sha256");
      let verifiedBytes = 0;
      for await (const chunk of fs.createReadStream(file)) {
        verifiedBytes += chunk.length;
        if (verifiedBytes > state.size) throw new Error("Integridade do instalador comprometida. Baixe novamente.");
        hash.update(chunk);
      }
      if (verifiedBytes !== state.size || hash.digest("hex") !== state.digest) {
        throw new Error("Integridade do instalador comprometida. Baixe novamente.");
      }
      await launchVerifiedInstaller(file, state.digest, state.size);
      launched = true;
      // Consume the verified installer before reporting success, preventing a
      // second IPC launch during the interval before the application closes.
      state.file = null;
      state.digest = null;
      state.size = null;
      setTimeout(() => {
        try { app?.quit?.(); } catch (_) {}
        finally { state.installing = false; }
      }, 600);
      return { ok: true };
    } catch (err) {
      discardDownload();
      return { ok: false, error: err?.message || "Não foi possível abrir o instalador." };
    } finally {
      if (!launched) state.installing = false;
    }
  });
}

module.exports = { launchVerifiedInstaller, registerPanelUpdateHandlers, compareVersions, pickInstaller };
