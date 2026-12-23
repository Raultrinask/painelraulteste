param([ValidateSet('info','set')][string]$Mode = 'info', [ValidateSet('','1','2')][string]$Value = '')
# HAGS: lê o que o driver aceita e muda só a preferência HwSchMode. Vale depois de reiniciar.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class GpuScheduling {
    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] struct Device {
        public int Size; [MarshalAs(UnmanagedType.ByValTStr, SizeConst=32)] public string Name;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst=128)] public string Text; public int Flags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst=128)] public string Id; [MarshalAs(UnmanagedType.ByValTStr, SizeConst=128)] public string Key;
    }
    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] struct Adapter {
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst=32)] public string Name; public uint Handle; public uint Low; public int High; public uint Source;
    }
    [StructLayout(LayoutKind.Sequential)] struct Query { public uint Handle; public int Type; public IntPtr Data; public uint Size; }
    [StructLayout(LayoutKind.Sequential)] struct Closing { public uint Handle; }
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern bool EnumDisplayDevicesW(string device, uint index, ref Device data, uint flags);
    [DllImport("gdi32.dll")] static extern int D3DKMTOpenAdapterFromGdiDisplayName(ref Adapter data);
    [DllImport("gdi32.dll")] static extern int D3DKMTQueryAdapterInfo(ref Query data);
    [DllImport("gdi32.dll")] static extern int D3DKMTCloseAdapter(ref Closing data);
    // -1 = o driver não respondeu. Bit 0: aceita. Bit 1: ligado agora.
    public static int Read() {
        var d=new Device {Size=Marshal.SizeOf(typeof(Device))};
        for (uint i=0; EnumDisplayDevicesW(null,i,ref d,0); i++) {
            if ((d.Flags&4)==0) continue;
            var a=new Adapter {Name=d.Name};
            if (D3DKMTOpenAdapterFromGdiDisplayName(ref a)!=0) return -1;
            IntPtr data=Marshal.AllocHGlobal(4);
            try {
                Marshal.WriteInt32(data,0);
                var q=new Query {Handle=a.Handle,Type=70,Data=data,Size=4};
                return D3DKMTQueryAdapterInfo(ref q)==0 ? Marshal.ReadInt32(data) : -1;
            } finally {Marshal.FreeHGlobal(data);var c=new Closing {Handle=a.Handle};D3DKMTCloseAdapter(ref c);}
        }
        return -1;
    }
}
'@
$key = 'HKLM:\SYSTEM\CurrentControlSet\Control\GraphicsDrivers'
function Read-Preference { (Get-ItemProperty -LiteralPath $key -Name HwSchMode -ErrorAction SilentlyContinue).HwSchMode }
try {
  if ($Mode -eq 'set') {
    if ($Value) { New-ItemProperty -LiteralPath $key -Name HwSchMode -PropertyType DWord -Value ([int]$Value) -Force | Out-Null }
    else { Remove-ItemProperty -LiteralPath $key -Name HwSchMode -ErrorAction SilentlyContinue }
    if ([string](Read-Preference) -ne $Value) { throw 'O Windows não confirmou a mudança do HAGS.' }
  }
  $caps = [GpuScheduling]::Read()
  $result = @{ ok = $true; preference = (Read-Preference); supported = ($caps -ge 0 -and ($caps -band 1) -eq 1); enabled = ($caps -ge 0 -and ($caps -band 2) -eq 2) }
} catch { $result = @{ ok = $false; error = $_.Exception.Message } }
$result | ConvertTo-Json -Compress
