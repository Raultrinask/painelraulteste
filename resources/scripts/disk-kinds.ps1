# Tipo e conexão de cada unidade, perguntando direto ao driver do disco. Só leitura, sem administrador e sem WMI.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
try {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;
public static class RaulDiskKind {
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern SafeFileHandle CreateFile(string name, uint access, uint share, IntPtr security, uint mode, uint flags, IntPtr template);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool DeviceIoControl(SafeFileHandle device, uint code, byte[] input, int inputSize, byte[] output, int outputSize, out int returned, IntPtr overlapped);
    public class Info { public int? bus; public bool? seek; public bool? trim; public int? disk; public string model = ""; }
    static byte[] Property(SafeFileHandle h, int id, int size, int least) {
        var query = new byte[12];
        BitConverter.GetBytes(id).CopyTo(query, 0);
        var data = new byte[size];
        int got;
        return DeviceIoControl(h, 0x2D1400, query, query.Length, data, size, out got, IntPtr.Zero) && got >= least ? data : null;
    }
    static bool? Flag(SafeFileHandle h, int id) {
        var data = Property(h, id, 12, 9);
        return data == null ? (bool?)null : data[8] != 0;
    }
    static string Text(byte[] data, int field) {
        int start = BitConverter.ToInt32(data, field), end = start;
        if (start <= 0 || start >= data.Length) return "";
        while (end < data.Length && data[end] != 0) end++;
        return Encoding.ASCII.GetString(data, start, end - start).Trim();
    }
    public static Info Read(string drive) {
        var info = new Info();
        using (var h = CreateFile(@"\\.\" + drive, 0, 3, IntPtr.Zero, 3, 0, IntPtr.Zero)) {
            if (h.IsInvalid) return info;
            var data = Property(h, 0, 1024, 32);
            if (data != null) {
                info.bus = BitConverter.ToInt32(data, 28);
                info.model = (Text(data, 12) + " " + Text(data, 16)).Trim();
            }
            info.seek = Flag(h, 7);
            info.trim = Flag(h, 8);
            var number = new byte[12];
            int got;
            if (DeviceIoControl(h, 0x2D1080, null, 0, number, 12, out got, IntPtr.Zero) && got == 12) info.disk = BitConverter.ToInt32(number, 4);
        }
        return info;
    }
}
'@
  $drives = @(foreach ($d in [IO.DriveInfo]::GetDrives()) {
    $removable = $d.DriveType -eq 'Removable'
    if (-not $removable -and $d.DriveType -ne 'Fixed') { continue }
    $label = ''; $size = 0; $free = 0
    # Leitor de cartão vazio também tem letra, mas não é uma unidade em uso.
    try { if ($d.IsReady) { $label = $d.VolumeLabel; $size = $d.TotalSize; $free = $d.TotalFreeSpace } elseif ($removable) { continue } } catch { if ($removable) { continue } }
    $id = $d.Name.TrimEnd('\')
    $i = [RaulDiskKind]::Read($id)
    [PSCustomObject]@{ DeviceID = $id; VolumeName = $label; SizeGB = [math]::Round($size / 1GB, 1); FreeGB = [math]::Round($free / 1GB, 1)
      removable = $removable; bus = $i.bus; seek = $i.seek; trim = $i.trim; disk = $i.disk; model = $i.model; media = $null }
  })
  ConvertTo-Json -InputObject @{ ok = $true; drives = $drives } -Depth 4 -Compress
  [Console]::Out.Flush()

  # Só em caso de dúvida pergunta ao WMI. Se ele travar, vale a linha acima.
  $doubt = @($drives | Where-Object { $_.seek -ne $false -and $_.bus -ne 17 -and -not $_.removable -and $null -ne $_.disk -and ($_.bus -eq 7 -or $_.trim -or $null -eq $_.seek) })
  if ($doubt.Count) {
    $media = @{}
    Get-CimInstance -Namespace root/Microsoft/Windows/Storage -ClassName MSFT_PhysicalDisk -Property DeviceId, MediaType -OperationTimeoutSec 5 -ErrorAction Stop |
      ForEach-Object { $media["$($_.DeviceId)"] = [int]$_.MediaType }
    foreach ($d in $doubt) { $d.media = $media["$($d.disk)"] }
    ConvertTo-Json -InputObject @{ ok = $true; drives = $drives } -Depth 4 -Compress
  }
} catch {
  ConvertTo-Json -InputObject @{ ok = $false; error = $_.Exception.Message } -Compress
}
