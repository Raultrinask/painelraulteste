param([Parameter(Mandatory=$true)][ValidateSet('inspect','hold','restore')][string]$Mode)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class WifiPolicy {
    [DllImport("wlanapi.dll")] static extern uint WlanOpenHandle(uint version, IntPtr reserved, out uint negotiated, out IntPtr handle);
    [DllImport("wlanapi.dll")] static extern uint WlanCloseHandle(IntPtr handle, IntPtr reserved);
    [DllImport("wlanapi.dll")] static extern uint WlanEnumInterfaces(IntPtr handle, IntPtr reserved, out IntPtr list);
    [DllImport("wlanapi.dll")] static extern uint WlanQueryInterface(IntPtr handle, ref Guid id, int op, IntPtr reserved, out uint size, out IntPtr data, IntPtr type);
    [DllImport("wlanapi.dll")] static extern uint WlanSetInterface(IntPtr handle, ref Guid id, int op, uint size, ref int data, IntPtr reserved);
    [DllImport("wlanapi.dll")] static extern void WlanFreeMemory(IntPtr data);
    const int Scan=2, Stream=3;
    public class Item { public string id; public bool scan; public bool stream; }
    static IntPtr handle;
    // Sem o serviço de Wi-Fi (PC no cabo), não há o que ajustar.
    public static bool Open() { uint v; return WlanOpenHandle(2,IntPtr.Zero,out v,out handle)==0; }
    public static void Close() { if (handle!=IntPtr.Zero) WlanCloseHandle(handle,IntPtr.Zero); handle=IntPtr.Zero; }
    static bool Read(Guid id,int op,out bool value) {
        uint size; IntPtr data;
        value=false;
        if (WlanQueryInterface(handle,ref id,op,IntPtr.Zero,out size,out data,IntPtr.Zero)!=0) return false;
        value=Marshal.ReadInt32(data)!=0;
        WlanFreeMemory(data);
        return true;
    }
    public static Item[] Connected() {
        var found=new List<Item>();
        IntPtr list;
        if (WlanEnumInterfaces(handle,IntPtr.Zero,out list)!=0) return found.ToArray();
        try {
            int count=Marshal.ReadInt32(list);
            for (int i=0;i<count;i++) {
                int at=8+i*532;
                if (Marshal.ReadInt32(list,at+528)!=1) continue;
                var id=(Guid)Marshal.PtrToStructure(new IntPtr(list.ToInt64()+at),typeof(Guid));
                bool scan,stream;
                if (Read(id,Scan,out scan) && Read(id,Stream,out stream)) found.Add(new Item {id=id.ToString(),scan=scan,stream=stream});
            }
        } finally {WlanFreeMemory(list);}
        return found.ToArray();
    }
    public static bool Set(string text,bool scan,bool stream) {
        var id=new Guid(text);
        int a=scan?1:0, b=stream?1:0;
        bool first=WlanSetInterface(handle,ref id,Scan,4,ref a,IntPtr.Zero)==0;
        bool second=WlanSetInterface(handle,ref id,Stream,4,ref b,IntPtr.Zero)==0;
        return first || second;
    }
}
'@
$opened = $false
try {
  $opened = try { [WifiPolicy]::Open() } catch { $false }
  if ($Mode -eq 'inspect') {
    $items = if ($opened) { @([WifiPolicy]::Connected()) } else { @() }
    $result = @{ ok = $true; items = @($items) }
  } else {
    $rows = [Console]::In.ReadLine() | ConvertFrom-Json
    if (!$opened) { throw 'O serviço de Wi-Fi do Windows não respondeu.' }
    $changed = 0
    foreach ($row in $rows) {
      $done = if ($Mode -eq 'hold') { [WifiPolicy]::Set($row.id, $false, $true) } else { [WifiPolicy]::Set($row.id, [bool]$row.scan, [bool]$row.stream) }
      if ($done) { $changed++ }
    }
    $result = @{ ok = $true; changed = $changed }
  }
} catch { $result = @{ ok = $false; error = $_.Exception.Message } }
[Console]::Out.WriteLine(($result | ConvertTo-Json -Depth 4 -Compress))
[Console]::Out.Flush()
if ($Mode -eq 'hold' -and $result.ok) { [void][Console]::In.ReadToEnd() }
if ($opened) { [WifiPolicy]::Close() }
