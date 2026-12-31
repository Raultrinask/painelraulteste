// SFC, DISM, CHKDSK, desfragmentação e MRT: todos exigem administrador.
const MINUTE = 60_000;
const TOOLS = {
  dism: { bin: "Dism.exe", params: () => ["/Online", "/Cleanup-Image", "/RestoreHealth"], timeout: 45 * MINUTE, ok: [0, 3010], label: "DISM — Restauração de imagem do Windows" },
  // O sfc.exe escreve em UTF-16, diferente dos outros.
  sfc: { bin: "sfc.exe", params: () => ["/scannow"], timeout: 45 * MINUTE, unicode: true, label: "SFC — Verificador de arquivos do sistema" },
  chkdsk: { bin: "chkdsk.exe", params: drive => [drive, "/scan"], timeout: 15 * MINUTE, drive: true, label: "CHKDSK — Verificação online do disco" },
  defrag: { bin: "defrag.exe", params: drive => [drive, "/O"], timeout: 45 * MINUTE, drive: true, label: "Desfragmentação e otimização do disco" },
  mrt: { bin: "mrt.exe", params: () => ["/Q", "/F:Y"], timeout: 60 * MINUTE, window: true, label: "MRT — Ferramenta de Remoção de Software Mal-intencionado (Microsoft)" },
};

// Tira as linhas de porcentagem, que se repetem centenas de vezes.
function readable(text) {
  return String(text || "").replace(/\0/g, "").split(/[\r\n]+/).map(line => line.trim())
    .filter(line => line && !/\d+([.,]\d+)?\s?%/.test(line)).slice(-60).join("\n");
}

function repairScript(cfg, drive) {
  const list = cfg.params(drive).map(p => `'${p}'`).join(",");
  return `
    $ErrorActionPreference = 'Continue'
    $exe = Join-Path $env:SystemRoot 'System32\\${cfg.bin}'
    $params = @(${list})
    if (-not (Test-Path -LiteralPath $exe)) { throw 'Esta ferramenta não está instalada neste Windows.' }
    ${cfg.window ? `$p = Start-Process -FilePath $exe -ArgumentList $params -Wait -PassThru
    $code = $p.ExitCode
    $text = ''` : `${cfg.unicode ? "try { [Console]::OutputEncoding = [Text.Encoding]::Unicode } catch {}" : ""}
    $text = (& $exe @params 2>&1 | Out-String)
    $code = $LASTEXITCODE
    try { [Console]::OutputEncoding = $utf8 } catch {}`}
    @{ code = $code; text = $text } | ConvertTo-Json -Compress
  `;
}

async function runRepair({ tool, drive = "C:" } = {}, { runAsAdmin }) {
  const id = String(tool || "").toLowerCase();
  const cfg = Object.hasOwn(TOOLS, id) ? TOOLS[id] : null;
  if (!cfg) return { ok: false, error: `Ferramenta de reparo inválida: ${id}` };
  const letter = String(drive).trim().toUpperCase().replace(/\\+$/, "");
  if (cfg.drive && !/^[A-Z]:$/.test(letter)) return { ok: false, error: "Unidade inválida. Informe uma letra de unidade, como C:." };
  try {
    const { code, text } = JSON.parse(await runAsAdmin(repairScript(cfg, letter), { timeoutMs: cfg.timeout }));
    const output = readable(text);
    if (!(cfg.ok || [0]).includes(code)) return { ok: false, tool: cfg.label, error: `A ferramenta terminou com o código ${code}. Veja a saída do comando.`, output };
    return { ok: true, tool: cfg.label, output };
  } catch (error) {
    return { ok: false, tool: cfg.label, needsAdmin: Boolean(error?.needsAdmin), error: error?.message || String(error) };
  }
}

module.exports = { runRepair, repairScript, readable, TOOLS };
