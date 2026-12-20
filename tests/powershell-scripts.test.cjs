const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const SCRIPTS_DIR = path.join(__dirname, "../resources/scripts");

test("todos os scripts PowerShell em resources/scripts possuem BOM UTF-8, OutputEncoding e AST válido", () => {
  const files = fs.readdirSync(SCRIPTS_DIR).filter((f) => f.endsWith(".ps1"));
  assert.ok(files.length >= 17, `Esperados >= 17 scripts .ps1, encontrados ${files.length}`);

  for (const file of files) {
    const fullPath = path.join(SCRIPTS_DIR, file);
    const rawBuf = fs.readFileSync(fullPath);
    assert.equal(
      rawBuf[0] === 0xef && rawBuf[1] === 0xbb && rawBuf[2] === 0xbf,
      true,
      `${file} deve iniciar com BOM UTF-8`
    );
    const text = rawBuf.toString("utf8");
    assert.ok(text.includes("OutputEncoding"), `${file} deve configurar [Console]::OutputEncoding`);
  }

  const psCheck = `
    $files = Get-ChildItem -Path '${SCRIPTS_DIR.replace(/'/g, "''")}' -Filter *.ps1
    foreach ($f in $files) {
      $errors = $null
      [System.Management.Automation.Language.Parser]::ParseFile($f.FullName, [ref]$null, [ref]$errors) | Out-Null
      if ($errors -and $errors.Count -gt 0) {
        Write-Error "Syntax error in $($f.Name): $($errors[0].Message)"
        exit 1
      }
    }
  `;
  execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", psCheck], {
    encoding: "utf8",
    windowsHide: true,
    timeout: 20000,
  });
});

test("invariantes Zero-Placebo e segurança nos scripts PowerShell", () => {
  const optPs1 = fs.readFileSync(path.join(SCRIPTS_DIR, "optimize.ps1"), "utf8");
  const statusPs1 = fs.readFileSync(path.join(SCRIPTS_DIR, "optimization-status.ps1"), "utf8");
  const memoryPs1 = fs.readFileSync(path.join(SCRIPTS_DIR, "memory-standbylist.ps1"), "utf8");
  const cleanupPs1 = fs.readFileSync(path.join(SCRIPTS_DIR, "cleanup.ps1"), "utf8");

  for (const placebo of [
    "timer_resolution",
    "process_priority_gaming",
    "disable_cortana",
    "tcp_no_delay",
    "disable_network_throttling",
    "disable_printer_discovery",
  ]) {
    assert.equal(optPs1.includes(placebo), false, `optimize.ps1 não deve conter placebo ${placebo}`);
    assert.equal(statusPs1.includes(placebo), false, `optimization-status.ps1 não deve conter placebo ${placebo}`);
  }

  assert.equal(memoryPs1.includes("Register-ScheduledTask"), false, "memory-standbylist.ps1 não deve agendar tarefa periódica");
  assert.equal(cleanupPs1.includes("cmd.exe /c"), false, "cleanup.ps1 não deve invocar cmd.exe /c");
  assert.equal(/winrm_old|AutoRecover|Prefetch/i.test(cleanupPs1), false, "cleanup.ps1 não deve remover caminhos protegidos");
  assert.ok(statusPs1.includes("$LASTEXITCODE -ne 0"), "optimization-status.ps1 deve verificar $LASTEXITCODE ao executar bcdedit.exe");
});

test("Block 4: rollback, preservação de tipos, proteção contra junctions e serviços críticos nos scripts PS", () => {
  const optPs1 = fs.readFileSync(path.join(SCRIPTS_DIR, "optimize.ps1"), "utf8");
  const cleanupPs1 = fs.readFileSync(path.join(SCRIPTS_DIR, "cleanup.ps1"), "utf8");
  const regActionPs1 = fs.readFileSync(path.join(SCRIPTS_DIR, "registry-action.ps1"), "utf8");
  const servicesPs1 = fs.readFileSync(path.join(SCRIPTS_DIR, "services.ps1"), "utf8");

  // 1. optimize.ps1: tipos de registro + snapshot em wsearch e NIC
  for (const kind of ["ExpandString", "QWord", "MultiString", "Binary"]) {
    assert.ok(optPs1.includes(kind), `optimize.ps1 deve suportar tipo ${kind}`);
  }
  const wsearchSection = optPs1.slice(optPs1.indexOf('"disable_wsearch" {'), optPs1.indexOf('"optimize_keyboard_response" {'));
  assert.ok(wsearchSection.includes("Load-TweakSnapshot"), "disable_wsearch revert deve ler Load-TweakSnapshot");
  const nicSection = optPs1.slice(optPs1.indexOf('"disable_nic_interrupt_moderation" {'), optPs1.indexOf('"disable_wu_p2p" {'));
  assert.ok(nicSection.includes("Save-TweakSnapshot") && nicSection.includes("Load-TweakSnapshot"), "tweaks NIC devem usar snapshots");

  // 2. cleanup.ps1: BFS seguro sem -Directory -Recurse e verificação de ExitCode do DISM
  assert.equal(/Get-ChildItem[^\r\n]*-Directory\s+-Recurse/.test(cleanupPs1), false, "cleanup.ps1 não deve usar -Directory -Recurse em diretórios");
  assert.ok(cleanupPs1.includes("Get-SafeTreeDirs"), "cleanup.ps1 deve usar Get-SafeTreeDirs");
  assert.ok(cleanupPs1.includes("$p.ExitCode -ne 0"), "cleanup.ps1 deve verificar ExitCode do DISM");

  // 3. registry-action.ps1: validação compatível com caracteres legítimos e preservação de ExpandString
  assert.equal(regActionPs1.includes("^[A-Za-z0-9 ._()-]{1,128}$"), false);
  assert.ok(regActionPs1.includes("valueKind") && regActionPs1.includes("ExpandString"));

  // 4. services.ps1: rejeita serviço crítico RpcSs antes mesmo de exigir elevação ou mutar sistema
  assert.ok(servicesPs1.includes("$criticalDenylist"), "services.ps1 deve possuir denylist de serviços críticos");
  let exitCode = 0;
  try {
    execFileSync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path.join(SCRIPTS_DIR, "services.ps1"), "-ServiceId", "RpcSs", "-State", "disabled"],
      { encoding: "utf8", windowsHide: true, timeout: 10000 }
    );
  } catch (err) {
    exitCode = err.status;
  }
  assert.equal(exitCode, 1, "services.ps1 deve rejeitar RpcSs com código 1");

  // 5. registry-action.ps1: aceita '+' e '&' na validação e rejeita '\'
  let escapedErr = false;
  try {
    execFileSync(
      "powershell.exe",
      [
        "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
        "-File", path.join(SCRIPTS_DIR, "registry-action.ps1"),
        "-Action", "ReadStartup",
        "-RegistryPath", "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run",
        "-ValueName", "Bad\\Name",
      ],
      { encoding: "utf8", windowsHide: true, timeout: 10000, stdio: "pipe" }
    );
  } catch (_) {
    escapedErr = true;
  }
  assert.equal(escapedErr, true, "registry-action.ps1 deve rejeitar backslash no ValueName");

  const readOkRaw = execFileSync(
    "powershell.exe",
    [
      "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
      "-File", path.join(SCRIPTS_DIR, "registry-action.ps1"),
      "-Action", "ReadStartup",
      "-RegistryPath", "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run",
      "-ValueName", "Raul+Test&App_NãoExiste",
    ],
    { encoding: "utf8", windowsHide: true, timeout: 10000 }
  );
  const parsedRead = JSON.parse(readOkRaw.trim());
  assert.equal(parsedRead.ok, true);
  assert.equal(parsedRead.exists, false);
});

test("Block 5: Standby PerfCounter, SSD RAID/fsutil e checagens completas de status", () => {
  const memoryPs1 = fs.readFileSync(path.join(SCRIPTS_DIR, "memory-standbylist.ps1"), "utf8");
  const ssdPs1 = fs.readFileSync(path.join(SCRIPTS_DIR, "ssd.ps1"), "utf8");
  const statusPs1 = fs.readFileSync(path.join(SCRIPTS_DIR, "optimization-status.ps1"), "utf8");

  assert.equal(memoryPs1.includes("Register-ScheduledTask"), false, "memory-standbylist.ps1 não deve agendar tarefa");
  assert.ok(memoryPs1.includes("Win32_PerfFormattedData_PerfOS_Memory"), "memory-standbylist.ps1 deve medir Standby List via PerfCounter");
  assert.ok(memoryPs1.includes("StandbyCacheNormalPriorityBytes"), "memory-standbylist.ps1 deve somar cache standby real");

  assert.ok(ssdPs1.includes("'RAID'"), "ssd.ps1 deve contemplar barramento RAID para SSDs em controlador VMD/RST");
  assert.ok(ssdPs1.includes("$fsutilFailed"), "ssd.ps1 deve propagar falha de fsutil com exit 1");

  for (const needle of [
    "DisableAIDataAnalysis",
    "DisableCocreator",
    "ToggleKeys",
    "Keyboard Response",
    "AllowCrossDeviceClipboard",
    "TcpDelAckTicks",
    "Test-PowerCfgZero",
    "GatherNetworkInfo",
    "MapsUpdateTask",
  ]) {
    assert.ok(statusPs1.includes(needle), `optimization-status.ps1 deve verificar ${needle}`);
  }
});
