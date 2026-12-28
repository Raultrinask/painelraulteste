# Só leitura: quanto o OBS leve está usando agora. CPU e placa de vídeo em % do PC inteiro, como no Gerenciador de Tarefas.
param([Parameter(Mandatory)][string]$Root, [ValidateRange(1, 60)][int]$Seconds = 2)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)

try {
  $folder = $Root.TrimEnd('\') + '\'
  # Fontes de navegador rodam em programas auxiliares dentro da mesma pasta.
  $all = @(Get-Process -Name 'obs*' -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith($folder, [StringComparison]::OrdinalIgnoreCase) })
  if (!@($all | Where-Object { $_.ProcessName -eq 'obs64' }).Count) {
    $result = @{ ok = $true; running = $false }
  } else {
    $gpu = @()
    try {
      # O contador da placa só existe em alguns drivers. Sem ele, o painel diz que não conseguiu medir.
      $category = New-Object Diagnostics.PerformanceCounterCategory 'GPU Engine'
      $prefixes = @($all | ForEach-Object { "pid_$($_.Id)_" })
      $gpu = @($category.GetInstanceNames() | Where-Object { $name = $_; @($prefixes | Where-Object { $name.StartsWith($_) }).Count } | ForEach-Object {
        New-Object Diagnostics.PerformanceCounter 'GPU Engine', 'Utilization Percentage', $_, $true
      })
      foreach ($counter in $gpu) { [void]$counter.NextValue() }
    } catch { $gpu = @() }
    $before = 0.0
    foreach ($p in $all) { $before += $p.TotalProcessorTime.TotalSeconds }
    $clock = [Diagnostics.Stopwatch]::StartNew()
    Start-Sleep -Seconds $Seconds
    $after = 0.0; $ram = 0
    foreach ($p in $all) { $p.Refresh(); $after += $p.TotalProcessorTime.TotalSeconds; $ram += $p.WorkingSet64 }
    $elapsed = $clock.Elapsed.TotalSeconds
    # Cada parte da placa (3D, vídeo, cópia) tem o seu uso. Vale a mais ocupada.
    $engines = @{}
    foreach ($counter in $gpu) {
      try { $engines[($counter.InstanceName -replace '^pid_\d+_', '')] += [double]$counter.NextValue() } catch { }
    }
    $busiest = ($engines.Values | Measure-Object -Maximum).Maximum
    $result = @{
      ok = $true; running = $true
      ramMb = [Math]::Round($ram / 1MB)
      cpu = [Math]::Round([Math]::Min(100, 100 * ($after - $before) / $elapsed / [Environment]::ProcessorCount), 1)
      gpu = $(if ($engines.Count) { [Math]::Round([Math]::Min(100, $busiest), 1) } else { $null })
    }
  }
} catch { $result = @{ ok = $false; error = $_.Exception.Message } }
$result | ConvertTo-Json -Compress
