const os = require("os");
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");
const util = require("util");
const { app } = require("electron");
const { checkIsAdmin } = require("./_runner.cjs");
const { getPowerShellPath } = require("./_powershell.cjs");

const execFileAsync = util.promisify(execFile);
const MAX_LOG_BYTES = 512 * 1024; // 512 KB

let previousCpuSample = null;

function getCpuLoad() {
  const sample = os.cpus().reduce(
    (total, cpu) => {
      const times = cpu.times;
      return {
        idle: total.idle + times.idle,
        total: total.total + times.user + times.nice + times.sys + times.irq + times.idle,
      };
    },
    { idle: 0, total: 0 }
  );

  const last = previousCpuSample;
  previousCpuSample = sample;
  if (!last) return null;

  const totalDelta = sample.total - last.total;
  const idleDelta = sample.idle - last.idle;
  if (totalDelta <= 0) return null;

  return Math.max(0, Math.min(100, ((totalDelta - idleDelta) / totalDelta) * 100));
}

function registerSystemHandlers(ipcMain) {
  ipcMain.handle("system:info", async () => {
    const admin = await checkIsAdmin();
    return {
      hostname: os.hostname(),
      platform: os.platform(),
      release: os.release(),
      arch: os.arch(),
      cpus: os.cpus().length,
      model: os.cpus()[0] ? os.cpus()[0].model : "Desconhecido",
      cpuLoad: getCpuLoad(),
      totalMem: os.totalmem(),
      freeMem: os.freemem(),
      memoryLoad: ((os.totalmem() - os.freemem()) / os.totalmem()) * 100,
      uptime: os.uptime(),
      nodeVersion: process.versions.node,
      electronVersion: process.versions.electron,
      isAdmin: admin,
      userData: app.getPath("userData"),
    };
  });

  ipcMain.handle("system:health-scan", async () => {
    const ps = `
      [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
      $cpu = Get-CimInstance Win32_Processor -ErrorAction SilentlyContinue | Select-Object -First 1
      $bios = Get-CimInstance Win32_BIOS -ErrorAction SilentlyContinue | Select-Object -First 1
      $os = Get-CimInstance Win32_OperatingSystem -ErrorAction SilentlyContinue | Select-Object -First 1
      $mem = @(Get-CimInstance Win32_PhysicalMemory -ErrorAction SilentlyContinue)
      $gpu = Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue | Select-Object -First 1
      $disk = Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3" -ErrorAction SilentlyContinue | Select-Object -First 1
      $thermal = @(Get-CimInstance -Namespace root/wmi -ClassName MSAcpi_ThermalZoneTemperature -ErrorAction SilentlyContinue | Select-Object -First 10)

      $totalCapacity = 0
      foreach ($m in $mem) { $totalCapacity += [int64]$m.Capacity }

      $averageTemp = 0
      $maxTemp = 0
      $tempValues = @()
      foreach ($item in $thermal) {
        if ($item -and $item.Temperature) {
          $temp = [math]::Round((($item.Temperature / 10) - 273.15), 1)
          $tempValues += $temp
          if ($temp -gt $maxTemp) { $maxTemp = $temp }
        }
      }
      if ($tempValues.Count -gt 0) { $averageTemp = [math]::Round(($tempValues | Measure-Object -Average).Average, 1) }

      $memoryUsage = 0
      $uptimeHours = 0
      if ($os) {
        $total = [double]$os.TotalVisibleMemorySize
        $free = [double]$os.FreePhysicalMemory
        if ($total -gt 0) {
          $memoryUsage = [math]::Round((($total - $free) / $total) * 100, 1)
        }
        if ($os.LastBootUpTime) {
          try {
            $bootDt = [datetime]$os.LastBootUpTime
            $uptimeHours = [math]::Round(([datetime]::Now - $bootDt).TotalHours, 1)
          } catch {}
        }
      }

      $diskFreeGB = if ($disk) { [math]::Round(($disk.FreeSpace / 1GB), 2) } else { 0 }
      $diskTotalGB = if ($disk) { [math]::Round(($disk.Size / 1GB), 2) } else { 0 }
      $diskFreePercent = if ($diskTotalGB -gt 0) { [math]::Round((($diskFreeGB / $diskTotalGB) * 100), 1) } else { 0 }

      $moduleSpeed = @($mem | ForEach-Object { [int]$_.ConfiguredClockSpeed } | Where-Object { $_ -gt 0 })
      $detectedSpeed = if ($moduleSpeed.Count -gt 0) { ($moduleSpeed | Measure-Object -Average).Average } else { 0 }
      $baseSpeed = @($mem | ForEach-Object { [int]$_.Speed } | Where-Object { $_ -gt 0 })
      $memorySpeed = if ($baseSpeed.Count -gt 0) { ($baseSpeed | Measure-Object -Average).Average } else { 0 }

      $xmp = "Não confirmado"
      # Mesma regra da aba Memória: velocidade acima do padrão JEDEC só aparece com o perfil ligado.
      if ($detectedSpeed -gt 0 -and $memorySpeed -gt 0 -and ($detectedSpeed -gt $memorySpeed -or ($detectedSpeed -ge 2933 -and $detectedSpeed -eq $memorySpeed) -or $detectedSpeed -ge 5200)) { $xmp = "XMP/EXPO provável" }

      $score = 100
      if ($memoryUsage -gt 75) { $score -= 15 }
      if ($diskFreePercent -lt 20) { $score -= 10 }
      if ($maxTemp -gt 85) { $score -= 25 }
      elseif ($maxTemp -gt 70) { $score -= 12 }
      if ($xmp -eq "Não confirmado") { $score -= 10 }
      if ($score -lt 0) { $score = 0 }

      $status = if ($score -ge 80) { "Ótimo" } elseif ($score -ge 60) { "Bom" } elseif ($score -ge 40) { "Atenção" } else { "Crítico" }

      [pscustomobject]@{
        status = $status
        score = $score
        system = [pscustomobject]@{
          cpu = if ($cpu) { [string]$cpu.Name } else { "CPU não detectado" }
          gpu = if ($gpu) { [string]$gpu.Name } else { "GPU não detectada" }
          bios = if ($bios) { [string]$bios.SMBIOSBIOSVersion } else { "BIOS não detectado" }
          uptimeHours = $uptimeHours
        }
        memory = [pscustomobject]@{
          usagePercent = [math]::Round($memoryUsage, 1)
          totalGB = [math]::Round(($totalCapacity / 1GB), 2)
          speedMHz = [math]::Round($memorySpeed, 0)
          xmp = $xmp
        }
        storage = [pscustomobject]@{
          freeGB = $diskFreeGB
          totalGB = $diskTotalGB
          freePercent = $diskFreePercent
        }
        thermal = [pscustomobject]@{
          averageC = $averageTemp
          maxC = $maxTemp
          sensors = @($tempValues)
        }
      } | ConvertTo-Json -Depth 4 -Compress
    `;

    try {
      const { stdout } = await execFileAsync(
        getPowerShellPath(),
        ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", ps],
        { windowsHide: true, maxBuffer: 1024 * 1024, timeout: 12_000 }
      );

      if (!stdout || !stdout.trim()) {
        return { ok: false, status: "Sem dados", score: 0, checks: [], summary: "Não foi possível coletar dados do sistema." };
      }

      const parsed = JSON.parse(stdout.trim());
      const checks = [
        { label: "CPU", value: parsed.system?.cpu || "Desconhecida", level: parsed.score >= 60 ? "good" : "warn" },
        { label: "Memória", value: `${parsed.memory?.usagePercent || 0}% usada`, level: (parsed.memory?.usagePercent || 0) > 75 ? "warn" : "good" },
        { label: "Temperatura", value: parsed.thermal?.maxC ? `${parsed.thermal.maxC}°C` : "Indisponível", level: (parsed.thermal?.maxC || 0) >= 85 ? "danger" : (parsed.thermal?.maxC || 0) >= 70 ? "warn" : "good" },
        { label: "XMP/EXPO", value: parsed.memory?.xmp || "Não confirmado", level: parsed.memory?.xmp?.includes("provável") ? "good" : "warn" },
        { label: "Armazenamento", value: `${parsed.storage?.freePercent || 0}% livre`, level: (parsed.storage?.freePercent || 0) < 20 ? "warn" : "good" },
      ];

      const summary = parsed.status === "Ótimo"
        ? "Seu hardware está em bom estado geral. A performance em carga e jogos deve estar saudável."
        : parsed.status === "Bom"
          ? "O cenário está aceitável, porém ainda há espaço para melhorar estabilidade, memória e temperatura."
          : parsed.status === "Atenção"
            ? "Há pontos de atenção: memória, temperatura ou armazenamento podem estar limitando o desempenho."
            : "Há risco real de perda de desempenho ou instabilidade. Verifique temperatura, memória e espaço em disco.";

      return {
        ok: true,
        status: parsed.status || "Sem dados",
        score: Number(parsed.score || 0),
        checks,
        summary,
        system: parsed.system || {},
        memory: parsed.memory || {},
        storage: parsed.storage || {},
        thermal: parsed.thermal || {},
      };
    } catch (error) {
      return {
        ok: false,
        status: "Sem dados",
        score: 0,
        checks: [],
        summary: "Não foi possível completar a análise do sistema.",
        warning: String(error?.message || error),
      };
    }
  });

  ipcMain.handle("system:log", async (_e, payload = {}) => {
    try {
      const level = String(payload?.level || "info").slice(0, 16);
      const message = String(payload?.message ?? payload ?? "").slice(0, 4000);
      const logPath = path.join(app.getPath("userData"), "renderer.log");
      try {
        const stat = await fs.promises.stat(logPath);
        if (stat.size > MAX_LOG_BYTES) {
          await fs.promises.rename(logPath, `${logPath}.old`).catch(() => {});
        }
      } catch (_) {}
      const line = `[${new Date().toISOString()}] [${level}] ${message}\n`;
      await fs.promises.appendFile(logPath, line, "utf8");
    } catch (_) {}
    return { ok: true };
  });
}

module.exports = { registerSystemHandlers };
