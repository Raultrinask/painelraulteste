// ============================================================
// RAUL OTIMIZAÇÃO — NETWORK OPTIMIZER ENGINE (ZERO-PLACEBO)
// networkOptimizer.cjs — Tuning real e reversível de TCP Global,
// propriedades avançadas reais de NIC, MTU por interface e QoS DSCP.
// ============================================================

const { execFile } = require("child_process");
const util = require("util");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { getPowerShellPath, runElevatedNetworkScript } = require("./_powershell.cjs");

const execFileAsync = util.promisify(execFile);

const { checkEntitlement } = require("./entitlements.cjs");

const QOS_EXE_REGEX = /^[a-zA-Z0-9._-]{1,64}\.exe$/i;
const SAFE_KEYWORD_REGEX = /^[a-zA-Z0-9_*.-]{1,64}$/;
const SAFE_REG_VALUE_REGEX = /^[a-zA-Z0-9_.-]{1,32}$/;

const VALID_TCP_AUTOTUNING = new Set(["disabled", "highlyrestricted", "restricted", "normal", "experimental", "default"]);
const VALID_TCP_ECN = new Set(["disabled", "enabled", "default"]);
const VALID_TCP_TIMESTAMPS = new Set(["disabled", "enabled", "default", "allowed"]);
const VALID_TCP_RSS = new Set(["disabled", "enabled", "default"]);

function resolveElectronApp(providedApp) {
  if (providedApp && typeof providedApp.getPath === "function") return providedApp;
  try {
    const electronMod = require("electron");
    if (electronMod?.app && typeof electronMod.app.getPath === "function") {
      return electronMod.app;
    }
  } catch (_) {}
  return null;
}

function getBaseUserDataDir(app) {
  const resolvedApp = resolveElectronApp(app);
  if (resolvedApp) {
    try {
      return resolvedApp.getPath("userData");
    } catch (_) {}
  }
  return path.join(process.env.APPDATA || os.tmpdir(), "raul-otimizador");
}

function escapePowerShellLiteral(str) {
  return String(str || "").replace(/'/g, "''");
}

function stripBom(text) {
  return String(text || "").replace(/^\uFEFF/, "");
}

// ============================================================
// HELPERS PUROS TESTÁVEIS (VALIDAÇÃO & SNAPSHOT ATÔMICO)
// ============================================================

/**
 * Valida estritamente os parâmetros recebidos do renderer para o otimizador.
 */
function validateOptimizerInput(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false, error: "Payload inválido para o otimizador de rede." };
  }

  const rawIfIndex = payload.ifIndex != null ? payload.ifIndex : payload.interfaceIndex;
  const ifIndex = Number(rawIfIndex);
  if (!Number.isInteger(ifIndex) || ifIndex < 1 || ifIndex > 100000) {
    return { ok: false, error: "ifIndex inválido: informe um inteiro entre 1 e 100000." };
  }

  const applyTcpTuning = Boolean(payload.applyTcpTuning);
  const applyNicTuning = Boolean(payload.applyNicTuning);
  const applyMtu = Boolean(payload.applyMtu);
  const applyQos = Boolean(payload.applyQos);

  let mtu = null;
  if (payload.mtu !== undefined && payload.mtu !== null && payload.mtu !== "") {
    const parsedMtu = Number(payload.mtu);
    if (!Number.isInteger(parsedMtu) || parsedMtu < 1280 || parsedMtu > 1500) {
      return { ok: false, error: "MTU inválido: informe um inteiro entre 1280 e 1500." };
    }
    mtu = parsedMtu;
  }

  if (applyMtu && mtu === null) {
    return { ok: false, error: "Informe um valor de MTU válido (1280..1500) quando applyMtu estiver ativo." };
  }

  let qosExecutables = [];
  if (payload.qosExecutables !== undefined && payload.qosExecutables !== null) {
    if (!Array.isArray(payload.qosExecutables)) {
      return { ok: false, error: "qosExecutables deve ser um array de executáveis (.exe)." };
    }
    if (payload.qosExecutables.length > 8) {
      return { ok: false, error: "qosExecutables permite no máximo 8 executáveis." };
    }
    const seen = new Set();
    for (const item of payload.qosExecutables) {
      if (typeof item !== "string") {
        return { ok: false, error: "Cada executável QoS deve ser uma string válida." };
      }
      const trimmed = item.trim();
      if (!QOS_EXE_REGEX.test(trimmed)) {
        return { ok: false, error: `Nome de executável QoS inválido: '${trimmed}'.` };
      }
      const key = trimmed.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        qosExecutables.push(trimmed);
      }
    }
  }

  return {
    ok: true,
    data: {
      ifIndex,
      mtu,
      qosExecutables,
      applyTcpTuning,
      applyNicTuning,
      applyMtu,
      applyQos,
    },
  };
}

function getSnapshotDir(baseDir) {
  const root = String(baseDir || "").trim() || os.tmpdir();
  return path.join(root, "network-optimizer-snapshots");
}

function getSnapshotPath(baseDir, ifIndex) {
  const idx = Number(ifIndex);
  if (!Number.isInteger(idx) || idx < 1 || idx > 100000) {
    throw new Error(`ifIndex inválido para caminho de snapshot: ${ifIndex}`);
  }
  return path.join(getSnapshotDir(baseDir), `baseline_if_${idx}.json`);
}

/**
 * Grava snapshot da configuração original SOMENTE se ainda não existir um baseline
 * para este ifIndex (preservando sempre os valores originais de fábrica/pré-otimização).
 * Escrita atômica via arquivo temporário + renameSync.
 */
function saveBaselineSnapshot(baseDir, ifIndex, snapshotData) {
  const snapDir = getSnapshotDir(baseDir);
  const snapPath = getSnapshotPath(baseDir, ifIndex);

  if (fs.existsSync(snapPath)) {
    return { ok: true, created: false, alreadyExists: true, path: snapPath };
  }

  fs.mkdirSync(snapDir, { recursive: true });

  const record = {
    version: 1,
    ifIndex: Number(ifIndex),
    savedAt: new Date().toISOString(),
    ...snapshotData,
  };

  const tmpPath = `${snapPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(record, null, 2), "utf8");
  fs.renameSync(tmpPath, snapPath);

  return { ok: true, created: true, alreadyExists: false, path: snapPath };
}

function readSnapshot(baseDir, ifIndex) {
  try {
    const snapPath = getSnapshotPath(baseDir, ifIndex);
    if (!fs.existsSync(snapPath)) return null;
    const raw = fs.readFileSync(snapPath, "utf8");
    const parsed = JSON.parse(stripBom(raw));
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch (_) {
    return null;
  }
}

// ============================================================
// EXECUÇÃO SEGURA DE POWERSHELL (READ-ONLY & ELEVAÇÃO UAC)
// ============================================================

async function runPowerShellReadOnly(psScript, timeoutMs = 15000) {
  const fullScript = `[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); $OutputEncoding = [System.Text.UTF8Encoding]::new($false);\n${psScript}`;
  const { stdout } = await execFileAsync(
    getPowerShellPath(),
    ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", fullScript],
    { windowsHide: true, maxBuffer: 4 * 1024 * 1024, timeout: timeoutMs }
  );
  return stripBom(stdout).trim();
}

async function executePowerShellScriptSafe(psScript, timeoutMs = 45000) {
  const fullScript = `[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); $OutputEncoding = [System.Text.UTF8Encoding]::new($false);\n${psScript}`;
  try {
    const { stdout } = await execFileAsync(
      getPowerShellPath(),
      ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", fullScript],
      { windowsHide: true, maxBuffer: 4 * 1024 * 1024, timeout: timeoutMs }
    );
    return stripBom(stdout).trim();
  } catch (directErr) {
    const msg = String(directErr?.stderr || directErr?.stdout || directErr?.message || "");
    const isPermissionError = /access is denied|acesso negado|administrat|permiss|recurso CIM|PermissionDenied|requires elevation|requer eleva/i.test(msg);
    if (!isPermissionError) {
      throw directErr;
    }

    return runElevatedNetworkScript(psScript, timeoutMs);
  }
}

// ============================================================
// LEITURA REAL DO ESTADO DO SUBSISTEMA DE REDE
// ============================================================

const NIC_PROPERTY_SPECS = [
  {
    key: "eee",
    label: "Energy-Efficient Ethernet (EEE)",
    keywords: ["*eee", "eee"],
    nameRegex: /energy[- ]?efficient|energia eficiente|\beee\b/i,
  },
  {
    key: "interruptModeration",
    label: "Moderação de Interrupção",
    keywords: ["*interruptmoderation"],
    nameRegex: /interrupt moderation|modera.{1,3}o de interrup/i,
  },
  {
    key: "flowControl",
    label: "Controle de Fluxo",
    keywords: ["*flowcontrol"],
    nameRegex: /flow control|control[eo] de fluxo/i,
  },
  {
    key: "greenEthernet",
    label: "Green Ethernet",
    keywords: ["*greenethernet", "greenethernet", "power saving mode"],
    nameRegex: /green ethernet|ethernet verde/i,
  },
];

function normalizeNicProperties(rawProps) {
  const list = Array.isArray(rawProps) ? rawProps : (rawProps ? [rawProps] : []);

  return NIC_PROPERTY_SPECS.map((spec) => {
    const matched = list.find((p) => {
      const kw = String(p?.registryKeyword || "").toLowerCase().trim();
      const dn = String(p?.displayName || "").trim();
      if (kw && spec.keywords.includes(kw)) return true;
      return spec.nameRegex.test(dn);
    });

    if (!matched) {
      return {
        key: spec.key,
        label: spec.label,
        supported: false,
        displayName: null,
        registryKeyword: null,
        displayValue: null,
        registryValue: null,
        isDisabled: false,
      };
    }

    const regVal = matched.registryValue != null ? String(matched.registryValue).trim() : null;
    const dispVal = matched.displayValue != null ? String(matched.displayValue).trim() : null;
    const isDisabled = regVal === "0" || /disabled|desactiv|desabilit|off/i.test(dispVal || "");

    return {
      key: spec.key,
      label: spec.label,
      supported: true,
      displayName: String(matched.displayName || spec.label),
      registryKeyword: matched.registryKeyword ? String(matched.registryKeyword) : null,
      displayValue: dispVal,
      registryValue: regVal,
      isDisabled,
    };
  });
}

async function queryOptimizerStatus(requestedIfIndex, app) {
  const hasExplicitIf = requestedIfIndex !== undefined && requestedIfIndex !== null && requestedIfIndex !== "";
  let validatedIf = 0;
  if (hasExplicitIf) {
    validatedIf = Number(requestedIfIndex);
    if (!Number.isInteger(validatedIf) || validatedIf < 1 || validatedIf > 100000) {
      return { ok: false, error: "ifIndex inválido: informe um inteiro entre 1 e 100000." };
    }
  }

  const psScript = `
    $ErrorActionPreference = 'SilentlyContinue'
    $targetIf = ${validatedIf}
    if ($targetIf -le 0) {
      $route = Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue | Sort-Object RouteMetric | Select-Object -First 1
      if ($route) {
        $targetIf = [int]$route.InterfaceIndex
      } else {
        $up = Get-NetAdapter -ErrorAction SilentlyContinue | Where-Object { $_.Status -eq 'Up' } | Select-Object -First 1
        if ($up) { $targetIf = [int]$up.ifIndex }
      }
    }

    $adapter = if ($targetIf -gt 0) { Get-NetAdapter -InterfaceIndex $targetIf -ErrorAction SilentlyContinue } else { $null }
    $adapterName = if ($adapter) { [string]$adapter.Name } else { "" }

    $tcpSet = Get-NetTCPSetting -SettingName Internet -ErrorAction SilentlyContinue | Select-Object -First 1
    $offload = Get-NetOffloadGlobalSetting -ErrorAction SilentlyContinue | Select-Object -First 1

    $autoTuning = if ($tcpSet -and $null -ne $tcpSet.AutoTuningLevelLocal) { ([string]$tcpSet.AutoTuningLevelLocal).ToLower() } else { "" }
    $ecn = if ($tcpSet -and $null -ne $tcpSet.EcnCapability) { ([string]$tcpSet.EcnCapability).ToLower() } else { "" }
    $timestamps = if ($tcpSet -and $null -ne $tcpSet.Timestamps) { ([string]$tcpSet.Timestamps).ToLower() } else { "" }
    $rss = if ($offload -and $null -ne $offload.ReceiveSideScaling) { ([string]$offload.ReceiveSideScaling).ToLower() } else { "" }

    if (-not $autoTuning -or -not $ecn -or -not $timestamps -or -not $rss) {
      $netshLines = & netsh.exe int tcp show global 2>$null
      $vals = @()
      foreach ($line in $netshLines) {
        if ($line -match ':\\s*(\\S+)\\s*$') { $vals += $Matches[1].Trim().ToLower() }
      }
      if (-not $rss -and $vals.Count -ge 1) { $rss = $vals[0] }
      if (-not $autoTuning -and $vals.Count -ge 2) { $autoTuning = $vals[1] }
      if (-not $ecn -and $vals.Count -ge 4) { $ecn = $vals[3] }
      if (-not $timestamps -and $vals.Count -ge 5) { $timestamps = $vals[4] }
    }

    $ipIf = if ($targetIf -gt 0) { Get-NetIPInterface -InterfaceIndex $targetIf -AddressFamily IPv4 -ErrorAction SilentlyContinue | Select-Object -First 1 } else { $null }
    $mtu = if ($ipIf -and $ipIf.NlMtuBytes) { [int]$ipIf.NlMtuBytes } else { $null }

    $advProps = @()
    if ($adapterName) {
      $advProps = @(Get-NetAdapterAdvancedProperty -Name $adapterName -ErrorAction SilentlyContinue | ForEach-Object {
        $rv = ""
        if ($null -ne $_.RegistryValue) {
          $arr = @($_.RegistryValue)
          if ($arr.Count -gt 0) { $rv = [string]$arr[0] }
        }
        [PSCustomObject]@{
          displayName = [string]$_.DisplayName
          registryKeyword = [string]$_.RegistryKeyword
          displayValue = [string]$_.DisplayValue
          registryValue = $rv
        }
      })
    }

    $qosSupported = $true
    $qosPolicies = @()
    try {
      $qosPolicies = @(Get-NetQosPolicy -ErrorAction Stop | Where-Object { $_.Name -like "RaulOpt_QoS_*" } | ForEach-Object {
        [PSCustomObject]@{
          name = [string]$_.Name
          appPath = [string]$_.AppPathNameMatchCondition
          dscp = [int]$_.DSCPAction
        }
      })
    } catch {
      $qosSupported = $false
      $qosPolicies = @()
    }

    [PSCustomObject]@{
      ifIndex = [int]$targetIf
      adapterName = $adapterName
      adapterStatus = if ($adapter) { [string]$adapter.Status } else { "Down" }
      tcp = [PSCustomObject]@{
        autoTuning = $autoTuning
        ecn = $ecn
        timestamps = $timestamps
        rss = $rss
      }
      mtu = $mtu
      rawNicProperties = @($advProps)
      qosSupported = [bool]$qosSupported
      qosPolicies = @($qosPolicies)
    } | ConvertTo-Json -Compress -Depth 4
  `;

  try {
    const rawOut = await runPowerShellReadOnly(psScript, 15000);
    const parsed = JSON.parse(rawOut || "{}");

    if (!parsed || !parsed.ifIndex) {
      return { ok: false, error: "Nenhum adaptador de rede ativo encontrado." };
    }

    const baseDir = getBaseUserDataDir(app);
    const snap = readSnapshot(baseDir, parsed.ifIndex);
    const nicProperties = normalizeNicProperties(parsed.rawNicProperties);

    return {
      ok: true,
      ifIndex: parsed.ifIndex,
      adapterName: parsed.adapterName || "",
      adapterStatus: parsed.adapterStatus || "Unknown",
      tcp: parsed.tcp || { autoTuning: "", ecn: "", timestamps: "", rss: "" },
      mtu: parsed.mtu ?? null,
      nicProperties,
      qosSupported: Boolean(parsed.qosSupported),
      qosPolicies: Array.isArray(parsed.qosPolicies) ? parsed.qosPolicies : [],
      hasSnapshot: Boolean(snap),
      snapshotDate: snap?.savedAt || null,
    };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
}

// ============================================================
// APLICAÇÃO E REVERSÃO SEGURA DE OTIMIZAÇÕES
// ============================================================

const REMOVE_PANEL_QOS = "Get-NetQosPolicy -ErrorAction Stop | Where-Object { $_.Name -like 'RaulOpt_QoS_*' } | Remove-NetQosPolicy -Confirm:$false -ErrorAction Stop";

function confirmNetworkState(status, expected) {
  if (!status.ok || status.ifIndex !== expected.ifIndex || status.adapterName !== expected.adapterName)
    throw new Error("Adaptador não confirmado. Cópia original preservada.");
  const failed = [];
  if (expected.mtu != null && status.mtu !== expected.mtu) failed.push("MTU");
  for (const [key, value] of Object.entries(expected.tcp || {})) {
    if (value && status.tcp[key] !== value) failed.push(key);
  }
  for (const prop of expected.nicProperties || []) {
    if (!prop.supported) continue;
    const actual = status.nicProperties.find(p => p.key === prop.key && p.supported);
    if (!actual || (expected.disableNic ? !actual.isDisabled :
      prop.registryValue != null ? actual.registryValue !== prop.registryValue : actual.displayValue !== prop.displayValue)) failed.push(prop.key);
  }
  if (expected.qos && (!status.qosSupported || status.qosPolicies.length !== expected.qos.length ||
      expected.qos.some(exe => !status.qosPolicies.some(p => p.appPath?.toLowerCase() === exe.toLowerCase() && p.dscp === 46)))) failed.push("QoS");
  if (failed.length) throw new Error("Alterações não confirmadas: " + failed.join(", ") + ". Cópia original preservada.");
}

async function runNetworkChanges(commands) {
  const checked = commands.map(line => line.startsWith("& netsh.exe ")
    ? line + "\nif ($LASTEXITCODE -ne 0) { throw 'Falha no netsh. Verifique as permissões administrativas.' }" : line);
  const output = await executePowerShellScriptSafe(checked.join("\n"), 45000);
  const result = JSON.parse(output);
  if (result?.ok !== true || result.qosWarning) throw new Error(result?.qosWarning || "O Windows não confirmou as alterações.");
}

async function applyOptimizerChanges(payload, app) {
  const validation = validateOptimizerInput(payload);
  if (!validation.ok) {
    return { ok: false, error: validation.error };
  }
  const { ifIndex, mtu, qosExecutables, applyTcpTuning, applyNicTuning, applyMtu, applyQos } = validation.data;

  const currentStatus = await queryOptimizerStatus(ifIndex, app);
  if (!currentStatus.ok) {
    return { ok: false, error: currentStatus.error || "Falha ao consultar estado atual do adaptador." };
  }

  const baseDir = getBaseUserDataDir(app);
  if (currentStatus.ifIndex !== ifIndex || !currentStatus.adapterName ||
      (applyMtu && !Number.isInteger(currentStatus.mtu))) return { ok: false, error: "Estado original incompleto." };
  const previous = readSnapshot(baseDir, ifIndex);
  if (fs.existsSync(getSnapshotPath(baseDir, ifIndex))) {
    if (previous?.ifIndex !== ifIndex || previous.adapterName !== currentStatus.adapterName || previous.version !== 1)
      return { ok: false, error: "Cópia original inválida ou de outro adaptador." };
  }
  if (applyQos && (!currentStatus.qosSupported || (previous?.qosPolicies ?? currentStatus.qosPolicies).length)) {
    return { ok: false, error: "QoS indisponível ou com políticas anteriores. Nenhuma política foi substituída." };
  }
  const snapRes = saveBaselineSnapshot(baseDir, ifIndex, {
    adapterName: currentStatus.adapterName,
    tcp: currentStatus.tcp,
    mtu: currentStatus.mtu,
    nicProperties: currentStatus.nicProperties,
    qosPolicies: currentStatus.qosPolicies,
    changedQos: applyQos,
  });

  if (previous && applyQos && !previous.changedQos) {
    const tmp = snapRes.path + "." + require("node:crypto").randomUUID() + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify({ ...previous, changedQos: true }), { flag: "wx" });
    fs.renameSync(tmp, snapRes.path);
  }
  const commands = [
    "$ErrorActionPreference = 'Stop'",
    `$adapter = Get-NetAdapter -InterfaceIndex ${ifIndex} -ErrorAction Stop`,
    "$adapterName = [string]$adapter.Name",
    "$qosWarning = $null",
  ];

  if (applyTcpTuning) {
    commands.push(
      "& netsh.exe int tcp set global autotuninglevel=normal | Out-Null",
      "& netsh.exe int tcp set global ecncapability=disabled | Out-Null",
      "& netsh.exe int tcp set global timestamps=disabled | Out-Null",
      "& netsh.exe int tcp set global rss=enabled | Out-Null"
    );
  }

  if (applyNicTuning) {
    const supportedProps = currentStatus.nicProperties.filter((p) => p.supported);
    for (const prop of supportedProps) {
      if (prop.registryKeyword && SAFE_KEYWORD_REGEX.test(prop.registryKeyword)) {
        const kw = escapePowerShellLiteral(prop.registryKeyword);
        commands.push(
          `Set-NetAdapterAdvancedProperty -Name $adapterName -RegistryKeyword '${kw}' -RegistryValue '0' -ErrorAction Stop`
        );
      } else if (prop.displayName) {
        const dn = escapePowerShellLiteral(prop.displayName);
        commands.push(
          `Set-NetAdapterAdvancedProperty -Name $adapterName -DisplayName '${dn}' -DisplayValue 'Disabled' -ErrorAction Stop`
        );
      }
    }
  }

  if (applyMtu && mtu !== null) {
    commands.push(
      `Set-NetIPInterface -InterfaceIndex ${ifIndex} -AddressFamily IPv4 -NlMtuBytes ${mtu} -ErrorAction Stop`
    );
  }

  if (applyQos) {
    commands.push(
      "try {",
      REMOVE_PANEL_QOS
    );
    for (const exe of qosExecutables) {
      const safeName = exe.replace(/\.exe$/i, "").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 40) || "App";
      const safeExe = escapePowerShellLiteral(exe);
      commands.push(
        `  New-NetQosPolicy -Name 'RaulOpt_QoS_${safeName}' -AppPathNameMatchCondition '${safeExe}' -DSCPAction 46 -ErrorAction Stop | Out-Null`
      );
    }
    commands.push(
      "} catch {",
      "  $qosWarning = $_.Exception.Message",
      "}"
    );
  }

  commands.push("[PSCustomObject]@{ ok = $true; qosWarning = $qosWarning } | ConvertTo-Json -Compress");

  try {
    await runNetworkChanges(commands);
    const updatedStatus = await queryOptimizerStatus(ifIndex, app);
    confirmNetworkState(updatedStatus, {
      ifIndex, adapterName: currentStatus.adapterName,
      mtu: applyMtu ? mtu : null,
      tcp: applyTcpTuning ? { autoTuning: "normal", ecn: "disabled", timestamps: "disabled", rss: "enabled" } : null,
      nicProperties: applyNicTuning ? currentStatus.nicProperties : [], disableNic: true,
      qos: applyQos ? qosExecutables : null,
    });
    return {
      ...updatedStatus,
      qosWarning: null,
      snapshotCreated: snapRes.created,
    };
  } catch (err) {
    const message = String(err?.stderr || err?.stdout || err?.message || err);
    const needsAdmin = /access is denied|acesso negado|administrat|permiss|requires elevation|requer eleva/i.test(message);
    return {
      ok: false,
      needsAdmin,
      error: needsAdmin
        ? "Privilégios de Administrador são necessários para aplicar otimizações de rede."
        : `Falha ao aplicar otimizações de rede: ${message}`,
    };
  }
}

async function revertOptimizerChanges(payload = {}, app) {
  let ifIndex = payload?.ifIndex != null ? Number(payload.ifIndex) : null;

  if (ifIndex === null || Number.isNaN(ifIndex)) {
    const current = await queryOptimizerStatus(undefined, app);
    if (!current.ok) {
      return { ok: false, error: current.error || "Não foi possível identificar o adaptador de rede." };
    }
    ifIndex = current.ifIndex;
  }

  if (!Number.isInteger(ifIndex) || ifIndex < 1 || ifIndex > 100000) {
    return { ok: false, error: "ifIndex inválido para reversão." };
  }

  const baseDir = getBaseUserDataDir(app);
  const snapshot = readSnapshot(baseDir, ifIndex);
  const current = await queryOptimizerStatus(ifIndex, app);
  if (!current.ok || current.ifIndex !== ifIndex || snapshot?.version !== 1 || snapshot.ifIndex !== ifIndex ||
      !snapshot.adapterName || snapshot.adapterName !== current.adapterName || !snapshot.tcp || !Array.isArray(snapshot.nicProperties)) {
    return {
      ok: false,
      error: "Nenhum snapshot original encontrado para este adaptador. Nenhuma alteração foi feita.",
    };
  }

  const commands = [
    "$ErrorActionPreference = 'Stop'",
    `$adapter = Get-NetAdapter -InterfaceIndex ${ifIndex} -ErrorAction Stop`,
    "$adapterName = [string]$adapter.Name",
  ];

  // Restaura TCP Global
  const tcp = snapshot.tcp || {};
  const autoTuning = String(tcp.autoTuning || "").toLowerCase();
  if (VALID_TCP_AUTOTUNING.has(autoTuning)) {
    commands.push(`& netsh.exe int tcp set global autotuninglevel=${autoTuning} | Out-Null`);
  }
  const ecn = String(tcp.ecn || "").toLowerCase();
  if (VALID_TCP_ECN.has(ecn)) {
    commands.push(`& netsh.exe int tcp set global ecncapability=${ecn} | Out-Null`);
  }
  let timestamps = String(tcp.timestamps || "").toLowerCase();
  if (timestamps === "allowed") timestamps = "default";
  if (VALID_TCP_TIMESTAMPS.has(timestamps)) {
    commands.push(`& netsh.exe int tcp set global timestamps=${timestamps} | Out-Null`);
  }
  const rss = String(tcp.rss || "").toLowerCase();
  if (VALID_TCP_RSS.has(rss)) {
    commands.push(`& netsh.exe int tcp set global rss=${rss} | Out-Null`);
  }

  // Restaura propriedades avançadas de NIC suportadas
  if (Array.isArray(snapshot.nicProperties)) {
    for (const prop of snapshot.nicProperties) {
      if (!prop || !prop.supported) continue;
      if (
        prop.registryKeyword &&
        SAFE_KEYWORD_REGEX.test(prop.registryKeyword) &&
        prop.registryValue &&
        SAFE_REG_VALUE_REGEX.test(prop.registryValue)
      ) {
        const kw = escapePowerShellLiteral(prop.registryKeyword);
        const rv = escapePowerShellLiteral(prop.registryValue);
        commands.push(
          `Set-NetAdapterAdvancedProperty -Name $adapterName -RegistryKeyword '${kw}' -RegistryValue '${rv}' -ErrorAction Stop`
        );
      } else if (prop.displayName && prop.displayValue) {
        const dn = escapePowerShellLiteral(prop.displayName);
        const dv = escapePowerShellLiteral(prop.displayValue);
        commands.push(
          `Set-NetAdapterAdvancedProperty -Name $adapterName -DisplayName '${dn}' -DisplayValue '${dv}' -ErrorAction Stop`
        );
      }
    }
  }

  // Restaura MTU original
  const origMtu = Number(snapshot.mtu);
  if (Number.isInteger(origMtu) && origMtu >= 576 && origMtu <= 9000) {
    commands.push(
      `Set-NetIPInterface -InterfaceIndex ${ifIndex} -AddressFamily IPv4 -NlMtuBytes ${origMtu} -ErrorAction Stop`
    );
  }

  const clearQos = snapshot.changedQos === true ||
    (snapshot.changedQos == null && !snapshot.qosPolicies?.length && current.qosPolicies.length > 0);
  if (clearQos) commands.push(REMOVE_PANEL_QOS);
  commands.push("[PSCustomObject]@{ ok = $true } | ConvertTo-Json -Compress");

  try {
    await runNetworkChanges(commands);
    const updatedStatus = await queryOptimizerStatus(ifIndex, app);
    confirmNetworkState(updatedStatus, { ...snapshot, qos: clearQos ? [] : null });
    fs.unlinkSync(getSnapshotPath(baseDir, ifIndex));
    return { ...updatedStatus, reverted: true, hasSnapshot: false, snapshotDate: null };
  } catch (err) {
    const message = String(err?.stderr || err?.stdout || err?.message || err);
    const needsAdmin = /access is denied|acesso negado|administrat|permiss|requires elevation|requer eleva/i.test(message);
    return {
      ok: false,
      needsAdmin,
      error: needsAdmin
        ? "Privilégios de Administrador são necessários para reverter as otimizações."
        : `Falha ao reverter otimizações: ${message}`,
    };
  }
}

// ============================================================
// REGISTRO DE CANAIS IPC
// ============================================================

function registerNetworkOptimizerHandlers(ipcMain, app) {
  const resolvedApp = resolveElectronApp(app);

  // 1. Consulta de Status Real (FREE)
  let pending = false;
  async function exclusive(operation, payload) {
    if (pending) return { ok: false, error: "Já existe uma alteração de rede em andamento." };
    pending = true;
    try { return await operation(payload, resolvedApp); }
    catch (error) { return { ok: false, error: error.message }; }
    finally { pending = false; }
  }

  ipcMain.handle("network:optimizer-status", async (_event, payload = {}) => {
    const ifIndex = payload?.ifIndex != null ? payload.ifIndex : payload?.interfaceIndex;
    return queryOptimizerStatus(ifIndex, resolvedApp);
  });

  // 2. Aplicação de Otimizações Reais com Baseline Snapshot (VIP)
  ipcMain.handle("network:optimizer-apply", async (_event, payload = {}) => {
    const ent = checkEntitlement("network.smart_routing", resolvedApp);
    if (ent?.allowed !== true) {
      return {
        ok: false, status: 0, vipRequired: true, entitlement: "network.smart_routing",
        error: ent?.message || "O Otimizador Avançado de Rede é exclusivo para assinantes VIP.",
        benefit: ent?.benefit,
      };
    }
    return exclusive(applyOptimizerChanges, payload);
  });

  // 3. Reversão Completa do Baseline (SEMPRE permitido quando existe snapshot)
  ipcMain.handle("network:optimizer-revert", async (_event, payload = {}) => {
    return exclusive(revertOptimizerChanges, payload);
  });
}

module.exports = {
  confirmNetworkState,
  registerNetworkOptimizerHandlers,
  validateOptimizerInput,
  getSnapshotDir,
  getSnapshotPath,
  saveBaselineSnapshot,
  readSnapshot,
};
