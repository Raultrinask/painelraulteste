# Só leitura: quanto o OBS leve está usando agora. CPU e placa de vídeo em % do PC inteiro, como no Gerenciador de Tarefas.
param([Parameter(Mandatory)][string]$Root, [ValidateRange(1, 60)][int]$Seconds = 2)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)

# PDH com os nomes em inglês: funciona em Windows de qualquer idioma e não depende do serviço de Registro Remoto.
$pdh = @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public sealed class RaulGpuUse {
  [StructLayout(LayoutKind.Sequential)] struct Value { public uint Status; public double Number; }
  [StructLayout(LayoutKind.Sequential)] struct Item { public IntPtr Name; public Value Value; }
  [DllImport("pdh.dll", CharSet = CharSet.Unicode)] static extern uint PdhOpenQueryW(string source, IntPtr user, out IntPtr query);
  [DllImport("pdh.dll", CharSet = CharSet.Unicode)] static extern uint PdhAddEnglishCounterW(IntPtr query, string path, IntPtr user, out IntPtr counter);
  [DllImport("pdh.dll")] static extern uint PdhCollectQueryData(IntPtr query);
  [DllImport("pdh.dll", CharSet = CharSet.Unicode)] static extern uint PdhGetFormattedCounterArrayW(IntPtr counter, uint format, ref uint size, out uint count, IntPtr items);
  readonly IntPtr query;
  readonly List<IntPtr> counters = new List<IntPtr>();
  static void Check(uint status) { if (status != 0) throw new InvalidOperationException("PDH 0x" + status.ToString("X8")); }
  public RaulGpuUse(string[] paths) {
    Check(PdhOpenQueryW(null, IntPtr.Zero, out query));
    foreach (var path in paths) { IntPtr counter; Check(PdhAddEnglishCounterW(query, path, IntPtr.Zero, out counter)); counters.Add(counter); }
    Check(PdhCollectQueryData(query));
  }
  public double Busiest() {
    Check(PdhCollectQueryData(query));
    var engines = new Dictionary<string, double>();
    foreach (var counter in counters) {
      uint size = 0, count;
      uint status = PdhGetFormattedCounterArrayW(counter, 0x200, ref size, out count, IntPtr.Zero);
      if (status != 0x800007D2) { Check(status); continue; }
      var buffer = Marshal.AllocHGlobal((int)size);
      try {
        Check(PdhGetFormattedCounterArrayW(counter, 0x200, ref size, out count, buffer));
        for (int i = 0; i < count; i++) {
          var item = (Item)Marshal.PtrToStructure(new IntPtr(buffer.ToInt64() + i * Marshal.SizeOf(typeof(Item))), typeof(Item));
          if (item.Value.Status > 1) continue;
          // O nome é pid_<processo>_<placa>_<parte>. Programas auxiliares do OBS somam na mesma parte.
          var name = Marshal.PtrToStringUni(item.Name);
          var engine = name.Substring(name.IndexOf('_', 4) + 1);
          double sum;
          engines.TryGetValue(engine, out sum);
          engines[engine] = sum + item.Value.Number;
        }
      } finally { Marshal.FreeHGlobal(buffer); }
    }
    if (engines.Count == 0) throw new InvalidOperationException("sem leitura da placa para este programa");
    double max = 0;
    foreach (var value in engines.Values) max = Math.Max(max, value);
    return max;
  }
}
'@

try {
  $folder = $Root.TrimEnd('\') + '\'
  # Fontes de navegador rodam em programas auxiliares dentro da mesma pasta.
  $all = @(Get-Process -Name 'obs*' -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith($folder, [StringComparison]::OrdinalIgnoreCase) })
  if (!@($all | Where-Object { $_.ProcessName -eq 'obs64' }).Count) {
    $result = @{ ok = $true; running = $false }
  } else {
    $gpu = $null; $gpuError = ''
    # O contador da placa só existe em alguns drivers. Sem ele, o painel diz que não conseguiu medir.
    try {
      Add-Type -TypeDefinition $pdh
      $gpu = New-Object RaulGpuUse (, [string[]]@($all | ForEach-Object { "\GPU Engine(pid_$($_.Id)_*)\Utilization Percentage" }))
    } catch { $gpu = $null; $gpuError = $_.Exception.GetBaseException().Message }
    $before = 0.0
    foreach ($p in $all) { $before += $p.TotalProcessorTime.TotalSeconds }
    $clock = [Diagnostics.Stopwatch]::StartNew()
    Start-Sleep -Seconds $Seconds
    $after = 0.0; $ram = 0
    foreach ($p in $all) { $p.Refresh(); $after += $p.TotalProcessorTime.TotalSeconds; $ram += $p.WorkingSet64 }
    $elapsed = $clock.Elapsed.TotalSeconds
    # Cada parte da placa (3D, vídeo, cópia) tem o seu uso. Vale a mais ocupada.
    $busiest = $null
    if ($gpu) { try { $busiest = [Math]::Round([Math]::Min(100.0, $gpu.Busiest()), 1) } catch { $gpuError = $_.Exception.GetBaseException().Message } }
    $result = @{
      ok = $true; running = $true
      ramMb = [Math]::Round($ram / 1MB)
      cpu = [Math]::Round([Math]::Min(100.0, 100.0 * ($after - $before) / $elapsed / [Environment]::ProcessorCount), 1)
      gpu = $busiest
      gpuError = $gpuError
    }
  }
} catch { $result = @{ ok = $false; error = $_.Exception.Message } }
$result | ConvertTo-Json -Compress
