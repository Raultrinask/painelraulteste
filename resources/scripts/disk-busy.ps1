# Uso do disco do Windows em 4 leituras de 1 segundo. Só leitura, sem administrador e sem WMI.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
public static class DiskBusy {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] struct Perf {
    public long BytesRead, BytesWritten, ReadTime, WriteTime, IdleTime;
    public uint ReadCount, WriteCount, QueueDepth, SplitCount;
    public long QueryTime;
    public uint StorageDeviceNumber;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=8)] public string Manager;
  }
  [DllImport("kernel32.dll", SetLastError=true, CharSet=CharSet.Unicode)]
  static extern SafeFileHandle CreateFile(string name, uint access, uint share, IntPtr security, uint mode, uint flags, IntPtr template);
  [DllImport("kernel32.dll", SetLastError=true)]
  static extern bool DeviceIoControl(SafeFileHandle h, uint code, IntPtr input, uint inputSize, out Perf data, int size, out uint read, IntPtr overlapped);
  public static long[] Read(string drive) {
    using (var h = CreateFile(@"\\.\" + drive, 0, 3, IntPtr.Zero, 3, 0, IntPtr.Zero)) {
      if (h.IsInvalid) throw new Win32Exception();
      Perf data; uint read;
      if (!DeviceIoControl(h, 0x70020, IntPtr.Zero, 0, out data, Marshal.SizeOf(typeof(Perf)), out read, IntPtr.Zero)) throw new Win32Exception();
      return new long[] { data.IdleTime, data.QueryTime };
    }
  }
}
'@
$before = [DiskBusy]::Read($env:SystemDrive)
$result = @(foreach ($i in 1..4) {
  Start-Sleep -Milliseconds 1000
  $now = [DiskBusy]::Read($env:SystemDrive)
  $total = $now[1] - $before[1]
  if ($total -gt 0) { [math]::Round([math]::Max(0, [math]::Min(100, 100 * (1 - ($now[0] - $before[0]) / $total))), 1) }
  $before = $now
})
ConvertTo-Json -InputObject $result -Compress
