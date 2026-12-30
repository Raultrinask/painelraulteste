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
const MAX_BACKUP_FILE_BYTES = 16 * 1024 * 1024;
const MAX_MANIFEST_BYTES = 16 * 1024;
const MAX_SIGNATURE_BYTES = 8 * 1024;
const BACKUP_SIGNATURE_FILE = "manifest.sig";
const BACKUP_SIGNATURE_ALGORITHM = "RSASSA-PKCS1-v1_5-SHA256";
const BACKUP_CERT_SUBJECT = "CN=Raul Otimizacao Backup Manifest";
const BACKUP_KEY_SDDL = "O:BAG:BAD:P(A;;FA;;;SY)(A;;FA;;;BA)";
const BACKUP_DIRECTORY_SDDL = "O:BAG:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)";
const PROTECTED_PATH_SEGMENT = /^[A-Za-z0-9_-]{1,96}$/;
const REGISTRY_EXPORT_ROOTS = Object.freeze({
  "systemprofile.reg": "HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile",
  "gamebar-dvr.reg": "HKEY_CURRENT_USER\\System\\GameConfigStore",
  "gamedvr-user.reg": "HKEY_CURRENT_USER\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\GameDVR",
  "desktop-effects.reg": "HKEY_CURRENT_USER\\Control Panel\\Desktop",
  "explorer-advanced.reg": "HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced",
  "priority-control.reg": "HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Control\\PriorityControl",
  "tcp-parameters.reg": "HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters",
});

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

// Bound reads before allocating memory; consume only regular files.
async function readBoundedFile(filePath, maxBytes) {
  const info = await fs.promises.lstat(filePath);
  if (!info.isFile() || info.isSymbolicLink()) throw new Error("Arquivo de backup inválido.");
  const handle = await fs.promises.open(filePath, "r");
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > maxBytes) throw new Error("Arquivo de backup excede o limite permitido.");
    const bytes = Buffer.alloc(stat.size);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) throw new Error("Arquivo de backup alterado durante a leitura.");
      offset += bytesRead;
    }
    if ((await handle.read(Buffer.alloc(1), 0, 1, offset)).bytesRead) {
      throw new Error("Arquivo de backup alterado durante a leitura.");
    }
    return bytes;
  } finally {
    await handle.close();
  }
}

async function calculateFileSha256(filePath) {
  try {
    const buffer = await readBoundedFile(filePath, MAX_BACKUP_FILE_BYTES);
    return crypto.createHash("sha256").update(buffer).digest("hex");
  } catch (_) {
    return null;
  }
}

function calculateBufferSha256(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

// A mensagem do execFile traz o script inteiro; mostra só o motivo.
function describeCommandError(err) {
  if (err?.killed) return "o Windows demorou demais para responder";
  const line = String(err?.stderr || "").split(/\r?\n/).map((l) => l.trim()).find(Boolean);
  return (line || (err?.cmd ? "comando do Windows falhou" : err?.message) || String(err)).slice(0, 300);
}

async function runPowerShellJson(script, env, runner = execFileAsync) {
  const executable = getPowerShellPath();
  if (!path.isAbsolute(executable)) {
    throw new Error("Não foi possível localizar o Windows PowerShell do sistema.");
  }
  // Do not inherit PowerShell 7 or user-writable module search paths.
  const { stdout } = await runner(
    executable,
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
    { windowsHide: true, timeout: 45_000, env: {
      ...process.env, ...env, PSModulePath: path.join(path.dirname(executable), "Modules"),
    } }
  ).catch((err) => { throw new Error(describeCommandError(err)); });
  const lastLine = String(stdout || "").trim().split(/\r?\n/).filter(Boolean).at(-1);
  if (!lastLine) throw new Error("O Windows não retornou o resultado criptográfico esperado.");
  return JSON.parse(lastLine);
}

async function signManifestBytesWindows(manifestBytes, context) {
  return runPowerShellJson(`
    $ErrorActionPreference = 'Stop'
    $subject = $env:RAUL_BACKUP_CERT_SUBJECT
    $now = Get-Date
    $cert = Get-ChildItem -Path Cert:\\LocalMachine\\My | Where-Object {
      $_.Subject -eq $subject -and $_.HasPrivateKey -and $_.NotBefore -le $now -and $_.NotAfter -gt $now
    } | Sort-Object NotAfter -Descending | Select-Object -First 1
    if (-not $cert) {
      $keyAcl = New-Object System.Security.AccessControl.FileSecurity
      $keyAcl.SetSecurityDescriptorSddlForm($env:RAUL_BACKUP_KEY_SDDL)
      $certificateOptions = @{
        Subject = $subject
        CertStoreLocation = 'Cert:\\LocalMachine\\My'
        KeyAlgorithm = 'RSA'
        KeyLength = 3072
        HashAlgorithm = 'SHA256'
        KeyExportPolicy = 'NonExportable'
        KeyUsage = 'DigitalSignature'
        NotAfter = $now.AddYears(20)
        SecurityDescriptor = $keyAcl
      }
      $cert = New-SelfSignedCertificate @certificateOptions
    }
    $bytes = [Convert]::FromBase64String($env:RAUL_BACKUP_MANIFEST)
    $rsa = [System.Security.Cryptography.X509Certificates.RSACertificateExtensions]::GetRSAPrivateKey($cert)
    try {
      $signature = $rsa.SignData(
        $bytes,
        [System.Security.Cryptography.HashAlgorithmName]::SHA256,
        [System.Security.Cryptography.RSASignaturePadding]::Pkcs1
      )
      [PSCustomObject]@{
        ok = $true
        thumbprint = $cert.Thumbprint
        signature = [Convert]::ToBase64String($signature)
      } | ConvertTo-Json -Compress
    } finally {
      if ($rsa) { $rsa.Dispose() }
    }
  `, {
    RAUL_BACKUP_CERT_SUBJECT: BACKUP_CERT_SUBJECT,
    RAUL_BACKUP_KEY_SDDL: BACKUP_KEY_SDDL,
    RAUL_BACKUP_MANIFEST: manifestBytes.toString("base64"),
  }, context.securityExecFileAsync);
}

async function verifyManifestBytesWindows(manifestBytes, signature, context) {
  const result = await runPowerShellJson(`
    $ErrorActionPreference = 'Stop'
    $thumbprint = $env:RAUL_BACKUP_CERT_THUMBPRINT
    $cert = Get-ChildItem -Path Cert:\\LocalMachine\\My | Where-Object {
      $_.Thumbprint -eq $thumbprint -and $_.Subject -eq $env:RAUL_BACKUP_CERT_SUBJECT
    } | Select-Object -First 1
    if (-not $cert) {
      [PSCustomObject]@{ valid = $false } | ConvertTo-Json -Compress
      exit 0
    }
    $bytes = [Convert]::FromBase64String($env:RAUL_BACKUP_MANIFEST)
    $signature = [Convert]::FromBase64String($env:RAUL_BACKUP_SIGNATURE)
    $rsa = [System.Security.Cryptography.X509Certificates.RSACertificateExtensions]::GetRSAPublicKey($cert)
    try {
      $valid = $rsa.VerifyData(
        $bytes,
        $signature,
        [System.Security.Cryptography.HashAlgorithmName]::SHA256,
        [System.Security.Cryptography.RSASignaturePadding]::Pkcs1
      )
      [PSCustomObject]@{ valid = $valid } | ConvertTo-Json -Compress
    } finally {
      if ($rsa) { $rsa.Dispose() }
    }
  `, {
    RAUL_BACKUP_CERT_SUBJECT: BACKUP_CERT_SUBJECT,
    RAUL_BACKUP_CERT_THUMBPRINT: signature.certificateThumbprint.toUpperCase(),
    RAUL_BACKUP_MANIFEST: manifestBytes.toString("base64"),
    RAUL_BACKUP_SIGNATURE: signature.signature,
  }, context.securityExecFileAsync);
  return result?.valid === true;
}

async function prepareProtectedWindowsPath(segments, requireNewFrom, context) {
  if (!Array.isArray(segments) || !segments.length ||
      segments.some((segment) => !PROTECTED_PATH_SEGMENT.test(segment)) ||
      !Number.isInteger(requireNewFrom) || requireNewFrom < 0 || requireNewFrom > segments.length) {
    throw new Error("Identidade de diretório protegido inválida.");
  }
  const result = await runPowerShellJson(`
    $ErrorActionPreference = 'Stop'
    $sections = [System.Security.AccessControl.AccessControlSections]::Owner -bor
      [System.Security.AccessControl.AccessControlSections]::Group -bor
      [System.Security.AccessControl.AccessControlSections]::Access
    $expected = New-Object System.Security.AccessControl.DirectorySecurity
    $expected.SetSecurityDescriptorSddlForm($env:RAUL_BACKUP_DIRECTORY_SDDL)
    $expectedSddl = $expected.GetSecurityDescriptorSddlForm($sections)

    function Assert-TrustedDirectory([string]$candidate) {
      $item = Get-Item -LiteralPath $candidate -Force -ErrorAction Stop
      if (-not $item.PSIsContainer -or (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0)) {
        throw "O caminho protegido contém redirecionamento ou não é um diretório."
      }
      $actual = [IO.Directory]::GetAccessControl($candidate, $sections)
      if (-not $actual.AreAccessRulesProtected -or
          $actual.GetSecurityDescriptorSddlForm($sections) -ne $expectedSddl) {
        throw "O proprietário ou a DACL do diretório protegido não é confiável."
      }
    }

    function New-TrustedDirectory([string]$candidate, [bool]$mustBeNew) {
      if (Test-Path -LiteralPath $candidate) {
        if ($mustBeNew) { throw "O diretório protegido temporário já existe." }
      } else {
        $null = [IO.Directory]::CreateDirectory($candidate, $expected)
      }
      Assert-TrustedDirectory $candidate
    }

    $commonData = [Environment]::GetFolderPath([Environment+SpecialFolder]::CommonApplicationData)
    if ([string]::IsNullOrWhiteSpace($commonData) -or -not [IO.Path]::IsPathRooted($commonData)) {
      throw "O Windows não informou o diretório de dados compartilhados."
    }
    $commonData = [IO.Path]::GetFullPath($commonData)
    $commonItem = Get-Item -LiteralPath $commonData -Force -ErrorAction Stop
    if (-not $commonItem.PSIsContainer -or (($commonItem.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0)) {
      throw "O diretório de dados compartilhados do Windows não é confiável."
    }

    $appRoot = Join-Path $commonData 'Raul Otimizacao Secure'
    New-TrustedDirectory $appRoot $false
    $current = $appRoot
    $segments = @((ConvertFrom-Json ([Text.Encoding]::UTF8.GetString(
      [Convert]::FromBase64String($env:RAUL_BACKUP_PATH_SEGMENTS)
    ))))
    $newFrom = [int]$env:RAUL_BACKUP_REQUIRE_NEW_FROM
    for ($index = 0; $index -lt $segments.Count; $index++) {
      $segment = [string]$segments[$index]
      if ($segment -notmatch '^[A-Za-z0-9_-]{1,96}$') { throw "Segmento de diretório protegido inválido." }
      $current = Join-Path $current $segment
      New-TrustedDirectory $current ($index -ge $newFrom)
    }
    [PSCustomObject]@{ ok = $true; path = $current } | ConvertTo-Json -Compress
  `, {
    RAUL_BACKUP_DIRECTORY_SDDL: BACKUP_DIRECTORY_SDDL,
    RAUL_BACKUP_PATH_SEGMENTS: Buffer.from(JSON.stringify(segments), "utf8").toString("base64"),
    RAUL_BACKUP_REQUIRE_NEW_FROM: String(requireNewFrom),
  }, context.securityExecFileAsync);
  if (!result?.ok || typeof result.path !== "string" || !path.isAbsolute(result.path)) {
    throw new Error("O Windows não confirmou o diretório protegido.");
  }
  return result.path;
}

const productionSecurityContext = Object.freeze({
  authenticationAvailable: process.platform === "win32",
  protectedStaging: process.platform === "win32",
  execFileAsync,
  securityExecFileAsync: execFileAsync,
  auditLog: writeAuditLog,
  signManifestBytes: signManifestBytesWindows,
  verifyManifestBytes: verifyManifestBytesWindows,
  prepareProtectedPath: prepareProtectedWindowsPath,
});

async function signBackupManifest(backupFolder, context = productionSecurityContext) {
  if (!context.authenticationAvailable) {
    return { ok: false, authenticated: false, reason: "Assinatura de backup indisponível nesta plataforma." };
  }
  try {
    const manifestBytes = await readBoundedFile(path.join(backupFolder, "manifest.json"), MAX_MANIFEST_BYTES);
    const result = await context.signManifestBytes(manifestBytes, context);
    if (!result?.ok || !/^[0-9A-F]{40}$/i.test(String(result.thumbprint || "")) ||
        typeof result.signature !== "string" || !result.signature) {
      throw new Error("Assinatura de manifesto inválida.");
    }
    await fs.promises.writeFile(path.join(backupFolder, BACKUP_SIGNATURE_FILE), JSON.stringify({
      version: 1,
      algorithm: BACKUP_SIGNATURE_ALGORITHM,
      certificateThumbprint: result.thumbprint.toUpperCase(),
      signature: result.signature,
    }, null, 2), { encoding: "utf8", mode: 0o600 });
    return { ok: true, authenticated: true };
  } catch (err) {
    return { ok: false, authenticated: false, reason: err?.message || String(err) };
  }
}

async function loadAuthenticatedManifest(backupFolder, context = productionSecurityContext) {
  let manifestBytes;
  try {
    manifestBytes = await readBoundedFile(path.join(backupFolder, "manifest.json"), MAX_MANIFEST_BYTES);
  } catch (_) {
    return { valid: false, reason: "Manifesto não encontrado" };
  }

  if (!context.authenticationAvailable) {
    return { valid: false, authenticated: false, reason: "Backups sem autenticação não podem ser restaurados nesta plataforma." };
  }

  try {
    const signature = JSON.parse((await readBoundedFile(path.join(backupFolder, BACKUP_SIGNATURE_FILE), MAX_SIGNATURE_BYTES)).toString("utf8"));
    if (signature?.version !== 1 || signature?.algorithm !== BACKUP_SIGNATURE_ALGORITHM ||
        !/^[0-9A-F]{40}$/i.test(String(signature?.certificateThumbprint || "")) ||
        typeof signature?.signature !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(signature.signature)) {
      return { valid: false, reason: "Manifesto sem assinatura confiável. Crie um novo backup." };
    }
    if (!(await context.verifyManifestBytes(manifestBytes, signature, context))) {
      return { valid: false, reason: "Assinatura do manifesto inválida. Restauração bloqueada." };
    }
    const manifest = JSON.parse(manifestBytes.toString("utf8"));
    if (manifest?.backupId !== path.basename(backupFolder) || !Array.isArray(manifest?.items)) {
      return { valid: false, reason: "Identidade ou estrutura do manifesto inválida. Restauração bloqueada." };
    }
    return { valid: true, authenticated: true, manifest, manifestBytes };
  } catch (err) {
    return { valid: false, reason: `Não foi possível autenticar o manifesto: ${err?.message || String(err)}` };
  }
}

function decodeRegistryExport(buffer) {
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return buffer.subarray(2).toString("utf16le");
  }
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return buffer.subarray(3).toString("utf8");
  }
  return buffer.toString("utf8");
}

function validateRegistryExport(fileName, buffer, roots = REGISTRY_EXPORT_ROOTS) {
  const expectedRoot = Object.hasOwn(roots, fileName) ? roots[fileName] : null;
  if (!expectedRoot || !Buffer.isBuffer(buffer) || buffer.length === 0 || buffer.length > 16 * 1024 * 1024) {
    return { ok: false, error: "Arquivo de registro fora do escopo permitido." };
  }
  const text = decodeRegistryExport(buffer);
  if (text.includes("\0")) return { ok: false, error: "Codificação de registro inválida." };
  const physicalLines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const logicalLines = [];
  for (let i = 0; i < physicalLines.length; i++) {
    let line = physicalLines[i].trim();
    while (line.endsWith("\\")) {
      if (++i >= physicalLines.length) return { ok: false, error: "Continuação de registro incompleta." };
      line = line.slice(0, -1) + physicalLines[i].trim();
    }
    logicalLines.push(line);
  }
  const first = logicalLines.findIndex((line) => line && !line.startsWith(";"));
  if (first < 0 || logicalLines[first] !== "Windows Registry Editor Version 5.00") {
    return { ok: false, error: "Cabeçalho de exportação do registro inválido." };
  }
  let sectionSeen = false;
  for (const line of logicalLines.slice(first + 1)) {
    if (!line || line.startsWith(";")) continue;
    const section = line.match(/^\[([^\]]+)\]$/);
    if (section) {
      const registryPath = section[1];
      if (registryPath.startsWith("-") ||
          !(registryPath.toLowerCase() === expectedRoot.toLowerCase() ||
            registryPath.toLowerCase().startsWith(expectedRoot.toLowerCase() + "\\"))) {
        return { ok: false, error: "Exportação contém chave fora da raiz autorizada." };
      }
      sectionSeen = true;
      continue;
    }
    if (!sectionSeen) return { ok: false, error: "Valor de registro sem chave autorizada." };
    const assignment = line.match(/^(?:@|"(?:[^"\\]|\\.)*")=(.*)$/);
    if (!assignment || assignment[1] === "-" ||
        !/^(?:"(?:[^"\\]|\\.)*"|dword:[0-9a-f]{8}|hex(?:(?:\((?:2|7|b)\)))?:(?:[0-9a-f]{2}(?:,[0-9a-f]{2})*)?)$/i.test(assignment[1])) {
      return { ok: false, error: "Exportação contém tipo ou operação de registro não autorizada." };
    }
  }
  return sectionSeen ? { ok: true } : { ok: false, error: "Exportação sem chave de registro." };
}

async function stageRegistryExport(fileName, bytes, context = productionSecurityContext) {
  if (!context.protectedStaging) throw new Error("Área protegida de restauração indisponível.");
  const stageName = `restore-${crypto.randomBytes(16).toString("hex")}`;
  const stageDir = await context.prepareProtectedPath(["registry-restore-staging", stageName], 1, context);
  const stageFile = path.join(stageDir, fileName);
  await fs.promises.writeFile(stageFile, bytes, { flag: "wx", mode: 0o600 });
  return { stageDir, stageFile };
}

async function readVerifiedBackupFile(filePath, backupFolder, expectedHash) {
  const realPath = await assertRealPathInsideRoot(filePath, backupFolder, false);
  const bytes = await readBoundedFile(realPath, MAX_BACKUP_FILE_BYTES);
  if (!expectedHash || calculateBufferSha256(bytes) !== expectedHash) {
    throw new Error("Integridade do backup comprometida (SHA-256 inválido). Restauração bloqueada.");
  }
  return { realPath, bytes };
}

// 1. Criação de Ponto de Restauração do Windows (sem interpolação em string PS)
async function createSystemRestorePoint(description = "Raul Otimizacao Backup Inicial", context = productionSecurityContext) {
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
    const { stdout } = await context.execFileAsync(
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
  } catch (err) {
    if (err?.killed) return { available: false, message: "O Windows demorou demais para responder." };
    return {
      available: false,
      message: "A Proteção do Sistema (Restauração do Windows) está desativada ou não tem suporte nesta edição.",
    };
  }
}

// 2. Exportação assíncrona de Chaves de Registro
async function exportRegistryKeys(backupFolder, context = productionSecurityContext) {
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
      await context.execFileAsync("reg.exe", ["export", item.key, dest, "/y"], {
        windowsHide: true,
        timeout: 15_000,
      });
      const stat = await fs.promises.stat(dest).catch(() => null);
      if (stat && stat.size > 0) {
        const sha256 = await calculateFileSha256(dest);
        results.push({ name: item.name, ok: true, sha256 });
      } else {
        results.push({ name: item.name, ok: false, error: "Chave inexistente ou vazia" });
      }
    } catch (e) {
      results.push({ name: item.name, ok: false, error: describeCommandError(e) });
    }
  }
  return results;
}

// 3. Snapshot de Serviços
async function snapshotServices(backupFolder, context = productionSecurityContext) {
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
        # O registro responde mesmo com o WMI parado ou travado.
        $start = (Get-ItemProperty -LiteralPath "HKLM:\\SYSTEM\\CurrentControlSet\\Services\\$n" -ErrorAction SilentlyContinue).Start
        $list += [PSCustomObject]@{
          name = $s.Name
          displayName = $s.DisplayName
          status = [string]$s.Status
          startType = switch ($start) { 2 { "Auto" } 3 { "Manual" } 4 { "Disabled" } default { "Unknown" } }
        }
      }
    }
    ConvertTo-Json -InputObject @($list) -Depth 4 -Compress
  `;

  try {
    const { stdout } = await context.execFileAsync(
      getPowerShellPath(),
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", psScript],
      { windowsHide: true, timeout: 30_000 }
    );
    const parsed = JSON.parse(String(stdout || "[]").trim());
    const arr = Array.isArray(parsed) ? parsed : [parsed];
    const filePath = path.join(backupFolder, "services-snapshot.json");
    await fs.promises.writeFile(filePath, JSON.stringify(arr, null, 2), "utf8");
    const sha256 = await calculateFileSha256(filePath);
    return { ok: true, path: filePath, count: arr.length, sha256 };
  } catch (e) {
    return { ok: false, error: describeCommandError(e) };
  }
}

// 4. Snapshot de Esquema de Energia Ativo
async function snapshotPower(backupFolder, context = productionSecurityContext) {
  try {
    const { stdout } = await context.execFileAsync("powercfg.exe", ["/getactivescheme"], {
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
    return { ok: false, error: describeCommandError(e) };
  }
}

// 5. Snapshot de Configurações de Rede
async function snapshotNetwork(backupFolder, context = productionSecurityContext) {
  const psScript = `
    $ErrorActionPreference = 'SilentlyContinue'
    [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
    # .NET e registro: Get-NetIPConfiguration depende do WMI e falha junto com ele.
    function Get-StaticDns([string]$stack, [string]$id) {
      $key = Get-ItemProperty -LiteralPath "HKLM:\\SYSTEM\\CurrentControlSet\\Services\\$stack\\Parameters\\Interfaces\\$id" -ErrorAction SilentlyContinue
      $value = if ($key.NameServer) { $key.NameServer } else { $key.ProfileNameServer }
      @(([string]$value) -split '[,;\\s]+' | Where-Object { $_ })
    }
    $list = @()
    foreach ($nic in [Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {
      if ("$($nic.NetworkInterfaceType)" -match 'Loopback|Tunnel|Ppp') { continue }
      $ip = $nic.GetIPProperties()
      $index = $null
      try { $index = $ip.GetIPv4Properties().Index } catch { try { $index = $ip.GetIPv6Properties().Index } catch {} }
      if (-not $index) { continue }
      $list += [PSCustomObject]@{
        interfaceIndex = [int]$index
        alias = [string]$nic.Name
        ipv4 = [string]($ip.UnicastAddresses | Where-Object { "$($_.Address.AddressFamily)" -eq 'InterNetwork' } | Select-Object -First 1).Address
        gateway = [string]($ip.GatewayAddresses | Where-Object { "$($_.Address.AddressFamily)" -eq 'InterNetwork' } | Select-Object -First 1).Address
        # Só DNS definido à mão. Lista vazia significa automático (DHCP).
        dnsV4 = @(Get-StaticDns 'Tcpip' $nic.Id)
        dnsV6 = @(Get-StaticDns 'Tcpip6' $nic.Id)
      }
    }
    ConvertTo-Json -InputObject @($list) -Depth 5 -Compress
  `;

  try {
    const { stdout } = await context.execFileAsync(
      getPowerShellPath(),
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", psScript],
      { windowsHide: true, timeout: 30_000 }
    );
    const parsed = JSON.parse(String(stdout || "[]").trim());
    const arr = Array.isArray(parsed) ? parsed : [parsed];
    const filePath = path.join(backupFolder, "network-snapshot.json");
    await fs.promises.writeFile(filePath, JSON.stringify(arr, null, 2), "utf8");
    const sha256 = await calculateFileSha256(filePath);
    return { ok: true, path: filePath, count: arr.length, sha256 };
  } catch (e) {
    return { ok: false, error: describeCommandError(e) };
  }
}

// 6. Criação de Backup Completo Pré-Otimização
async function createFullBackup(options = {}, context = productionSecurityContext) {
  const startTime = Date.now();
  const baseDir = options.customDir || getDefaultBackupDir();
  const backupId = `backup_${Date.now()}_${crypto.randomBytes(8).toString("hex")}`;
  const backupFolder = path.join(baseDir, backupId);
  let workFolder;
  let protectedStageParent;

  if (context.protectedStaging && context.authenticationAvailable) {
    try {
      const stageName = `create-${crypto.randomBytes(16).toString("hex")}`;
      workFolder = await context.prepareProtectedPath(
        ["backup-creation-staging", stageName, backupId], 1, context
      );
      protectedStageParent = path.dirname(workFolder);
    } catch (err) {
      return {
        ok: false,
        error: `Não foi possível preparar a área protegida do backup: ${err?.message || String(err)}`,
        backupId,
        folder: backupFolder,
      };
    }
  } else {
    return {
      ok: false,
      error: "A criação de backups autenticados exige a proteção criptográfica e de diretórios do Windows.",
      backupId,
      folder: backupFolder,
    };
  }

  try {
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

    const regResults = await exportRegistryKeys(workFolder, context);
    manifest.items.push({
      category: "registry",
      files: regResults.filter((r) => r.ok),
      failures: regResults.filter((r) => !r.ok),
    });

    const servResult = await snapshotServices(workFolder, context);
    if (servResult.ok) {
      manifest.items.push({
        category: "services",
        file: "services-snapshot.json",
        sha256: servResult.sha256,
        count: servResult.count,
      });
    }

    const powerResult = await snapshotPower(workFolder, context);
    if (powerResult.ok) {
      manifest.items.push({
        category: "power",
        file: "power-scheme.json",
        sha256: powerResult.sha256,
        guid: powerResult.guid,
      });
    }

    const netResult = await snapshotNetwork(workFolder, context);
    if (netResult.ok) {
      manifest.items.push({
        category: "network",
        file: "network-snapshot.json",
        sha256: netResult.sha256,
        count: netResult.count,
      });
    }

    if (options.createRestorePoint) {
      manifest.restorePoint = await createSystemRestorePoint(`Raul Otimizacao Baseline ${backupId}`, context);
    }

    const missing = [
      [regResults.some((r) => r.ok), "registro", regResults[0]],
      [servResult.count > 0, "serviços", servResult],
      [UUID_REGEX.test(powerResult.guid || ""), "plano de energia", powerResult],
      [netResult.count > 0, "rede", netResult],
    ].filter(([done]) => !done)
      .map(([, label, result]) => `${label} (${result?.error || "nenhum dado encontrado"})`);
    const complete = missing.length === 0;
    manifest.status = complete ? "completed" : "incomplete";
    manifest.durationMs = Date.now() - startTime;

    const manifestPath = path.join(workFolder, "manifest.json");
    await fs.promises.writeFile(manifestPath, JSON.stringify(manifest, null, 2), "utf8");

    let signature = await signBackupManifest(workFolder, context);
    let integrity = signature.ok
      ? await verifyBackupIntegrity(workFolder, context)
      : { valid: false, authenticated: false, reason: signature.reason };
    let ok = complete && signature.ok && integrity.valid;
    let error = ok ? undefined
      : !complete ? `Backup incompleto. Não foi possível ler: ${missing.join(", ")}. Tente de novo antes de alterar o sistema.`
      : `O backup foi lido, mas não passou na verificação: ${integrity.reason || "arquivos alterados"}. Tente de novo antes de alterar o sistema.`;
    if (!ok && complete) {
      manifest.status = "incomplete";
      await fs.promises.writeFile(manifestPath, JSON.stringify(manifest, null, 2), "utf8");
      signature = await signBackupManifest(workFolder, context);
      integrity = signature.ok
        ? await verifyBackupIntegrity(workFolder, context)
        : { valid: false, authenticated: false, reason: signature.reason };
    }
    manifest.manifestSha256 = await calculateFileSha256(manifestPath);

    if (workFolder !== backupFolder) {
      try {
        await fs.promises.mkdir(baseDir, { recursive: true });
        await fs.promises.cp(workFolder, backupFolder, { recursive: true, force: false, errorOnExist: true });
        integrity = await verifyBackupIntegrity(backupFolder, context);
        if (ok && !integrity.valid) {
          ok = false;
          error = "A cópia publicada do backup não passou pela verificação final. Restauração bloqueada.";
        }
      } catch (err) {
        ok = false;
        error = `Não foi possível publicar o backup assinado: ${err?.message || String(err)}`;
        integrity = { valid: false, authenticated: false, reason: error };
      }
    }

    await context.auditLog({
      timestamp: manifest.timestamp,
      type: "BACKUP_CREATE",
      target: backupId,
      status: ok ? "1" : "0",
      message: error || `Backup ${backupId} criado e verificado.`,
    });

    return { ok, error, backupId, folder: backupFolder, manifest, integrity };
  } catch (err) {
    return { ok: false, error: err?.message || String(err), backupId, folder: backupFolder };
  } finally {
    if (protectedStageParent) {
      await fs.promises.rm(protectedStageParent, { recursive: true, force: true }).catch(() => {});
    }
  }
}

// 7. Verificação de Integridade de um Backup (assíncrona)
async function verifyBackupIntegrity(backupFolder, context = productionSecurityContext) {
  try {
    const authenticity = await loadAuthenticatedManifest(backupFolder, context);
    if (!authenticity.valid) {
      return { valid: false, authenticated: false, reason: authenticity.reason };
    }
    const manifest = authenticity.manifest;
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
      valid: manifest.status === "completed" && corruptedFiles.length === 0 && verifiedFiles.length > 0,
      authenticated: authenticity.authenticated,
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
async function listBackups(customDir, context = productionSecurityContext) {
  const baseDir = customDir || getDefaultBackupDir();
  try {
    const entries = await fs.promises.readdir(baseDir, { withFileTypes: true });
    const backups = [];

    for (const ent of entries) {
      if (ent.isDirectory() && ent.name.startsWith("backup_")) {
        const folder = path.join(baseDir, ent.name);
        const manifestPath = path.join(folder, "manifest.json");
        try {
          const manifestRaw = (await readBoundedFile(manifestPath, MAX_MANIFEST_BYTES)).toString("utf8");
          const manifest = JSON.parse(manifestRaw);
          const integrity = await verifyBackupIntegrity(folder, context);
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
async function restoreBackupItem(backupFolder, category, options = {}, context = productionSecurityContext) {
  const rootDir = options.customDir || getDefaultBackupDir();
  const safeFolder = await assertRealPathInsideRoot(backupFolder, rootDir, false);
  if (!path.basename(safeFolder).startsWith("backup_")) {
    return { ok: false, error: "Pasta de backup inválida." };
  }

  const authenticity = await loadAuthenticatedManifest(safeFolder, context);
  if (!authenticity.valid) {
    return { ok: false, error: authenticity.reason || "Manifesto não autenticado. Restauração bloqueada." };
  }
  const manifest = authenticity.manifest;

  const catItem = (manifest.items || []).find((i) => i.category === category);
  if (!catItem) return { ok: false, error: `Categoria ${category} não encontrada no backup.` };

  let success = false;
  let message = "";

  if (category === "registry" && Array.isArray(catItem.files)) {
    const validatedPaths = [];
    for (const f of catItem.files) {
      const name = String(f.name || "");
      if (!Object.hasOwn(REGISTRY_EXPORT_ROOTS, name) || path.basename(name) !== name) {
        return { ok: false, error: "Arquivo de registro fora do escopo permitido. Restauração bloqueada." };
      }
      let verified;
      try {
        verified = await readVerifiedBackupFile(path.join(safeFolder, "registry", name), safeFolder, f.sha256);
      } catch (err) {
        return { ok: false, error: err.message };
      }
      const validation = validateRegistryExport(name, verified.bytes);
      if (!validation.ok) return { ok: false, error: `${validation.error} Restauração bloqueada.` };
      validatedPaths.push({ name, bytes: verified.bytes });
    }

    let imported = 0;
    const errors = [];
    for (const entry of validatedPaths) {
      let staged;
      try {
        staged = await stageRegistryExport(entry.name, entry.bytes, context);
        await context.execFileAsync("reg.exe", ["import", staged.stageFile], { windowsHide: true, timeout: 15_000 });
        imported++;
      } catch (e) {
        errors.push(`${entry.name || "reg"}: ${e?.message || "erro"}`);
      } finally {
        if (staged?.stageDir) await fs.promises.rm(staged.stageDir, { recursive: true, force: true }).catch(() => {});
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
      await context.execFileAsync("powercfg.exe", ["/setactive", guid], { windowsHide: true, timeout: 10_000 });
      success = true;
      message = `Plano de energia original (${guid}) reativado.`;
    } catch (e) {
      message = `Falha ao reativar plano de energia: ${e?.message || String(e)}`;
    }
  } else if (category === "services") {
    let serviceBytes;
    try {
      ({ bytes: serviceBytes } = await readVerifiedBackupFile(
        path.join(safeFolder, "services-snapshot.json"), safeFolder, catItem.sha256
      ));
    } catch (err) {
      return { ok: false, error: err.message };
    }
    try {
      const services = JSON.parse(serviceBytes.toString("utf8"));
      let restored = 0;
      const errors = [];
      for (const s of Array.isArray(services) ? services : []) {
        const svcName = String(s?.name || "").trim();
        const startRaw = String(s?.startType || "").toLowerCase();
        if (!SERVICE_NAME_REGEX.test(svcName) || !startRaw || startRaw === "unknown") continue;

        const scMode = startRaw === "disabled" ? "disabled" : startRaw === "manual" ? "demand" : "auto";
        try {
          await context.execFileAsync("sc.exe", ["config", svcName, `start=`, scMode], {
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
    let networkBytes;
    try {
      ({ bytes: networkBytes } = await readVerifiedBackupFile(
        path.join(safeFolder, "network-snapshot.json"), safeFolder, catItem.sha256
      ));
    } catch (err) {
      return { ok: false, error: err.message };
    }
    try {
      const adapters = JSON.parse(networkBytes.toString("utf8"));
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
          await context.execFileAsync(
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

  await context.auditLog({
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
async function checkFullRestore(folder, context = productionSecurityContext) {
  const integrity = await verifyBackupIntegrity(folder, context);
  if (!integrity.valid) throw new Error("Backup incompleto ou com falha de integridade.");
  const authenticity = await loadAuthenticatedManifest(folder, context);
  if (!authenticity.valid) throw new Error("Manifesto não autenticado.");
  const manifest = authenticity.manifest;
  const item = (category) => manifest.items.find((entry) => entry.category === category);
  if (!Array.isArray(item("registry")?.files) || !item("registry").files.length) {
    throw new Error("Backup incompleto. Crie um novo backup.");
  }
  const power = item("power");
  const readItem = async (file, expectedHash) => {
    const { bytes } = await readVerifiedBackupFile(path.join(folder, file), folder, expectedHash);
    return JSON.parse(bytes.toString("utf8"));
  };
  if (power?.file !== "power-scheme.json" || !UUID_REGEX.test(power.guid) ||
      (await readItem(power.file, power.sha256)).activeGuid !== power.guid) {
    throw new Error("Plano de energia ausente ou inválido.");
  }
  for (const [category, label] of [["services", "serviços"], ["network", "rede"]]) {
    const file = category + "-snapshot.json";
    if (item(category)?.file !== file) throw new Error(`Dados de ${label} ausentes.`);
    const rows = await readItem(file, item(category).sha256);
    if (!Array.isArray(rows) || !rows.length) throw new Error(`Dados de ${label} vazios ou inválidos.`);
  }
}

async function restoreFullBackup(backupFolder, options = {}, context = productionSecurityContext) {
  const rootDir = options.customDir || getDefaultBackupDir();
  try {
    const folder = await assertRealPathInsideRoot(backupFolder, rootDir, false);
    await checkFullRestore(folder, context);
  } catch (err) {
    return { ok: false, results: [], error: `Restauração não iniciada. ${err.message}` };
  }
  const categories = ["registry", "services", "power", "network"];
  const results = [];

  for (const cat of categories) {
    const res = await restoreBackupItem(backupFolder, cat, options, context);
    results.push({ category: cat, ...res });
  }

  const allOk = results.every((r) => r.ok);

  await context.auditLog({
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

function createBackupManagerForTests(overrides = {}) {
  const native = overrides.nativeSecurity === true;
  if (native && (process.platform !== "win32" || process.env.GITHUB_ACTIONS !== "true" ||
      process.env.RAUL_TEST_NATIVE_BACKUP !== "1")) {
    throw new Error("Validação criptográfica nativa reservada ao runner Windows isolado.");
  }
  const required = native ? ["execFileAsync"] :
    ["execFileAsync", "signManifestBytes", "verifyManifestBytes", "prepareProtectedPath"];
  if (required.some((name) => typeof overrides[name] !== "function")) {
    throw new TypeError("O adaptador de teste do backup está incompleto.");
  }
  const context = Object.freeze({
    authenticationAvailable: true,
    protectedStaging: true,
    execFileAsync: overrides.execFileAsync,
    securityExecFileAsync: native ? execFileAsync : overrides.execFileAsync,
    auditLog: async () => {},
    signManifestBytes: native ? signManifestBytesWindows : overrides.signManifestBytes,
    verifyManifestBytes: native ? verifyManifestBytesWindows : overrides.verifyManifestBytes,
    prepareProtectedPath: native ? prepareProtectedWindowsPath : overrides.prepareProtectedPath,
  });
  return Object.freeze({
    createFullBackup: (options = {}) => createFullBackup(options, context),
    verifyBackupIntegrity: (folder) => verifyBackupIntegrity(folder, context),
    listBackups: (customDir) => listBackups(customDir, context),
    restoreBackupItem: (folder, category, options = {}) => restoreBackupItem(folder, category, options, context),
    restoreFullBackup: (folder, options = {}) => restoreFullBackup(folder, options, context),
  });
}

module.exports = {
  createComponentDirectory() {
    return prepareProtectedWindowsPath(["components", crypto.randomUUID()], 1, productionSecurityContext);
  },
  uninstallerDirectory(profile, id, create = false) {
    const parts = ["uninstaller", profile];
    if (id) parts.push(id);
    return prepareProtectedWindowsPath(parts, create ? parts.length - 1 : parts.length, productionSecurityContext);
  },
  registrySnapshotRoot() {
    return prepareProtectedWindowsPath(["registry-snapshots"], 1, productionSecurityContext);
  },
  async createRegistrySnapshotDir() {
    const id = "run-" + crypto.randomBytes(16).toString("hex");
    return prepareProtectedWindowsPath(["registry-snapshots", id], 1, productionSecurityContext);
  },
  signBackupManifest,
  loadAuthenticatedManifest,
  readVerifiedBackupFile,
  stageRegistryExport,
  getDefaultBackupDir,
  assertInsideBackupRoot,
  createFullBackup,
  verifyBackupIntegrity,
  validateRegistryExport,
  listBackups,
  restoreBackupItem,
  restoreFullBackup,
  deleteBackup,
  createSystemRestorePoint,
  openBackupFolder,
  ...(process.versions.electron ? {} : { createBackupManagerForTests }),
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
