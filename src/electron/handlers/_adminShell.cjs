// Comandos que mudam o Windows. A permissão é verificada antes de executar, e não pelo texto do erro,
// porque o texto muda com o idioma e com a versão do Windows ("requer elevação", "exige elevação"...).
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { promisify } = require("node:util");
const { execFile } = require("node:child_process");
const { getPowerShellPath } = require("./_powershell.cjs");

const run = promisify(execFile);
// Tempo para a pessoa ler e responder à janela de permissão do Windows.
const CONSENT_MS = 120_000;
const CANCELLED = 223;
const BLOCKED = 224;

class ShellError extends Error {
  constructor(message, extra = {}) { super(message); Object.assign(this, extra); }
}

const encode = script => Buffer.from(script, "utf16le").toString("base64");
const quote = text => String(text).replace(/'/g, "''");

// O resultado volta em JSON UTF-8, então acentos não quebram e o erro nunca carrega o código do script.
function wrap(script, deliver) {
  return `
    $ErrorActionPreference = 'Stop'
    $ProgressPreference = 'SilentlyContinue'
    $utf8 = [Text.UTF8Encoding]::new($false)
    try { [Console]::OutputEncoding = $utf8 } catch {}
    try {
      $value = & {
        ${script}
      }
      $response = @{ ok = $true; data = [string](@($value) -join [string][char]10) }
    } catch {
      $response = @{ ok = $false; data = [string]$_.Exception.Message }
    }
    $bytes = $utf8.GetBytes(($response | ConvertTo-Json -Compress))
    ${deliver}
  `;
}

function read(text) {
  let result;
  try { result = JSON.parse(text); }
  catch { throw new ShellError("O Windows não confirmou o resultado. Confira o estado antes de repetir."); }
  if (!result?.ok) throw new ShellError(String(result?.data || "O Windows recusou o comando.").trim());
  return String(result.data || "").trim();
}

const args = script => ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encode(script)];

/** Executa com a permissão que o painel já tem. */
async function runScript(script, { timeoutMs = 30_000 } = {}) {
  let stdout;
  try {
    ({ stdout } = await run(getPowerShellPath(),
      args(wrap(script, "[Console]::OpenStandardOutput().Write(($b=[Text.Encoding]::ASCII.GetBytes([Convert]::ToBase64String($bytes))), 0, $b.Length)")),
      { windowsHide: true, timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 }));
  } catch (error) {
    throw new ShellError(error?.killed ? "O Windows demorou demais para responder. Tente de novo." : "O Windows não conseguiu executar o comando.");
  }
  return read(Buffer.from(String(stdout).trim(), "base64").toString("utf8"));
}

/** Abre a janela de permissão do Windows. O código vai em memória, sem script temporário no disco. */
async function runElevated(script, { timeoutMs = 30_000 } = {}) {
  const exe = getPowerShellPath();
  if (!path.isAbsolute(exe)) throw new ShellError("Windows PowerShell indisponível.");
  const output = path.join(os.tmpdir(), "raul-" + crypto.randomUUID() + ".json");
  const inner = wrap(`if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'O Windows não deu a permissão de administrador, e nada foi alterado.' }
    ${script}`, `
    $stream = [IO.File]::Open('${quote(output)}', 'CreateNew', 'Write', 'None')
    try { $stream.Write($bytes, 0, $bytes.Length) } finally { $stream.Dispose() }`);
  const launcher = `
    $info = New-Object Diagnostics.ProcessStartInfo
    $info.FileName = '${quote(exe)}'
    $info.Arguments = '-NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand ${encode(inner)}'
    $info.Verb = 'runas'
    $info.UseShellExecute = $true
    $info.WindowStyle = 'Hidden'
    try { $child = [Diagnostics.Process]::Start($info) } catch {
      $cause = $_.Exception
      while ($cause.InnerException) { $cause = $cause.InnerException }
      if ($cause.NativeErrorCode -eq 1223) { exit ${CANCELLED} }
      exit ${BLOCKED}
    }
    $child.WaitForExit()
    exit 0
  `;
  try {
    try {
      await run(exe, ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", launcher], { windowsHide: true, timeout: timeoutMs + CONSENT_MS });
    } catch (error) {
      if (error?.code === CANCELLED) throw new ShellError("Você não deu a permissão de administrador, e nada foi alterado. Tente de novo e clique em Sim.", { needsAdmin: true, cancelled: true });
      if (error?.killed) throw new ShellError("O Windows demorou demais para responder. Confira o estado antes de repetir.");
      throw new ShellError("O Windows não abriu o pedido de permissão. Feche o painel e escolha “Executar como administrador” no atalho.", { needsAdmin: true });
    }
    let text = "";
    try { text = fs.readFileSync(output, "utf8"); } catch (_) {}
    return read(text);
  } finally {
    try { fs.unlinkSync(output); } catch (_) {}
  }
}

const isAdmin = () => require("./_runner.cjs").checkIsAdmin();

/** Executa como administrador e só pede a permissão quando o painel ainda não a tem. */
async function runAsAdmin(script, options) {
  return (await isAdmin()) ? runScript(script, options) : runElevated(script, options);
}

module.exports = { runScript, runElevated, runAsAdmin, isAdmin, ShellError };
