const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { getPowerShellPath } = require("../src/electron/handlers/_powershell.cjs");
const { createManager } = require("../src/electron/handlers/powerManager.cjs");

const raul = "10101010-0000-4000-8000-000000000001";
const second = "10101010-0000-4000-8000-000000000002";
const balanced = "381b4222-f694-41f0-9685-ff5bb260df2e";

function fixture(active, { empty = false, refuse = false } = {}) {
  const schemes = new Map([[balanced, "Equilibrado (recomendado)"]]);
  if (!empty) {
    schemes.set(raul, "RAUL OTIMIZACAO");
    schemes.set(second, "RAUL OTIMIZAÇÃO");
  }
  const calls = [];
  const manager = createManager(async (op, guid, arg) => {
    calls.push(op);
    if (op === "/list") return [...schemes].map(([id, name]) => "GUID: " + id + " (" + name + ")").join("\r\n");
    if (op === "/getactivescheme") return "Ativo: " + active.toUpperCase();
    if (op === "/duplicatescheme") schemes.set(arg,"Alto desempenho");
    if (op === "/changename") schemes.set(guid, arg);
    if (op === "/setactive" && !refuse) active = guid;
  });
  return { manager, calls };
}

test("reconhece o segundo plano RAUL ativo mesmo sem asterisco em /list", async () => {
  const {manager,calls} = fixture(second);
  assert.equal((await manager.activateRaul()).guid,second);
  assert(!calls.includes("/duplicatescheme"));
  assert(!calls.includes("/setactive"));
  assert.equal((await manager.setPlan(balanced)).guid, balanced);
  assert.equal((await manager.setPlan("inválido")).ok,false);
});

test("reutiliza o plano existente, cria apenas se necessário e confirma pelo GUID", async () => {
  const existing = fixture(balanced);
  assert.equal((await existing.manager.activateRaul()).guid,raul);
  assert(!existing.calls.includes("/duplicatescheme"));
  const fresh = fixture(balanced,{empty:true});
  const res = await fresh.manager.activateRaul();
  assert.equal(res.ok,true);
  assert.equal((await fresh.manager.activateRaul()).guid,res.guid);
  assert.equal(fresh.calls.filter(c=>c==="/duplicatescheme").length,1);
});

test("falha se powercfg retornar sucesso mas o Windows mantiver o plano anterior", async () => {
  const { manager } = fixture(balanced,{refuse:true});
  const result = await manager.activateRaul();
  assert.equal(result.ok,false);
  assert.match(result.error,/Equilibrado/);
});

function ps(script) {
  return execFileSync(getPowerShellPath(), ["-NoProfile","-NonInteractive","-ExecutionPolicy","Bypass","-Command",script],
    { cwd: require("path").resolve(__dirname,".."), windowsHide:true, timeout:15000, encoding:"utf8" }).trim();
}

test("DISM lê ReservedStorageState, verifica a troca e rejeita conflito e estado divergente", {skip:process.platform!=="win32"}, () => {
  const result = ps(String.raw`
    . .\resources\scripts\reserved-storage.ps1
    $script:state = 'Enabled'
    $script:behavior = 'normal'
    function Get-WindowsReservedStorageState { [pscustomobject]@{ReservedStorageState=$script:state} }
    function dism.exe {
      $global:LASTEXITCODE = 0
      if ($script:behavior -eq 'blocked') { $global:LASTEXITCODE = 5; return "Reserved storage is in use" }
      if ($script:behavior -eq 'ignore') { return }
      if ($args -contains '/State:Disabled') { $script:state = 'Disabled' }
      if ($args -contains '/State:Enabled') { $script:state = 'Enabled' }
    }
    if ((Get-Command dism.exe).CommandType -ne 'Function') { throw 'Missing mock' }
    (Invoke-ReserveChange status).enabled
    (Invoke-ReserveChange disable).enabled
    (Invoke-ReserveChange enable).enabled
    foreach ($behavior in @('blocked','ignore')) {
      try { Invoke-ReserveChange disable | Out-Null; 'incorrect' } catch { 'rejected' }
    }
  `);
  assert.deepEqual(result.split(/\s+/),["True","False","True","rejected","rejected"]);
});

test("preferência de GPU preserva outras opções gráficas e pode voltar ao padrão", {skip:process.platform!=="win32"}, () => {
  const result = ps(String.raw`
    . .\resources\scripts\gpu-settings.ps1
    $value = Merge-Preference 'AutoHDREnable=1;GpuPreference=1;VRROptimizeEnable=0;' performance
    Get-Preference $value
    Merge-Preference $value system
    Get-Preference (Merge-Preference '' saving)
  `);
  assert.deepEqual(result.split(/\r?\n/),["performance","AutoHDREnable=1;VRROptimizeEnable=0;","saving"]);
});
