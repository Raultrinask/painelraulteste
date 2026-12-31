// Reabre o painel como administrador. O painel só fecha depois que a pessoa aceita a janela do Windows.
const { runElevated, isAdmin } = require("./_adminShell.cjs");

const quote = text => String(text).replace(/'/g, "''");

function restartScript(exe, pid) {
  const next = `Wait-Process -Id ${Number(pid)} -Timeout 60 -ErrorAction SilentlyContinue; Start-Process -FilePath '${quote(exe)}'`;
  return `Start-Process -FilePath (Join-Path $PSHOME 'powershell.exe') -WindowStyle Hidden -ArgumentList '-NoLogo -NoProfile -NonInteractive -EncodedCommand ${Buffer.from(next, "utf16le").toString("base64")}'`;
}

async function restartAsAdmin(app, deps = { runElevated, isAdmin }) {
  if (await deps.isAdmin()) return { ok: true, already: true };
  if (!app.isPackaged) return { ok: false, error: "Disponível só no painel instalado." };
  try { await deps.runElevated(restartScript(process.execPath, process.pid)); }
  catch (error) { return { ok: false, cancelled: Boolean(error?.cancelled), error: error.message }; }
  setTimeout(() => app.quit(), 300);
  return { ok: true };
}

module.exports = { restartAsAdmin, restartScript };
