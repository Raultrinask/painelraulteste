param(
  [Parameter(Mandatory=$true)][ValidateSet('list','test','save')][string]$Mode,
  [string]$Device = '',
  [int]$Hz = 0
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
try {
  Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class RaulDisplay {
    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
    public struct DEVMODE {
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst=32)] public string dmDeviceName;
        public ushort dmSpecVersion, dmDriverVersion, dmSize, dmDriverExtra;
        public uint dmFields;
        public int dmPositionX, dmPositionY;
        public uint dmDisplayOrientation, dmDisplayFixedOutput;
        public short dmColor, dmDuplex, dmYResolution, dmTTOption, dmCollate;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst=32)] public string dmFormName;
        public ushort dmLogPixels;
        public uint dmBitsPerPel, dmPelsWidth, dmPelsHeight, dmDisplayFlags, dmDisplayFrequency;
        public uint dmICMMethod, dmICMIntent, dmMediaType, dmDitherType, dmReserved1, dmReserved2, dmPanningWidth, dmPanningHeight;
    }
    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
    struct DISPLAY_DEVICE {
        public int cb;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst=32)] public string DeviceName;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst=128)] public string DeviceString;
        public uint StateFlags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst=128)] public string DeviceID;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst=128)] public string DeviceKey;
    }
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern bool EnumDisplayDevices(string device, uint index, ref DISPLAY_DEVICE info, uint flags);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern bool EnumDisplaySettings(string device, int mode, ref DEVMODE data);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int ChangeDisplaySettingsEx(string device, ref DEVMODE data, IntPtr window, uint flags, IntPtr param);
    static DEVMODE Blank() { var m=new DEVMODE(); m.dmSize=(ushort)Marshal.SizeOf(typeof(DEVMODE)); return m; }
    static DISPLAY_DEVICE Dev() { var d=new DISPLAY_DEVICE(); d.cb=Marshal.SizeOf(typeof(DISPLAY_DEVICE)); return d; }
    public class Item { public string device; public string name; public uint width; public uint height; public uint hz; public uint[] rates; public bool primary; }
    public static List<Item> All() {
        var list=new List<Item>();
        var d=Dev();
        for (uint i=0; EnumDisplayDevices(null,i,ref d,0); i++, d=Dev()) {
            if ((d.StateFlags & 1)==0) continue;
            var now=Blank();
            if (!EnumDisplaySettings(d.DeviceName,-1,ref now)) continue;
            var rates=new SortedSet<uint>();
            var mode=Blank();
            // Mesma resolução e cor: muda só a frequência.
            for (int n=0; EnumDisplaySettings(d.DeviceName,n,ref mode); n++, mode=Blank())
                if (mode.dmPelsWidth==now.dmPelsWidth && mode.dmPelsHeight==now.dmPelsHeight && mode.dmBitsPerPel==now.dmBitsPerPel
                    && (mode.dmDisplayFlags & 2)==0 && mode.dmDisplayFrequency>1) rates.Add(mode.dmDisplayFrequency);
            var monitor=Dev();
            string label=EnumDisplayDevices(d.DeviceName,0,ref monitor,0) && !String.IsNullOrEmpty(monitor.DeviceString) ? monitor.DeviceString : "Monitor";
            var all=new uint[rates.Count];
            rates.CopyTo(all);
            list.Add(new Item {device=d.DeviceName,name=label,width=now.dmPelsWidth,height=now.dmPelsHeight,hz=now.dmDisplayFrequency,rates=all,primary=(d.StateFlags & 4)!=0});
        }
        return list;
    }
    public static int Change(string device,uint hz,bool save) {
        var mode=Blank();
        if (!EnumDisplaySettings(device,-1,ref mode)) return -5;
        mode.dmDisplayFrequency=hz;
        mode.dmFields=0x400000;
        int test=ChangeDisplaySettingsEx(device,ref mode,IntPtr.Zero,2,IntPtr.Zero);
        if (test!=0) return test;
        return ChangeDisplaySettingsEx(device,ref mode,IntPtr.Zero,save ? 1u : 0u,IntPtr.Zero);
    }
}
'@
  if ($Mode -ne 'list') {
    $found = [RaulDisplay]::All() | Where-Object { $_.device -eq $Device }
    if (!$found -or $found.rates -notcontains $Hz) { throw 'Este monitor não informou essa frequência.' }
    $code = [RaulDisplay]::Change($Device, [uint32]$Hz, ($Mode -eq 'save'))
    if ($code -ne 0) { throw "O driver de vídeo recusou a frequência (código $code)." }
  }
  $result = @{ ok = $true; displays = @([RaulDisplay]::All()) }
} catch { $result = @{ ok = $false; error = $_.Exception.Message } }
$result | ConvertTo-Json -Depth 5 -Compress
