param([ValidateRange(1,10)][int]$Seconds = 5)
# Conta quantas vezes por segundo cada mouse avisa o Windows. Não guarda posição nem cliques.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
try {
  Add-Type -ReferencedAssemblies System.Windows.Forms -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
public class RaulMouseRate : NativeWindow {
    [StructLayout(LayoutKind.Sequential)] struct Device { public ushort page, usage; public uint flags; public IntPtr target; }
    [StructLayout(LayoutKind.Sequential)] struct Header { public uint type, size; public IntPtr device, param; }
    [DllImport("user32.dll", SetLastError=true)] static extern bool RegisterRawInputDevices(Device[] list, uint count, uint size);
    [DllImport("user32.dll")] static extern uint GetRawInputData(IntPtr input, uint command, out Header data, ref uint size, uint header);
    const int WM_INPUT=0xFF, BucketMs=250;
    const uint INPUTSINK=0x100, REMOVE=1, HEADER=0x10000005;
    readonly Stopwatch clock=new Stopwatch();
    readonly Dictionary<IntPtr,int[]> counts=new Dictionary<IntPtr,int[]>();
    int buckets;
    protected override void WndProc(ref Message m) {
        if (m.Msg==WM_INPUT && clock.IsRunning) {
            Header h;
            uint size=(uint)Marshal.SizeOf(typeof(Header));
            uint got=GetRawInputData(m.LParam,HEADER,out h,ref size,size);
            int slot=(int)(clock.ElapsedMilliseconds/BucketMs);
            if (got!=0 && got!=UInt32.MaxValue && h.type==0 && slot<buckets) {
                int[] row;
                if (!counts.TryGetValue(h.device,out row)) counts[h.device]=row=new int[buckets];
                row[slot]++;
            }
        }
        base.WndProc(ref m);
    }
    // Uma linha por mouse, com a contagem de cada quarto de segundo.
    public static int[][] Measure(int seconds) {
        var w=new RaulMouseRate();
        w.buckets=seconds*1000/BucketMs;
        w.CreateHandle(new CreateParams { Parent=new IntPtr(-3) });
        uint size=(uint)Marshal.SizeOf(typeof(Device));
        try {
            var add=new Device {page=1,usage=2,flags=INPUTSINK,target=w.Handle};
            if (!RegisterRawInputDevices(new[]{add},1,size)) throw new Exception("O Windows não liberou a leitura do mouse.");
            w.clock.Start();
            while (w.clock.ElapsedMilliseconds<seconds*1000) { Application.DoEvents(); Thread.Sleep(1); }
            var remove=new Device {page=1,usage=2,flags=REMOVE,target=IntPtr.Zero};
            RegisterRawInputDevices(new[]{remove},1,size);
        } finally { w.DestroyHandle(); }
        var rows=new int[w.counts.Count][];
        w.counts.Values.CopyTo(rows,0);
        return rows;
    }
}
'@
  $rows = [RaulMouseRate]::Measure($Seconds)
  # Cópia item a item: o PowerShell 5.1 grava como objeto a lista que passou pelo pipeline.
  $devices = @(foreach ($row in $rows) { @{ buckets = @(foreach ($n in $row) { [int]$n }) } })
  $result = @{ ok = $true; bucketMs = 250; devices = $devices }
} catch { $result = @{ ok = $false; error = $_.Exception.Message } }
$result | ConvertTo-Json -Depth 4 -Compress
