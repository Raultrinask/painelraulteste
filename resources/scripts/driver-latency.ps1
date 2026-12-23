param([ValidateRange(3,60)][int]$Seconds = 15)
# Só leitura: grava por alguns segundos os eventos DPC e ISR do Windows e soma o tempo por driver.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
public static class DriverLatency {
    [DllImport("advapi32.dll", CharSet=CharSet.Unicode)] static extern ulong OpenTraceW(IntPtr logfile);
    [DllImport("advapi32.dll")] static extern int ProcessTrace(ulong[] handles, uint count, IntPtr start, IntPtr end);
    [DllImport("advapi32.dll")] static extern int CloseTrace(ulong handle);
    [DllImport("psapi.dll")] static extern bool EnumDeviceDrivers([Out] IntPtr[] list, uint size, out uint needed);
    [DllImport("psapi.dll", CharSet=CharSet.Unicode)] static extern uint GetDeviceDriverBaseNameW(IntPtr image, StringBuilder name, uint size);
    delegate void Callback(IntPtr record);
    static readonly Guid PerfInfo=new Guid("ce1dbfb4-137e-4da6-87b0-3f59aa102cbc");
    public class Row { public string driver; public long count; public double maxUs; public double totalMs; public long over100; public long over1000; }
    static List<KeyValuePair<ulong,string>> images;
    static Dictionary<string,Row> rows;
    static double perUs;

    static void LoadImages() {
        images=new List<KeyValuePair<ulong,string>>();
        uint needed;
        EnumDeviceDrivers(null,0,out needed);
        var list=new IntPtr[needed/IntPtr.Size+64];
        if (!EnumDeviceDrivers(list,(uint)(list.Length*IntPtr.Size),out needed)) return;
        for (int i=0;i<needed/IntPtr.Size && i<list.Length;i++) {
            if (list[i]==IntPtr.Zero) continue;
            var name=new StringBuilder(260);
            if (GetDeviceDriverBaseNameW(list[i],name,260)>0) images.Add(new KeyValuePair<ulong,string>((ulong)list[i].ToInt64(),name.ToString().ToLowerInvariant()));
        }
        images.Sort((a,b)=>a.Key.CompareTo(b.Key));
    }
    static string Find(ulong address) {
        string name=null;
        foreach (var image in images) { if (image.Key>address) break; name=image.Value; }
        return name ?? "desconhecido";
    }
    static void OnEvent(IntPtr r) {
        if (Marshal.ReadInt16(r,86)<16) return;
        int code=Marshal.ReadByte(r,45);
        // 66, 68 e 69 são DPC. 67 e 50 são ISR.
        if (code!=66 && code!=67 && code!=68 && code!=69 && code!=50) return;
        if ((Guid)Marshal.PtrToStructure(new IntPtr(r.ToInt64()+24),typeof(Guid))!=PerfInfo) return;
        IntPtr data=Marshal.ReadIntPtr(r,96);
        double us=(Marshal.ReadInt64(r,16)-Marshal.ReadInt64(data))/perUs;
        if (us<0 || us>10000000) return;
        string name=Find((ulong)Marshal.ReadInt64(data,8));
        Row row;
        if (!rows.TryGetValue(name,out row)) rows[name]=row=new Row {driver=name};
        row.count++; row.totalMs+=us/1000;
        if (us>row.maxUs) row.maxUs=us;
        if (us>100) row.over100++;
        if (us>1000) row.over1000++;
    }
    public static Row[] Read(string file) {
        rows=new Dictionary<string,Row>();
        perUs=System.Diagnostics.Stopwatch.Frequency/1000000.0;
        LoadImages();
        Callback callback=OnEvent;
        // EVENT_TRACE_LOGFILEW em 64 bits: 448 bytes.
        IntPtr log=Marshal.AllocHGlobal(448), name=Marshal.StringToHGlobalUni(file);
        try {
            for (int i=0;i<448;i+=8) Marshal.WriteInt64(log,i,0);
            Marshal.WriteIntPtr(log,0,name);
            Marshal.WriteInt32(log,28,0x10001000);
            Marshal.WriteIntPtr(log,424,Marshal.GetFunctionPointerForDelegate(callback));
            ulong handle=OpenTraceW(log);
            if (handle==ulong.MaxValue) throw new IOException("O Windows não abriu a medição.");
            int code=ProcessTrace(new[]{handle},1,IntPtr.Zero,IntPtr.Zero);
            CloseTrace(handle);
            if (code!=0) throw new IOException("O Windows não leu a medição. Código "+code+".");
        } finally {Marshal.FreeHGlobal(log);Marshal.FreeHGlobal(name);GC.KeepAlive(callback);}
        var result=new Row[rows.Count];
        rows.Values.CopyTo(result,0);
        return result;
    }
}
'@
$logman = "$env:SystemRoot\System32\logman.exe"
$session = 'NT Kernel Logger'
$file = Join-Path ([IO.Path]::GetTempPath()) ("raul-latencia-" + [guid]::NewGuid().ToString('N') + '.etl')
$started = $false
try {
  if (![Environment]::Is64BitProcess) { throw 'A medição precisa do Windows de 64 bits.' }
  # O Windows 11 24H2 só informa o endereço dos drivers com este privilégio.
  [Diagnostics.Process]::EnterDebugMode()
  $text = & $logman start $session -p 'Windows Kernel Trace' '(dpc,isr)' -o $file -ct perf -bs 256 -nb 32 128 -ets 2>&1
  if ($LASTEXITCODE -ne 0) { throw "O Windows não iniciou a medição. Feche outros programas de diagnóstico e tente de novo. $($text -join ' ')" }
  $started = $true
  Start-Sleep -Seconds $Seconds
  & $logman stop $session -ets | Out-Null
  $started = $false
  $rows = @([DriverLatency]::Read($file) | Sort-Object maxUs -Descending)
  $result = @{ ok = $true; seconds = $Seconds; drivers = @(foreach ($r in $rows) {
    @{ driver = $r.driver; count = $r.count; maxUs = [math]::Round($r.maxUs, 1); totalMs = [math]::Round($r.totalMs, 2); over100 = $r.over100; over1000 = $r.over1000 }
  }) }
} catch { $result = @{ ok = $false; error = $_.Exception.Message } }
finally {
  if ($started) { & $logman stop $session -ets | Out-Null }
  if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file -Force -ErrorAction SilentlyContinue }
}
$result | ConvertTo-Json -Depth 4 -Compress
