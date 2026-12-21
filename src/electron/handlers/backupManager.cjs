// ============================================================
// RAUL OTIMIZAÇÃO — GERENCIADOR CENTRAL DE BACKUP E RESTAURAÇÃO
// backupManager.cjs
//
// Totalmente assíncrono, confinado ao diretório oficial em userData/backups,
// sem execSync / shell interpolation, com restauração real de rede/registro/serviços/energia.
// ============================================================

const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");
const { execFile } = require("child_process");
const util = require("util");
const { getPowerShellPath } = require("./_powershell.cjs");

const execFileAsync = util.promisify(execFile);

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SERVICE_NAME_REGEX = /^[A-Za-z0-9_.-]{1,128}$/;
const MAX_AUDIT_LOG_BYTES = 512 * 1024;

let electronAppRef = null;

function getUserDataDir(appInstance) {
  const ref = appInstance || electronAppRef;
  if (ref && typeof ref.getPath === "function") {
    try {
      return ref.getPath("userData");
    } catch (_) {}
  }
  try {
    const { app } = require("electron");
    if (app && typeof app.getPath === "function") {
      return app.getPath("userData");
    }
  } catch (_) {}
  return path.join(process.env.APPDATA || path.join(os.homedir(), ".config"), "painel-otimizador-windows");
}

function getDefaultBackupDir(appInstance) {
  const backupDir = path.join(getUserDataDir(appInstance), "backups");
  try {
    if (!fs.existsSync(backupDir)) {
      fs.mkdirSync(backupDir, { recursive: true });
    }
  } catch (_) {}
  return backupDir;
}

function isInsideDir(targetPath, rootDir, allowExactRoot = false) {
  if (typeof targetPath !== "string" || !targetPath.trim()) return false;
  const resolvedRoot = path.resolve(rootDir);
  const resolvedTarget = path.resolve(targetPath);
  const normRoot = process.platform === "win32" ? resolvedRoot.toLowerCase() : resolvedRoot;
  const normTarget = process.platform === "win32" ? resolvedTarget.toLowerCase() : resolvedTarget;
  if (allowExactRoot && normTarget === normRoot) return true;
  const prefix = normRoot.endsWith(path.sep) ? normRoot : normRoot + path.sep;
  return normTarget.startsWith(prefix);
}

function assertInsideBackupRoot(targetPath, rootDir, allowExactRoot = false) {
  const root = rootDir || getDefaultBackupDir();
  if (!isInsideDir(targetPath, root, allowExactRoot)) {
    throw new Error("Acesso negado: caminho fora do diretório oficial de backups.");
  }
  return path.resolve(targetPath);
}

async function assertRealPathInsideRoot(targetPath, rootDir, allowExactRoot = false) {
  const root = rootDir || getDefaultBackupDir();
  const resolvedTarget = assertInsideBackupRoot(targetPath, root, allowExactRoot);
  const resolvedRoot = path.resolve(root);
  try {
    const [realRoot, realTarget] = await Promise.all([
      fs.promises.realpath(resolvedRoot),
      fs.promises.realpath(resolvedTarget),
    ]);
    if (!isInsideDir(realTarget, realRoot, allowExactRoot)) {
      throw new Error("Acesso negado: link simbólico fora do diretório oficial de backups.");
    }
    return realTarget;
  } catch (err) {
    if (err && err.code === "ENOENT") {
      return resolvedTarget;
    }
    throw err;
  }
}

async function appendAuditLogRotated(filePath, content) {
  try {
    const stat = await fs.promises.stat(filePath).catch(() => null);
    if (stat && stat.size > MAX_AUDIT_LOG_BYTES) {
      await fs.promises.rename(filePath, `${filePath}.old`).catch(() => {});
    }
    await fs.promises.appendFile(filePath, content, "utf8");
  } catch (_) {}
}

async function writeAuditLog(entry, appInstance) {
  try {
    const logDir = path.join(getUserDataDir(appInstance), "optimization-backups");
    await fs.promises.mkdir(logDir, { recursive: true });
    const logFile = path.join(logDir, "system-audit.log");
    const jsonlFile = path.join(logDir, "system-audit.jsonl");
    const line = `[${entry.timestamp || new Date().toISOString()}] TYPE=${entry.type || "BACKUP"} | TARGET=${entry.target || "N/A"} | STATUS=${entry.status} | DETAILS=${entry.message || "OK"}\n`;
    await Promise.all([
      appendAuditLogRotated(logFile, line),
      appendAuditLogRotated(jsonlFile, JSON.stringify(entry) + "\n"),
    ]);
  } catch (err) {
    console.error("[Backup Audit Log Error]", err);
  }
}

async function calculateFileSha256(filePath) {
  try {
    const buffer = await fs.promises.readFile(filePath);
    return crypto.createHash("sha256").update(buffer).digest("hex");
  } catch (_) {
    return null;
  }
}

// 1. Criação de Ponto de Restauração do Windows (sem interpolação em string PS)
async function createSystemRestorePoint(description = "Raul Otimizacao Backup Inicial") {
  const safeDescription = String(description || "Raul Otimizacao Backup")
    .replace(/[^a-zA-Z0-9 áéíóúâêôãõçÁÉÍÓÚÂÊÔÃÕÇ._-]/g, " ")
    .trim()
    .slice(0, 120) || "Raul Otimizacao Backup";

  const psScript = `
    $ErrorActionPreference = 'Stop'
    [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
    try {
      $desc = $env:RAUL_RESTORE_DESC
      if (-not $desc) { $desc = "Raul Otimizacao Backup" }
      Enable-ComputerRestore -Drive "C:\\" -ErrorAction SilentlyContinue
      Checkpoint-Computer -Description $desc -RestorePointType "MODIFY_SETTINGS"
      [PSCustomObject]@{ ok = $true; message = "Ponto de Restauração criado com sucesso." } | ConvertTo-Json -Compress
    } catch {
      [PSCustomObject]@{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress
    }
  `;

  try {
    const { stdout } = await execFileAsync(
      getPowerShellPath(),
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", psScript],
      {
        windowsHide: true,
        timeout: 45_000,
        env: { ...process.env, RAUL_RESTORE_DESC: safeDescription },
      }
    );
    const parsed = JSON.parse(String(stdout || "{}").trim());
    return {
      available: Boolean(parsed.ok),
      message: parsed.ok
        ? parsed.message
        : parsed.error || "Restauração do Sistema indisponível ou bloqueada no disco C:.",
    };
  } catch (_) {
    return {
      available: false,
      message: "A Proteção do Sistema (Restauração do Windows) está desativada ou não tem suporte nesta edição.",
    };
  }
}

// 2. Exportação assíncrona de Chaves de Registro
async function exportRegistryKeys(backupFolder) {
  const regDir = path.join(backupFolder, "registry");
  await fs.promises.mkdir(regDir, { recursive: true });

  const keysToExport = [
    { name: "systemprofile.reg", key: "HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile" },
    { name: "gamebar-dvr.reg", key: "HKCU\\System\\GameConfigStore" },
    { name: "gamedvr-user.reg", key: "HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\GameDVR" },
    { name: "desktop-effects.reg", key: "HKCU\\Control Panel\\Desktop" },
    { name: "explorer-advanced.reg", key: "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced" },
    { name: "priority-control.reg", key: "HKLM\\SYSTEM\\CurrentControlSet\\Control\\PriorityControl" },
    { name: "tcp-parameters.reg", key: "HKLM\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters" },
  ];

  const results = [];
  for (const item of keysToExport) {
    const dest = path.join(regDir, item.name);
    try {
      await execFileAsync("reg.exe", ["export", item.key, dest, "/y"], {
        windowsHide: true,
        timeout: 15_000,
      });
      const stat = await fs.promises.stat(dest).catch(() => null);
      if (stat && stat.size > 0) {
        const sha256 = await calculateFileSha256(dest);
        results.push({ name: item.name, path: dest, ok: true, sha256 });
      } else {
        results.push({ name: item.name, ok: false, error: "Chave inexistente ou vazia" });
      }
    } catch (e) {
      results.push({ name: item.name, ok: false, error: e?.message || "Falha ao exportar chave" });
    }
  }
  return results;
}

// 3. Snapshot de Serviços
async function snapshotServices(backupFolder) {
  const targetServices = [
    "SysMain", "WSearch", "DiagTrack", "dmwappushservice",
    "Spooler", "XblAuthManager", "XblGameSave", "XboxNetApiSvc",
  ];

  const psScript = `
    $ErrorActionPreference = 'SilentlyContinue'
    [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
    $names = @('${targetServices.join("','")}')
    $list = @()
    foreach ($n in $names) {
      $s = Get-Service -Name $n -ErrorAction SilentlyContinue
      if ($s) {
        $wmi = Get-CimInstance Win32_Service -Filter "Name='$n'" -ErrorAction SilentlyContinue
        $list += [PSCustomObject]@{
          name = $s.Name
          displayName = $s.DisplayName
          status = [string]$s.Status
          startType = if ($wmi) { [string]$wmi.StartMode } else { "Unknown" }
        }
      }
    }
    ConvertTo-Json -InputObject @($list) -Depth 4 -Compress
  `;

  try {
    const { stdout } = await execFileAsync(
      getPowerShellPath(),
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", psScript],
      { windowsHide: true, timeout: 15_000 }
    );
    const parsed = JSON.parse(String(stdout || "[]").trim());
    const arr = Array.isArray(parsed) ? parsed : [parsed];
    const filePath = path.join(backupFolder, "services-snapshot.json");
    await fs.promises.writeFile(filePath, JSON.stringify(arr, null, 2), "utf8");
    const sha256 = await calculateFileSha256(filePath);
    return { ok: true, path: filePath, count: arr.length, sha256 };
  } catch (e) {
    return { ok: false, error: e?.message || String(e) };
  }
}

// 4. Snapshot de Esquema de Energia Ativo
async function snapshotPower(backupFolder) {
  try {
    const { stdout } = await execFileAsync("powercfg.exe", ["/getactivescheme"], {
      windowsHide: true,
      timeout: 5_000,
    });
    const out = String(stdout || "").trim();
    const guidMatch = out.match(/([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})/);
    const activeGuid = guidMatch ? guidMatch[1] : null;

    const data = {
      rawOutput: out,
      activeGuid,
      capturedAt: new Date().toISOString(),
    };

    const filePath = path.join(backupFolder, "power-scheme.json");
    await fs.promises.writeFile(filePath, JSON.stringify(data, null, 2), "utf8");
    const sha256 = await calculateFileSha256(filePath);
    return { ok: true, path: filePath, guid: activeGuid, sha256 };
  } catch (e) {
    return { ok: false, error: e?.message || String(e) };
  }
}

// 5. Snapshot de Configurações de Rede
async function snapshotNetwork(backupFolder) {
  const psScript = `
    $ErrorActionPreference = 'SilentlyContinue'
    [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
    $confs = @(Get-NetIPConfiguration -ErrorAction SilentlyContinue)
    $list = @()
    foreach ($c in $confs) {
      if ($c.InterfaceAlias) {
        $dnsV4 = @((Get-DnsClientServerAddress -InterfaceIndex $c.InterfaceIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue).ServerAddresses)
        $dnsV6 = @((Get-DnsClientServerAddress -InterfaceIndex $c.InterfaceIndex -AddressFamily IPv6 -ErrorAction SilentlyContinue).ServerAddresses)
        $list += [PSCustomObject]@{
          interfaceIndex = [int]$c.InterfaceIndex
          alias = [string]$c.InterfaceAlias
          ipv4 = if ($c.IPv4Address) { [string]$c.IPv4Address.IPAddress } else { "" }
          gateway = if ($c.IPv4DefaultGateway) { [string]$c.IPv4DefaultGateway.NextHop } else { "" }
          dnsV4 = @($dnsV4)
          dnsV6 = @($dnsV6)
        }
      }
    }
    ConvertTo-Json -InputObject @($list) -Depth 5 -Compress
  `;

  try {
    const { stdout } = await execFileAsync(
      getPowerShellPath(),
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", psScript],
      { windowsHide: true, timeout: 15_000 }
    );
    const parsed = JSON.parse(String(stdout || "[]").trim());
    const arr = Array.isArray(parsed) ? parsed : [parsed];
    const filePath = path.join(backupFolder, "network-snapshot.json");
    await fs.promises.writeFile(filePath, JSON.stringify(arr, null, 2), "utf8");
    const sha256 = await calculateFileSha256(filePath);
    return { ok: true, path: filePath, count: arr.length, sha256 };
  } catch (e) {
    return { ok: false, error: e?.message || String(e) };
  }
}

// 6. Criação de Backup Completo Pré-Otimização
async function createFullBackup(options = {}) {
  const startTime = Date.now();
  const baseDir = options.customDir || getDefaultBackupDir();
  const backupId = `backup_${Date.now()}_${crypto.randomBytes(2).toString("hex")}`;
  const backupFolder = path.join(baseDir, backupId);

  await fs.promises.mkdir(backupFolder, { recursive: true });

  const manifest = {
    backupId,
    timestamp: new Date().toISOString(),
    panelVersion: require("../../../package.json").version,
    machine: os.hostname(),
    os: `${os.type()} ${os.release()}`,
    items: [],
    restorePoint: null,
    status: "in-progress",
  };

  const regResults = await exportRegistryKeys(backupFolder);
  manifest.items.push({
    category: "registry",
    files: regResults.filter((r) => r.ok),
    failures: regResults.filter((r) => !r.ok),
  });

  const servResult = await snapshotServices(backupFolder);
  if (servResult.ok) {
    manifest.items.push({
      category: "services",
      file: "services-snapshot.json",
      sha256: servResult.sha256,
      count: servResult.count,
    });
  }

  const powerResult = await snapshotPower(backupFolder);
  if (powerResult.ok) {
    manifest.items.push({
      category: "power",
      file: "power-scheme.json",
      sha256: powerResult.sha256,
      guid: powerResult.guid,
    });
  }

  const netResult = await snapshotNetwork(backupFolder);
  if (netResult.ok) {
    manifest.items.push({
      category: "network",
      file: "network-snapshot.json",
      sha256: netResult.sha256,
      count: netResult.count,
    });
  }

  if (options.createRestorePoint) {
    manifest.restorePoint = await createSystemRestorePoint(`Raul Otimizacao Baseline ${backupId}`);
  }

  const complete = regResults.some((r) => r.ok) && servResult.count > 0 &&
    netResult.count > 0 && UUID_REGEX.test(powerResult.guid || "");
  manifest.status = complete ? "completed" : "incomplete";
  manifest.durationMs = Date.now() - startTime;

  const manifestPath = path.join(backupFolder, "manifest.json");
  await fs.promises.writeFile(manifestPath, JSON.stringify(manifest, null, 2), "utf8");

  const integrity = await verifyBackupIntegrity(backupFolder);
  const ok = complete && integrity.valid;
  const error = ok ? undefined : "Backup incompleto ou com falha de integridade. Verifique as permissões e crie outro backup antes de alterar o sistema.";
  if (!ok && complete) {
    manifest.status = "incomplete";
    await fs.promises.writeFile(manifestPath, JSON.stringify(manifest, null, 2), "utf8");
  }
  manifest.manifestSha256 = await calculateFileSha256(manifestPath);

  await writeAuditLog({
    timestamp: manifest.timestamp,
    type: "BACKUP_CREATE",
    target: backupId,
    status: ok ? "1" : "0",
    message: error || `Backup ${backupId} criado e verificado.`,
  });

  return { ok, error, backupId, folder: backupFolder, manifest, integrity };
}

// 7. Verificação de Integridade de um Backup (assíncrona)
async function verifyBackupIntegrity(backupFolder) {
  const manifestFile = path.join(backupFolder, "manifest.json");
  try {
    await fs.promises.access(manifestFile);
  } catch (_) {
    return { valid: false, reason: "Manifesto não encontrado" };
  }

  try {
    const manifest = JSON.parse(await fs.promises.readFile(manifestFile, "utf8"));
    const verifiedFiles = [];
    const corruptedFiles = [];

    for (const cat of manifest.items || []) {
      if (cat.category === "registry" && Array.isArray(cat.files)) {
        for (const f of cat.files) {
          const safeRegPath = path.join(backupFolder, "registry", path.basename(String(f.name || f.path || "")));
          if (!isInsideDir(safeRegPath, backupFolder)) {
            corruptedFiles.push({ name: f.name, expected: f.sha256, actual: null });
            continue;
          }
          const currentHash = await calculateFileSha256(safeRegPath);
          if (currentHash && currentHash === f.sha256) {
            verifiedFiles.push(f.name);
          } else {
            corruptedFiles.push({ name: f.name, expected: f.sha256, actual: currentHash });
          }
        }
      } else if (cat.file) {
        const fullPath = path.join(backupFolder, path.basename(String(cat.file)));
        const currentHash = await calculateFileSha256(fullPath);
        if (currentHash && currentHash === cat.sha256) {
          verifiedFiles.push(cat.file);
        } else {
          corruptedFiles.push({ name: cat.file, expected: cat.sha256, actual: currentHash });
        }
      }
    }

    return {
      valid: manifest.status !== "incomplete" && corruptedFiles.length === 0 && verifiedFiles.length > 0,
      verifiedCount: verifiedFiles.length,
      corruptedCount: corruptedFiles.length,
      verifiedFiles,
      corruptedFiles,
    };
  } catch (err) {
    return { valid: false, reason: err?.message || String(err) };
  }
}

// 8. Listagem assíncrona de Backups Existentes
async function listBackups(customDir) {
  const baseDir = customDir || getDefaultBackupDir();
  try {
    const entries = await fs.promises.readdir(baseDir, { withFileTypes: true });
    const backups = [];

    for (const ent of entries) {
      if (ent.isDirectory() && ent.name.startsWith("backup_")) {
        const folder = path.join(baseDir, ent.name);
        const manifestPath = path.join(folder, "manifest.json");
        try {
          const manifestRaw = await fs.promises.readFile(manifestPath, "utf8");
          const manifest = JSON.parse(manifestRaw);
          const integrity = await verifyBackupIntegrity(folder);
          backups.push({
            id: ent.name,
            folder,
            timestamp: manifest.timestamp,
            panelVersion: manifest.panelVersion || "7.4.0",
            itemsCount: manifest.items?.length || 0,
            integrity,
            restorePoint: manifest.restorePoint,
          });
        } catch (_) {}
      }
    }

    return backups.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
  } catch (err) {
    if (err?.code !== "ENOENT") console.error("[listBackups Error]", err);
    return [];
  }
}

// 9. Restauração real e validada de um Componente ou Backup Completo
async function restoreBackupItem(backupFolder, category, options = {}) {
  const rootDir = options.customDir || getDefaultBackupDir();
  const safeFolder = await assertRealPathInsideRoot(backupFolder, rootDir, false);
  if (!path.basename(safeFolder).startsWith("backup_")) {
    return { ok: false, error: "Pasta de backup inválida." };
  }

  const manifestFile = path.join(safeFolder, "manifest.json");
  let manifest;
  try {
    manifest = JSON.parse(await fs.promises.readFile(manifestFile, "utf8"));
  } catch (_) {
    return { ok: false, error: "Manifesto não encontrado ou corrompido." };
  }

  const catItem = (manifest.items || []).find((i) => i.category === category);
  if (!catItem) return { ok: false, error: `Categoria ${category} não encontrada no backup.` };

  let success = false;
  let message = "";

  if (category === "registry" && Array.isArray(catItem.files)) {
    const validatedPaths = [];
    for (const f of catItem.files) {
      const regPath = path.join(safeFolder, "registry", path.basename(String(f.name || f.path || "")));
      const realRegPath = await assertRealPathInsideRoot(regPath, safeFolder, false);
      const actualHash = await calculateFileSha256(realRegPath);
      if (!f.sha256 || !actualHash || actualHash !== f.sha256) {
        return { ok: false, error: "Integridade do backup comprometida (SHA-256 inválido). Restauração bloqueada." };
      }
      validatedPaths.push({ name: f.name || path.basename(realRegPath), path: realRegPath });
    }

    let imported = 0;
    const errors = [];
    for (const entry of validatedPaths) {
      try {
        await fs.promises.access(entry.path);
        await execFileAsync("reg.exe", ["import", entry.path], { windowsHide: true, timeout: 15_000 });
        imported++;
      } catch (e) {
        errors.push(`${entry.name || "reg"}: ${e?.message || "erro"}`);
      }
    }
    success = imported > 0 && errors.length === 0;
    message = success
      ? `${imported} arquivo(s) de registro restaurados com sucesso.`
      : `Restauração parcial/falha (${imported} restaurados, ${errors.length} erros).`;
  } else if (category === "power") {
    const guid = String(catItem.guid || "").trim();
    if (!UUID_REGEX.test(guid)) {
      return { ok: false, error: "GUID de plano de energia inválido no backup." };
    }
    try {
      await execFileAsync("powercfg.exe", ["/setactive", guid], { windowsHide: true, timeout: 10_000 });
      success = true;
      message = `Plano de energia original (${guid}) reativado.`;
    } catch (e) {
      message = `Falha ao reativar plano de energia: ${e?.message || String(e)}`;
    }
  } else if (category === "services") {
    const servPath = await assertRealPathInsideRoot(path.join(safeFolder, "services-snapshot.json"), safeFolder, false);
    const actualHash = await calculateFileSha256(servPath);
    if (!catItem.sha256 || !actualHash || actualHash !== catItem.sha256) {
      return { ok: false, error: "Integridade do backup comprometida (SHA-256 inválido). Restauração bloqueada." };
    }
    try {
      const services = JSON.parse(await fs.promises.readFile(servPath, "utf8"));
      let restored = 0;
      const errors = [];
      for (const s of Array.isArray(services) ? services : []) {
        const svcName = String(s?.name || "").trim();
        const startRaw = String(s?.startType || "").toLowerCase();
        if (!SERVICE_NAME_REGEX.test(svcName) || !startRaw || startRaw === "unknown") continue;

        const scMode = startRaw === "disabled" ? "disabled" : startRaw === "manual" ? "demand" : "auto";
        try {
          await execFileAsync("sc.exe", ["config", svcName, `start=`, scMode], {
            windowsHide: true,
            timeout: 10_000,
          });
          restored++;
        } catch (e) {
          errors.push(`${svcName}: ${e?.message || "erro"}`);
        }
      }
      success = errors.length === 0;
      message = success
        ? `${restored} serviço(s) reconfigurados para seus modos originais.`
        : `${restored} serviço(s) restaurados, ${errors.length} falha(s).`;
    } catch (e) {
      message = `Erro ao ler snapshot de serviços: ${e?.message || String(e)}`;
    }
  } else if (category === "network") {
    const netPath = await assertRealPathInsideRoot(path.join(safeFolder, "network-snapshot.json"), safeFolder, false);
    const actualHash = await calculateFileSha256(netPath);
    if (!catItem.sha256 || !actualHash || actualHash !== catItem.sha256) {
      return { ok: false, error: "Integridade do backup comprometida (SHA-256 inválido). Restauração bloqueada." };
    }
    try {
      const adapters = JSON.parse(await fs.promises.readFile(netPath, "utf8"));
      let restored = 0;
      const errors = [];
      for (const ad of Array.isArray(adapters) ? adapters : []) {
        const ifIndex = Number(ad?.interfaceIndex);
        if (!Number.isInteger(ifIndex) || ifIndex <= 0) continue;
        const dnsList = (Array.isArray(ad.dnsV4) ? ad.dnsV4 : Array.isArray(ad.dns) ? ad.dns : [])
          .map((ip) => String(ip || "").trim())
          .filter((ip) => /^(?:\d{1,3}\.){3}\d{1,3}$/.test(ip));

        try {
          const psCmd = dnsList.length > 0
            ? `Set-DnsClientServerAddress -InterfaceIndex ${ifIndex} -ServerAddresses @('${dnsList.join("','")}') -ErrorAction Stop`
            : `Set-DnsClientServerAddress -InterfaceIndex ${ifIndex} -ResetServerAddresses -ErrorAction Stop`;
          await execFileAsync(
            getPowerShellPath(),
            ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", psCmd],
            { windowsHide: true, timeout: 10_000 }
          );
          restored++;
        } catch (e) {
          errors.push(`${ad.alias || ifIndex}: ${e?.message || "erro"}`);
        }
      }
      success = errors.length === 0;
      message = success
        ? `DNS/rede de ${restored} adaptador(es) restaurados com sucesso.`
        : `Restauração de rede com ${errors.length} erro(s).`;
    } catch (e) {
      message = `Erro ao restaurar snapshot de rede: ${e?.message || String(e)}`;
    }
  }

  await writeAuditLog({
    timestamp: new Date().toISOString(),
    type: "BACKUP_RESTORE_ITEM",
    target: `${path.basename(safeFolder)}:${category}`,
    status: success ? "1" : "0",
    message,
  });

  return { ok: success, message };
}

// Confira todas as categorias antes do primeiro comando que modifica o Windows.
// A verificação individual continua em vigor durante a execução.
async function checkFullRestore(folder) {
  const integrity = await verifyBackupIntegrity(folder);
  if (!integrity.valid) throw new Error("Backup incompleto ou com falha de integridade.");
  const read = async (file) => JSON.parse(await fs.promises.readFile(path.join(folder, file), "utf8"));
  const manifest = await read("manifest.json");
  const item = (category) => manifest.items.find((entry) => entry.category === category);
  if (!Array.isArray(item("registry")?.files) || !item("registry").files.length) {
    throw new Error("Backup incompleto. Crie um novo backup.");
  }
  const power = item("power");
  if (power?.file !== "power-scheme.json" || !UUID_REGEX.test(power.guid) ||
      (await read(power.file)).activeGuid !== power.guid) {
    throw new Error("Plano de energia ausente ou inválido.");
  }
  for (const [category, label] of [["services", "serviços"], ["network", "rede"]]) {
    const file = category + "-snapshot.json";
    if (item(category)?.file !== file) throw new Error(`Dados de ${label} ausentes.`);
    const rows = await read(file);
    if (!Array.isArray(rows) || !rows.length) throw new Error(`Dados de ${label} vazios ou inválidos.`);
  }
}

async function restoreFullBackup(backupFolder, options = {}) {
  const rootDir = options.customDir || getDefaultBackupDir();
  try {
    const folder = await assertRealPathInsideRoot(backupFolder, rootDir, false);
    await checkFullRestore(folder);
  } catch (err) {
    return { ok: false, results: [], error: `Restauração não iniciada. ${err.message}` };
  }
  const categories = ["registry", "services", "power", "network"];
  const results = [];

  for (const cat of categories) {
    const res = await restoreBackupItem(backupFolder, cat, options);
    results.push({ category: cat, ...res });
  }

  const allOk = results.every((r) => r.ok);

  await writeAuditLog({
    timestamp: new Date().toISOString(),
    type: "BACKUP_RESTORE_FULL",
    target: path.basename(backupFolder),
    status: allOk ? "1" : "0",
    message: `Restauração completa do backup ${path.basename(backupFolder)}: ${allOk ? "Concluída com sucesso" : "Parcialmente concluída"}`,
  });

  return {
    ok: allOk, results,
    error: allOk ? undefined : "Restauração incompleta. " +
      results.filter((r) => !r.ok).map((r) => r.error || r.message).join(" "),
  };
}

// 10. Exclusão estritamente confinada de um Backup
async function deleteBackup(backupFolder, options = {}) {
  const rootDir = options.customDir || getDefaultBackupDir();
  let safeFolder;
  try {
    safeFolder = await assertRealPathInsideRoot(backupFolder, rootDir, false);
  } catch (err) {
    return { ok: false, error: err.message };
  }

  const baseName = path.basename(safeFolder);
  if (!baseName.startsWith("backup_")) {
    return { ok: false, error: "Caminho de exclusão inválido por segurança." };
  }

  try {
    await fs.promises.rm(safeFolder, { recursive: true, force: true });
    await writeAuditLog({
      timestamp: new Date().toISOString(),
      type: "BACKUP_DELETE",
      target: baseName,
      status: "1",
      message: `Backup ${baseName} excluído pelo usuário.`,
    });
    return { ok: true, deleted: baseName };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
}

async function openBackupFolder(folder, appInstance) {
  const { shell } = require("electron");
  const rootDir = getDefaultBackupDir(appInstance);
  const targetDir = folder ? assertInsideBackupRoot(folder, rootDir, true) : rootDir;
  await fs.promises.mkdir(targetDir, { recursive: true });
  await shell.openPath(targetDir);
  return { ok: true, path: targetDir };
}

module.exports = {
  getDefaultBackupDir,
  assertInsideBackupRoot,
  createFullBackup,
  verifyBackupIntegrity,
  listBackups,
  restoreBackupItem,
  restoreFullBackup,
  deleteBackup,
  createSystemRestorePoint,
  openBackupFolder,
  registerBackupHandlers: (ipcMain, appInstance) => {
    if (appInstance) electronAppRef = appInstance;

    ipcMain.handle("backup:open-folder", async (_e, payload = {}) => {
      try {
        return await openBackupFolder(payload?.folder, appInstance);
      } catch (err) {
        return { ok: false, error: String(err?.message || err) };
      }
    });

    ipcMain.handle("backup:create-full", async (_e, payload = {}) => {
      return createFullBackup({ createRestorePoint: Boolean(payload?.createRestorePoint) });
    });

    ipcMain.handle("backup:list", async () => {
      return { ok: true, backups: await listBackups(), defaultDir: getDefaultBackupDir(appInstance) };
    });

    ipcMain.handle("backup:verify-integrity", async (_e, payload = {}) => {
      if (!payload?.folder) return { ok: false, error: "Pasta do backup não informada." };
      try {
        const safeFolder = assertInsideBackupRoot(payload.folder, getDefaultBackupDir(appInstance), false);
        return { ok: true, integrity: await verifyBackupIntegrity(safeFolder) };
      } catch (err) {
        return { ok: false, error: err.message };
      }
    });

    ipcMain.handle("backup:restore-item", async (_e, payload = {}) => {
      if (!payload?.folder || !payload?.category) return { ok: false, error: "Parâmetros insuficientes." };
      try {
        return await restoreBackupItem(payload.folder, payload.category);
      } catch (err) {
        return { ok: false, error: err.message };
      }
    });

    ipcMain.handle("backup:restore-full", async (_e, payload = {}) => {
      if (!payload?.folder) return { ok: false, error: "Pasta do backup não informada." };
      try {
        return await restoreFullBackup(payload.folder);
      } catch (err) {
        return { ok: false, error: err.message };
      }
    });

    ipcMain.handle("backup:delete", async (_e, payload = {}) => {
      if (!payload?.folder) return { ok: false, error: "Pasta do backup não informada." };
      return deleteBackup(payload.folder);
    });

    ipcMain.handle("backup:create-restore-point", async (_e, payload = {}) => {
      return createSystemRestorePoint(payload?.description || "Raul Otimizacao Ponto de Restauracao Manual");
    });
  },
};
