# Só leitura: placa de vídeo, monitor principal e se o OBS leve está aberto.
param([Parameter(Mandatory)][string]$Root)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)

try {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class RaulObsScreen {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct DISPLAY_DEVICE {
    public int cb;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string DeviceName;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceString;
    public int StateFlags;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceID;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceKey;
  }
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "EnumDisplayDevicesW")]
  static extern bool EnumDisplayDevices(string device, int index, ref DISPLAY_DEVICE info, int flags);
  // O mesmo identificador que a captura de tela do OBS guarda.
  public static string MonitorId(string device) {
    var info = new DISPLAY_DEVICE();
    info.cb = Marshal.SizeOf(typeof(DISPLAY_DEVICE));
    return EnumDisplayDevices(device, 0, ref info, 1) ? info.DeviceID : "";
  }
}
'@
  [void][RaulObsScreen]::SetProcessDPIAware()
  Add-Type -AssemblyName System.Windows.Forms
  $screen = [Windows.Forms.Screen]::PrimaryScreen
  $exe = Join-Path $Root 'bin\64bit\obs64.exe'
  # Sem permissão para ler o caminho, considera aberto para não gravar por cima.
  $running = @(Get-Process -Name 'obs64' -ErrorAction SilentlyContinue | Where-Object { !$_.Path -or $_.Path -eq $exe }).Count -gt 0
  $gpus = @(Get-CimInstance -ClassName Win32_VideoController -Property Name -ErrorAction SilentlyContinue | ForEach-Object { [string]$_.Name })
  $result = @{
    ok = $true
    gpus = $gpus
    screen = @{ width = $screen.Bounds.Width; height = $screen.Bounds.Height }
    monitorId = [RaulObsScreen]::MonitorId($screen.DeviceName)
    running = $running
  }
} catch { $result = @{ ok = $false; error = $_.Exception.Message } }
$result | ConvertTo-Json -Depth 3 -Compress
