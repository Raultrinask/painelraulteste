// ============================================================
// RAUL OTIMIZAÇÃO — GERENCIADOR DE COMPONENTES DO WINDOWS v7.1
// windowsComponents.cjs
//
// Detecção em tempo real e instalação automatizada de runtimes e
// pré-requisitos essenciais do Windows para gamers e criadores.
// URLs 100% oficiais da Microsoft e fornecedores oficiais.
// ============================================================

const { execFile } = require("child_process");
const util = require("util");
const fs = require("fs");
const path = require("path");
const { checkEntitlement } = require("./entitlements.cjs");
const { Readable } = require("stream");
const { pipeline } = require("stream/promises");
const { getPowerShellPath } = require("./_powershell.cjs");

const execFileAsync = util.promisify(execFile);

// ============================================================
// CATÁLOGO OFICIAL DE COMPONENTES DO WINDOWS
// ============================================================
const COMPONENTS_CATALOG = [
  {
    id: "vc_redist_x64",
    name: "Visual C++ Redistributable 2015-2022 (x64)",
    vendor: "Microsoft Corporation",
    category: "Runtimes Essenciais",
    description: "Bibliotecas de tempo de execução em 64 bits necessárias para quase todos os jogos modernos, anti-cheats e softwares do Windows.",
    badge: "Recomendado",
    recommended: true,
    fileName: "vc_redist.x64.exe",
    url: "https://aka.ms/vs/17/release/vc_redist.x64.exe",
    installArgs: ["/install", "/quiet", "/norestart"],
    estimatedSize: "24 MB",
  },
  {
    id: "vc_redist_x86",
    name: "Visual C++ Redistributable 2015-2022 (x86)",
    vendor: "Microsoft Corporation",
    category: "Runtimes Essenciais",
    description: "Bibliotecas de tempo de execução em 32 bits necessárias para jogos clássicos, launchers (Steam/Epic/Battle.net) e utilitários de sistema.",
    badge: "Recomendado",
    recommended: true,
    fileName: "vc_redist.x86.exe",
    url: "https://aka.ms/vs/17/release/vc_redist.x86.exe",
    installArgs: ["/install", "/quiet", "/norestart"],
    estimatedSize: "13 MB",
  },
  {
    id: "directx",
    name: "DirectX End-User Runtimes (Legacy DLLs)",
    vendor: "Microsoft Corporation",
    category: "Gaming & Gráficos",
    description: "Instala as bibliotecas legadas essenciais do DirectX (D3DX9, D3DX10, D3DX11 e XInput). Corrige o erro clássico 'd3dx9_43.dll não encontrado'.",
    badge: "Essencial para Jogos",
    recommended: true,
    fileName: "directx_Jun2010_redist.exe",
    url: "https://download.microsoft.com/download/8/4/A/84A35BF1-DAFE-4AE8-82AF-AD2AE20B6B14/directx_Jun2010_redist.exe",
    installType: "directx_archive",
    estimatedSize: "95 MB",
  },
  {
    id: "dotnet8",
    name: "Microsoft .NET Desktop Runtime 8.0 (x64)",
    vendor: "Microsoft Corporation",
    category: "Runtimes Modernos",
    description: "Ambiente oficial de execução para aplicativos modernos de desktop, utilitários gamers e mods de jogos que utilizam .NET 8.",
    badge: "Recomendado",
    recommended: true,
    fileName: "windowsdesktop-runtime-8.0-win-x64.exe",
    url: "https://aka.ms/dotnet/8.0/windowsdesktop-runtime-win-x64.exe",
    installArgs: ["/install", "/quiet", "/norestart"],
    estimatedSize: "55 MB",
  },
  {
    id: "webview2",
    name: "Microsoft Edge WebView2 Runtime",
    vendor: "Microsoft Corporation",
    category: "Plataforma & Web",
    description: "Controlador Chromium incorporado utilizado para renderizar interfaces ricas em launchers modernos (Discord, Riot Client, Xbox App).",
    badge: "Opcional",
    recommended: false,
    fileName: "MicrosoftEdgeWebview2Setup.exe",
    url: "https://go.microsoft.com/fwlink/p/?LinkId=2124703",
    installArgs: ["/silent", "/install"],
    estimatedSize: "2 MB (Bootstrapper)",
  },
  {
    id: "openal",
    name: "OpenAL 1.1 Audio Runtime",
    vendor: "Creative Technology / OpenAL",
    category: "Áudio & 3D",
    description: "Biblioteca padrão de áudio posicional 3D para jogos clássicos e emuladores. Corrige problemas de ausência de som ou 'OpenAL32.dll'.",
    badge: "Jogos Clássicos",
    recommended: false,
    fileName: "oalinst.zip",
    url: "https://www.openal.org/downloads/oalinst.zip",
    installType: "zip_installer",
    installerBinary: "oalinst.exe",
    installArgs: ["/s"],
    estimatedSize: "1 MB",
  },
];

// ============================================================
// 1. DETECÇÃO REAL DE STATUS DE INSTALAÇÃO NO WINDOWS
// ============================================================
async function detectInstalledComponents() {
  const psScript = `
    $ErrorActionPreference = 'SilentlyContinue'

    # 1. VC++ 2015-2022 x64
    $vcX64Reg = Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\VisualStudio\\14.0\\VC\\Runtimes\\x64' -ErrorAction SilentlyContinue
    $vcX64Installed = [bool]($vcX64Reg -and $vcX64Reg.Installed -eq 1)
    $vcX64Ver = if ($vcX64Reg -and $vcX64Reg.Version) { [string]$vcX64Reg.Version } else { "" }

    # 2. VC++ 2015-2022 x86
    $vcX86Reg = Get-ItemProperty 'HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\VisualStudio\\14.0\\VC\\Runtimes\\x86' -ErrorAction SilentlyContinue
    if (-not $vcX86Reg) {
      $vcX86Reg = Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\VisualStudio\\14.0\\VC\\Runtimes\\x86' -ErrorAction SilentlyContinue
    }
    $vcX86Installed = [bool]($vcX86Reg -and $vcX86Reg.Installed -eq 1)
    $vcX86Ver = if ($vcX86Reg -and $vcX86Reg.Version) { [string]$vcX86Reg.Version } else { "" }

    # 3. DirectX End-User Runtimes (Legacy DLLs)
    $sys32 = [System.Environment]::SystemDirectory
    $dx9_64 = Test-Path (Join-Path $sys32 "d3dx9_43.dll")
    $dx11_64 = Test-Path (Join-Path $sys32 "d3dx11_43.dll")
    $xinput_64 = Test-Path (Join-Path $sys32 "xinput1_3.dll")
    $dxInstalled = ($dx9_64 -and $dx11_64 -and $xinput_64)

    # 4. .NET Desktop Runtime 8.0 x64
    $dotnetOutput = & dotnet --list-runtimes 2>$null
    $hasDotNet8 = [bool]($dotnetOutput -match 'Microsoft\\.WindowsDesktop\\.App\\s+8\\.')
    if (-not $hasDotNet8) {
      $net8Reg = Get-ItemProperty 'HKLM:\\SOFTWARE\\dotnet\\Setup\\InstalledVersions\\x64\\sharedhost' -ErrorAction SilentlyContinue
      if ($net8Reg -and $net8Reg.Version -match '^8\\.') { $hasDotNet8 = $true }
    }

    # 5. Microsoft Edge WebView2 Runtime
    $wvReg1 = Get-ItemProperty 'HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\EdgeUpdate\\Clients\\{F3017226-4D47-4180-8528-7A1EAE82E50B}' -ErrorAction SilentlyContinue
    $wvReg2 = Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\EdgeUpdate\\Clients\\{F3017226-4D47-4180-8528-7A1EAE82E50B}' -ErrorAction SilentlyContinue
    $wvVer = if ($wvReg1 -and $wvReg1.pv) { [string]$wvReg1.pv } elseif ($wvReg2 -and $wvReg2.pv) { [string]$wvReg2.pv } else { "" }
    $wvInstalled = [bool]($wvVer -and $wvVer -ne "0.0.0.0")

    # 6. OpenAL 1.1
    $sysWow64 = [System.IO.Path]::Combine([System.Environment]::GetFolderPath([System.Environment+SpecialFolder]::Windows), "SysWOW64")
    $openAl32 = Test-Path (Join-Path $sysWow64 "OpenAL32.dll")
    $openAl64 = Test-Path (Join-Path $sys32 "OpenAL32.dll")
    $openAlInstalled = ($openAl32 -or $openAl64)

    [PSCustomObject]@{
      vc_redist_x64 = [PSCustomObject]@{ isInstalled = $vcX64Installed; version = $vcX64Ver }
      vc_redist_x86 = [PSCustomObject]@{ isInstalled = $vcX86Installed; version = $vcX86Ver }
      directX = [PSCustomObject]@{ isInstalled = $dxInstalled; version = if ($dxInstalled) { "Junho 2010 (D3DX9/10/11)" } else { "" } }
      dotnet8 = [PSCustomObject]@{ isInstalled = $hasDotNet8; version = if ($hasDotNet8) { "v8.0" } else { "" } }
      webview2 = [PSCustomObject]@{ isInstalled = $wvInstalled; version = $wvVer }
      openal = [PSCustomObject]@{ isInstalled = $openAlInstalled; version = if ($openAlInstalled) { "v1.1" } else { "" } }
    } | ConvertTo-Json -Compress
  `;

  try {
    const { stdout } = await execFileAsync(
      getPowerShellPath(),
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", psScript],
      { windowsHide: true, maxBuffer: 2 * 1024 * 1024, timeout: 10000 }
    );
    const parsed = JSON.parse(String(stdout || "{}").trim());

    return COMPONENTS_CATALOG.map((comp) => {
      let state = { isInstalled: false, version: "" };
      if (comp.id === "vc_redist_x64") state = parsed.vc_redist_x64 || state;
      else if (comp.id === "vc_redist_x86") state = parsed.vc_redist_x86 || state;
      else if (comp.id === "directx") state = parsed.directX || state;
      else if (comp.id === "dotnet8") state = parsed.dotnet8 || state;
      else if (comp.id === "webview2") state = parsed.webview2 || state;
      else if (comp.id === "openal") state = parsed.openal || state;

      return {
        ...comp,
        isInstalled: Boolean(state.isInstalled),
        installedVersion: state.version || (state.isInstalled ? "Instalado" : "Não Instalado"),
        status: state.isInstalled ? "installed" : "missing",
      };
    });
  } catch (error) {
    console.error("[Detect Components Error]", error);
    return COMPONENTS_CATALOG.map((comp) => ({
      ...comp,
      isInstalled: false,
      installedVersion: "Não foi possível verificar",
      status: "unknown",
    }));
  }
}

async function verifyAuthenticodeSignature(filePath, openAL = false) {
  try {
    const psCmd = `
      $sig = Get-AuthenticodeSignature -LiteralPath $env:RAUL_SIG_PATH -ErrorAction Stop
      [pscustomobject]@{
        status = [string]$sig.Status
        signer = if ($sig.SignerCertificate) { $sig.SignerCertificate.GetNameInfo('SimpleName', $false) } else { "" }
      } | ConvertTo-Json -Compress
    `;
    const { stdout } = await execFileAsync(
      getPowerShellPath(),
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", psCmd],
      { windowsHide: true, timeout: 10_000, env: { ...process.env, RAUL_SIG_PATH: filePath } }
    );
    const res = JSON.parse(String(stdout || "{}").trim());
    const trusted = openAL ? ["Creative Technology Ltd.", "Creative Labs, Inc."] : ["Microsoft Corporation", "Microsoft Windows"];
    return { valid: res.status === "Valid" && trusted.includes(res.signer), status: res.status || "Unknown", signer: res.signer || "" };
  } catch (err) {
    return { valid: false, status: "Error", signer: "", error: err?.message || String(err) };
  }
}

// ============================================================
// 2. DOWNLOAD NATIVO COM STREAMING E TIMEOUT
// ============================================================
async function downloadComponentFile(url, destPath, onProgress) {
  const res = await fetch(url, { signal: AbortSignal.timeout(45_000) });
  if (!res.ok) {
    throw new Error(`Falha no download (HTTP ${res.status}: ${res.statusText})`);
  }

  const totalBytes = parseInt(res.headers.get("content-length") || "0", 10);
  const limit = 256 * 1024 * 1024;
  if (!res.url.startsWith("https://") || !res.body || totalBytes > limit) throw new Error("Download inseguro ou grande demais.");
  let downloadedBytes = 0;

  const fileStream = fs.createWriteStream(destPath, { flags: "wx" });
  const reader = res.body.getReader();

  const customReadable = new Readable({
    async read() {
      try {
        const { done, value } = await reader.read();
        if (done) {
          this.push(null);
        } else {
          downloadedBytes += value.length;
          if (downloadedBytes > limit) {
            await reader.cancel();
            throw new Error("Download excedeu 256 MiB.");
          }
          if (typeof onProgress === "function") {
            const percent = totalBytes > 0 ? Math.round((downloadedBytes / totalBytes) * 100) : 50;
            onProgress(percent, downloadedBytes, totalBytes);
          }
          this.push(Buffer.from(value));
        }
      } catch (err) {
        this.destroy(err);
      }
    },
  });

  await pipeline(customReadable, fileStream);
  return destPath;
}

// ============================================================
// 3. EXECUÇÃO SILENCIOSA DO INSTALADOR
// ============================================================
async function installSingleComponent(component, tempDir, notifyProgress) {
  const filePath = path.join(tempDir, component.fileName);

  // 1. Download + verificação de integridade Authenticode quando aplicável
  notifyProgress(component.id, "downloading", 10, `Baixando ${component.name}…`);
  await downloadComponentFile(component.url, filePath, (percent) => {
    notifyProgress(component.id, "downloading", Math.min(85, Math.max(10, percent)), `Baixando… ${percent}%`);
  });

  if (!component.installType || component.installType === "directx_archive") {
    const sigCheck = await verifyAuthenticodeSignature(filePath);
    if (!sigCheck.valid) {
      await fs.promises.unlink(filePath).catch(() => {});
      throw new Error(`Assinatura digital inválida no instalador (${sigCheck.status}). Execução bloqueada por segurança.`);
    }
  }

  notifyProgress(component.id, "installing", 90, `Instalando ${component.name} silenciosamente…`);

  // 2. Execução específica por tipo
  if (component.installType === "directx_archive") {
    const extractDir = path.join(tempDir, "dx_extracted");
    await fs.promises.mkdir(extractDir, { recursive: true });

    await execFileAsync(filePath, ["/Q", `/T:${extractDir}`], { windowsHide: true, timeout: 60_000 });

    const dxSetup = path.join(extractDir, "DXSETUP.exe");
    if (!fs.existsSync(dxSetup)) {
      throw new Error("DXSETUP.exe não encontrado após extração do pacote DirectX.");
    }
    const dxSig = await verifyAuthenticodeSignature(dxSetup);
    if (!dxSig.valid) {
      throw new Error(`Assinatura digital inválida em DXSETUP.exe (${dxSig.status}).`);
    }
    await execFileAsync(dxSetup, ["/silent"], { windowsHide: true, timeout: 120_000 });
  } else if (component.installType === "zip_installer") {
    const extractDir = path.join(tempDir, "openal_extracted");
    await fs.promises.mkdir(extractDir, { recursive: true });

    const psUnzip = `
      $ErrorActionPreference = 'Stop'
      Add-Type -AssemblyName System.IO.Compression.FileSystem
      $zip = [IO.Compression.ZipFile]::OpenRead($env:RAUL_ZIP_PATH)
      try {
        $entry = $zip.GetEntry('oalinst.exe')
        if (!$entry -or $entry.Length -gt 32MB) { throw 'Pacote OpenAL inválido.' }
        [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, (Join-Path $env:RAUL_EXTRACT_DIR 'oalinst.exe'))
      } finally { $zip.Dispose() }
    `;
    await execFileAsync(
      getPowerShellPath(),
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", psUnzip],
      {
        windowsHide: true,
        timeout: 30_000,
        env: { ...process.env, RAUL_ZIP_PATH: filePath, RAUL_EXTRACT_DIR: extractDir },
      }
    );

    const binaryPath = path.join(extractDir, component.installerBinary);
    if (!fs.existsSync(binaryPath)) {
      throw new Error(`Instalador ${component.installerBinary} não encontrado após descompactação.`);
    }
    if (!(await verifyAuthenticodeSignature(binaryPath, true)).valid) {
      throw new Error("Assinatura da Creative não confirmada. Instalação do OpenAL bloqueada.");
    }
    await execFileAsync(binaryPath, component.installArgs || ["/s"], { windowsHide: true, timeout: 60_000 });
  } else {
    await execFileAsync(filePath, component.installArgs || ["/install", "/quiet", "/norestart"], {
      windowsHide: true,
      timeout: 180_000,
    });
  }


}

// ============================================================
// 4. REGISTRO DE IPC HANDLERS
// ============================================================
module.exports = {
  COMPONENTS_CATALOG,
  detectInstalledComponents,
  registerWindowsComponentsHandlers: (ipcMain, _arg, getWin) => {

    // Lista componentes e status de instalação
    ipcMain.handle("components:list", async () => {
      const components = await detectInstalledComponents();
      return { ok: true, components };
    });

    let installing = false;
    // Instalação de lista de componentes selecionados
    ipcMain.handle("components:install", async (event, payload = {}) => {
      const ids = Array.isArray(payload.componentIds) ? payload.componentIds : [];
      if (ids.length === 0) {
        return { ok: false, error: "Nenhum componente selecionado para instalação." };
      }

      if (ids.some(id => !COMPONENTS_CATALOG.some(c => c.id === id))) return { ok: false, error: "Componente desconhecido." };
      const app = process.versions.electron ? require("electron").app : undefined;
      if (checkEntitlement("components.advanced_management", app)?.allowed !== true) {
        return { ok: false, vipRequired: true, error: "A instalação de componentes requer VIP." };
      }
      if (installing) return { ok: false, error: "Instalação em andamento." };
      installing = true;
      try {
        return await installBatch(event, new Set(ids));
      } finally {
        installing = false;
      }
    });

    async function installBatch(event, ids) {
      const results = [];

      const notifyProgress = (componentId, stage, percent, message) => {
        try {
          const win = typeof getWin === "function" ? getWin() : null;
          const target = win && !win.isDestroyed() ? win.webContents : (!event.sender.isDestroyed() ? event.sender : null);
          if (target) {
            target.send("components:progress", { componentId, stage, percent, message });
          }
        } catch (_) {}
      };

      for (const id of ids) {
        const comp = COMPONENTS_CATALOG.find((c) => c.id === id);
        if (!comp) continue;

        let tempDir;
        try {
          tempDir = await require("./backupManager.cjs").createComponentDirectory();
          await installSingleComponent(comp, tempDir, notifyProgress);
          results.push({ id, ok: true, name: comp.name });
        } catch (err) {
          console.error(`[Component Install Error: ${id}]`, err);
          notifyProgress(id, "error", 100, `Erro ao instalar ${comp.name}: ${err?.message || err}`);
          results.push({ id, ok: false, name: comp.name, error: err?.message || String(err) });
        } finally {
          if (tempDir) await fs.promises.rm(tempDir, { recursive: true, force: true, maxRetries: 3 })
            .catch(err => console.warn("Falha ao limpar o instalador", err.code));
        }
      }

      // Re-verifica status após instalação
      const updatedComponents = await detectInstalledComponents();
      for (const result of results) {
        if (!result.ok) continue;
        result.ok = updatedComponents.some(c => c.id === result.id && c.isInstalled);
        if (!result.ok) result.error = "Instalação não confirmada. Verifique se há reinicialização pendente.";
        notifyProgress(result.id, result.ok ? "done" : "error", 100, result.error || result.name + " instalado.");
      }
      const error = results.filter(r => !r.ok).map(r => r.name + ": " + r.error).join(" ");
      return { ok: !error, error, results, components: updatedComponents };
    }

    // Verificação rápida
    ipcMain.handle("components:verify", async () => {
      const components = await detectInstalledComponents();
      return { ok: true, components };
    });
  },
};
