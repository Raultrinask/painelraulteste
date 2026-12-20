param(
  [ValidateSet("enable", "disable", "status", "run")] [string]$Action = "status"
)

$ErrorActionPreference = "SilentlyContinue"
$ProgressPreference = "SilentlyContinue"
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

$legacyTaskFolder = "\Raul Otimizacao"
$legacyTaskName = "Limpeza Standby List"

function Remove-LegacyStandbyTask {
  $removed = $false
  try {
    $service = New-Object -ComObject Schedule.Service
    $service.Connect()
    $folder = $service.GetFolder($legacyTaskFolder)
    if ($folder) {
      $task = $folder.GetTask($legacyTaskName)
      if ($task) {
        $folder.DeleteTask($legacyTaskName, 0)
        $removed = $true
      }
    }
  } catch {
    & schtasks.exe /delete /tn "$legacyTaskFolder\$legacyTaskName" /f 2>$null | Out-Null
    if ($LASTEXITCODE -eq 0) { $removed = $true }
  }
  return $removed
}

function Get-LegacyTaskExists {
  try {
    $service = New-Object -ComObject Schedule.Service
    $service.Connect()
    $folder = $service.GetFolder($legacyTaskFolder)
    return ($null -ne $folder.GetTask($legacyTaskName))
  } catch {
    return $false
  }
}

function Clear-StandbyList {
  if (-not ([System.Management.Automation.PSTypeName]"StandbyList.NativeMethods").Type) {
    Add-Type @"
using System;
using System.Runtime.InteropServices;

namespace StandbyList {
  public static class NativeMethods {
    [DllImport("ntdll.dll")]
    public static extern int NtSetSystemInformation(int informationClass, ref int information, int length);

    [DllImport("advapi32.dll", SetLastError = true)]
    public static extern bool OpenProcessToken(IntPtr ProcessHandle, uint DesiredAccess, out IntPtr TokenHandle);

    [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Auto)]
    public static extern bool LookupPrivilegeValue(string lpSystemName, string lpName, out LUID lpLuid);

    [DllImport("advapi32.dll", SetLastError = true)]
    public static extern bool AdjustTokenPrivileges(IntPtr TokenHandle, bool DisableAllPrivileges, [In] ref TOKEN_PRIVILEGES NewState, uint BufferLength, IntPtr PreviousState, IntPtr ReturnLength);

    [DllImport("kernel32.dll")]
    public static extern IntPtr GetCurrentProcess();

    [DllImport("kernel32.dll")]
    public static extern bool CloseHandle(IntPtr handle);

    [StructLayout(LayoutKind.Sequential)]
    public struct LUID {
      public uint LowPart;
      public int HighPart;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct LUID_AND_ATTRIBUTES {
      public LUID Luid;
      public uint Attributes;
    }

    public struct TOKEN_PRIVILEGES {
      public uint PrivilegeCount;
      public LUID_AND_ATTRIBUTES Privileges;
    }

    public static void EnablePrivileges() {
      try {
        IntPtr token;
        if (OpenProcessToken(GetCurrentProcess(), 0x0028, out token)) {
          foreach (string priv in new string[] { "SeProfileSingleProcessPrivilege", "SeIncreaseQuotaPrivilege" }) {
            LUID luid;
            if (LookupPrivilegeValue(null, priv, out luid)) {
              TOKEN_PRIVILEGES tp = new TOKEN_PRIVILEGES();
              tp.PrivilegeCount = 1;
              tp.Privileges = new LUID_AND_ATTRIBUTES();
              tp.Privileges.Luid = luid;
              tp.Privileges.Attributes = 2; // SE_PRIVILEGE_ENABLED
              AdjustTokenPrivileges(token, false, ref tp, 0, IntPtr.Zero, IntPtr.Zero);
            }
          }
          CloseHandle(token);
        }
      } catch {}
    }
  }
}
"@
  }

  [StandbyList.NativeMethods]::EnablePrivileges()

  function Get-StandbyListBytes {
    try {
      $perf = Get-CimInstance Win32_PerfFormattedData_PerfOS_Memory -ErrorAction Stop
      if ($perf) {
        $total = [int64]0
        if ($null -ne $perf.StandbyCacheNormalPriorityBytes) { $total += [int64]$perf.StandbyCacheNormalPriorityBytes }
        if ($null -ne $perf.StandbyCacheCoreBytes) { $total += [int64]$perf.StandbyCacheCoreBytes }
        if ($null -ne $perf.StandbyCacheReserveBytes) { $total += [int64]$perf.StandbyCacheReserveBytes }
        return $total
      }
    } catch {}
    return $null
  }

  $standbyBefore = Get-StandbyListBytes
  $osBefore = Get-CimInstance Win32_OperatingSystem -ErrorAction SilentlyContinue
  $freeBefore = if ($osBefore) { $osBefore.FreePhysicalMemory } else { 0 }

  $cleared = $false

  # SYSTEM_MEMORY_LIST_COMMAND:
  # 4 = MemoryPurgeStandbyList
  # 5 = MemoryPurgeLowPriorityStandbyList
  # Removido EmptyWorkingSet em loop (causava page-fault storms em jogos/apps)
  foreach ($cmd in @(4, 5)) {
    $c = $cmd
    $res = [StandbyList.NativeMethods]::NtSetSystemInformation(80, [ref]$c, 4)
    if ($res -eq 0) {
      $cleared = $true
    }
  }

  Start-Sleep -Milliseconds 150
  $standbyAfter = Get-StandbyListBytes
  $osAfter = Get-CimInstance Win32_OperatingSystem -ErrorAction SilentlyContinue
  $freeAfter = if ($osAfter) { $osAfter.FreePhysicalMemory } else { 0 }

  $measurementSource = "FreePhysicalMemoryFallback"
  $standbyBeforeMb = $null
  $standbyAfterMb = $null

  if ($null -ne $standbyBefore -and $null -ne $standbyAfter) {
    $measurementSource = "StandbyPerfCounter"
    $standbyBeforeMb = [math]::Round($standbyBefore / 1MB, 1)
    $standbyAfterMb = [math]::Round($standbyAfter / 1MB, 1)
    $diffBytes = $standbyBefore - $standbyAfter
    $freedMb = if ($diffBytes -gt 0) { [math]::Round($diffBytes / 1MB, 1) } else { 0 }
  } else {
    $freedMb = if ($freeAfter -gt $freeBefore) { [math]::Round(($freeAfter - $freeBefore) / 1024, 1) } else { 0 }
  }

  return @{
    cleared = $cleared
    freedMb = $freedMb
    standbyBeforeMb = $standbyBeforeMb
    standbyAfterMb = $standbyAfterMb
    measurementSource = $measurementSource
  }
}

if ($Action -eq "status") {
  $exists = Get-LegacyTaskExists
  [Console]::Out.WriteLine((@{ ok = $true; enabled = $false; legacyTaskPresent = $exists } | ConvertTo-Json -Compress))
  exit 0
}

if ($Action -eq "run") {
  $isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
  if (-not $isAdmin) {
    [Console]::Out.WriteLine((@{ ok = $false; needsAdmin = $true; cleared = $false; error = "A limpeza da Standby List requer permissão de Administrador." } | ConvertTo-Json -Compress))
    exit 2
  }
  try {
    $result = Clear-StandbyList
    [Console]::Out.WriteLine((@{
      ok = $result.cleared
      cleared = $result.cleared
      freedMb = $result.freedMb
      standbyBeforeMb = $result.standbyBeforeMb
      standbyAfterMb = $result.standbyAfterMb
      measurementSource = $result.measurementSource
      message = if ($result.cleared) { "Standby List purgada sob demanda com sucesso (sem EmptyWorkingSet)." } else { "Não foi possível purgar a Standby List." }
    } | ConvertTo-Json -Compress))
    exit $(if ($result.cleared) { 0 } else { 1 })
  } catch {
    [Console]::Out.WriteLine((@{
      ok = $false
      error = "Falha ao liberar memória: " + $_.Exception.Message
      cleared = $false
    } | ConvertTo-Json -Compress))
    exit 1
  }
}

# Desabilita tarefa agendada legada (Enable agora apenas limpa tarefa em segundo plano para evitar travamentos em jogos)
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
  [Console]::Out.WriteLine((@{ ok = $false; needsAdmin = $true; error = "Requer permissão de Administrador." } | ConvertTo-Json -Compress))
  exit 2
}

$removed = Remove-LegacyStandbyTask
if ($Action -eq "enable") {
  [Console]::Out.WriteLine((@{
    ok = $true
    enabled = $false
    legacyTaskRemoved = $removed
    message = "Agendamento periódico descontinuado por causar micro-stuttering; use a limpeza sob demanda."
  } | ConvertTo-Json -Compress))
  exit 0
}

[Console]::Out.WriteLine((@{ ok = $true; enabled = $false; legacyTaskRemoved = $removed } | ConvertTo-Json -Compress))
exit 0
