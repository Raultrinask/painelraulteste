const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { registerRegistryHandlers, validateStartupIssue } = require("../src/electron/handlers/registry.cjs");

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "raul-registry-test-"));
  const handlers = new Map();
  const ipcMain = { handle: (channel, handler) => handlers.set(channel, handler) };
  const scriptPath = (name) => path.join(__dirname, "..", "resources", "scripts", name);

  try {
    registerRegistryHandlers(ipcMain, scriptPath);

    // 1. Valida contrato de validateStartupIssue sem escrever no Registro do Windows
    assert.equal(validateStartupIssue(null), false);
    assert.equal(
      validateStartupIssue({
        category: "startup",
        action: "disable-startup",
        fixable: true,
        registryPath: "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run",
        valueName: "TestApp",
        valueData: "C:\\Program Files\\TestApp\\app.exe",
      }),
      true
    );
    assert.equal(
      validateStartupIssue({
        category: "registry",
        action: "disable-startup",
        fixable: true,
      }),
      false
    );

    // 2. Rejeita restauração fora de escopo / traversal sem tocar o sistema
    const restore = handlers.get("registry:restore");
    assert.ok(restore, "registry:restore deve estar registrado");
    const badRestore = await restore({}, { backupFile: path.join(tmpDir, "nao-existe.reg") });
    assert.equal(badRestore.ok, false, "Restauração de arquivo inexistente ou fora do diretório deve falhar");

    const traversalRestore = await restore({}, { backupFile: "../../Windows/win.ini" });
    assert.equal(traversalRestore.ok, false, "Traversal em backupFile deve ser rejeitado");

    // 3. Confirma que registry-action.ps1 parseia limpo e usa o cofre isolado DisabledStartup
    const psAction = fs.readFileSync(scriptPath("registry-action.ps1"), "utf8");
    assert.ok(psAction.includes("RaulOtimizacao\\DisabledStartup"), "Deve armazenar itens desativados em DisabledStartup");
    execFileSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "$err=$null; [System.Management.Automation.Language.Parser]::ParseFile((Resolve-Path './resources/scripts/registry-action.ps1'), [ref]$null, [ref]$err) | Out-Null; if ($err -and $err.Count -gt 0) { exit 1 }",
      ],
      { encoding: "utf8", windowsHide: true }
    );

    console.log("registry roundtrip/isolation test: OK");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
