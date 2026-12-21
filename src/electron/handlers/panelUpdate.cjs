// ============================================================
// ATUALIZAÇÃO DO PAINEL — consulta as releases do GitHub,
// baixa o instalador, confere tamanho e SHA-256 e o executa.
// O renderer nunca escolhe a URL: tudo é relido do GitHub aqui.
// ============================================================

const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { spawn } = require("child_process");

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
  return { name: asset.name, size: Number(asset.size) || 0, url, sha256: digest };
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

async function fetchReleases() {
  const res = await doFetch(API_URL);
  if (res.status === 403 || res.status === 429) {
    throw new Error("O GitHub limitou as consultas por agora. Tente de novo em alguns minutos.");
  }
  if (!res.ok) throw new Error(`O GitHub respondeu com erro ${res.status}.`);
  const list = await res.json();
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

function updateDir() {
  return path.join(os.tmpdir(), "raul-otimizacao-update");
}

async function downloadLatest(app, getWin) {
  if (state.downloading) return { ok: false, error: "Um download já está em andamento." };

  const releases = await fetchReleases();
  const latest = releases[0];
  if (!latest) return { ok: false, error: "Nenhuma versão publicada foi encontrada." };
  const version = String(latest.tag_name).replace(/^v/i, "");
  if (compareVersions(version, currentVersion(app)) <= 0) {
    return { ok: false, error: "Você já está na versão mais recente." };
  }
  const installer = pickInstaller(latest);
  if (!installer) return { ok: false, error: "Esta versão não tem instalador .exe publicado." };

  fs.mkdirSync(updateDir(), { recursive: true });
  const safeName = installer.name.replace(/[^A-Za-z0-9._-]/g, "_");
  const target = path.join(updateDir(), safeName);
  const partial = `${target}.part`;

  state.downloading = true;
  state.received = 0;
  state.total = installer.size;
  state.file = null;
  state.version = version;
  state.controller = new AbortController();
  sendProgress(getWin);

  const hash = crypto.createHash("sha256");
  let out = null;
  try {
    const res = await doFetch(installer.url, {
      signal: state.controller.signal,
      headers: { Accept: "application/octet-stream" },
    });
    if (!res.ok || !res.body) throw new Error(`Falha no download (erro ${res.status}).`);

    out = fs.createWriteStream(partial);
    const reader = res.body.getReader();
    let lastSent = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = Buffer.from(value);
      hash.update(chunk);
      state.received += chunk.length;
      if (!out.write(chunk)) await new Promise((r) => out.once("drain", r));
      const now = Date.now();
      if (now - lastSent > 150) {
        lastSent = now;
        sendProgress(getWin);
      }
    }
    await new Promise((resolve, reject) => out.end((err) => (err ? reject(err) : resolve())));
    out = null;

    if (installer.size && state.received !== installer.size) {
      throw new Error("O arquivo baixado veio incompleto. Tente de novo.");
    }
    const digest = hash.digest("hex");
    if (installer.sha256 && digest !== installer.sha256) {
      throw new Error("A verificação de integridade (SHA-256) falhou. O arquivo foi descartado.");
    }

    try { fs.rmSync(target, { force: true }); } catch (_) {}
    fs.renameSync(partial, target);
    state.file = target;
    return { ok: true, version, verified: Boolean(installer.sha256) };
  } catch (err) {
    try { out?.destroy(); } catch (_) {}
    try { fs.rmSync(partial, { force: true }); } catch (_) {}
    const aborted = err?.name === "AbortError" || state.controller?.signal?.aborted;
    return { ok: false, cancelled: aborted, error: aborted ? "Download cancelado." : err?.message || "Falha no download." };
  } finally {
    state.downloading = false;
    state.controller = null;
    sendProgress(getWin);
  }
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
        updateAvailable: Boolean(latest && compareVersions(latest.version, current) > 0 && latest.installer),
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
    if (!file || !fs.existsSync(file) || path.dirname(file) !== updateDir()) {
      return { ok: false, error: "Baixe a atualização antes de instalar." };
    }
    try {
      const child = spawn(file, [], { detached: true, stdio: "ignore", windowsHide: false });
      child.unref();
      setTimeout(() => {
        try { app?.quit?.(); } catch (_) {}
      }, 600);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err?.message || "Não foi possível abrir o instalador." };
    }
  });
}

module.exports = { registerPanelUpdateHandlers, compareVersions, pickInstaller };
