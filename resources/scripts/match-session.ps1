param([Parameter(Mandatory=$true)][ValidateSet('inspect','apply','restore')][string]$Mode)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$data = [Console]::In.ReadToEnd() | ConvertFrom-Json
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$prefix = 'RaulPartida_'
$defragPath = '\Microsoft\Windows\Defrag\'
$defragName = 'ScheduledDefrag'

function Get-Search { Get-Service -Name WSearch -ErrorAction SilentlyContinue }
function Get-Defrag { Get-ScheduledTask -TaskPath $defragPath -TaskName $defragName -ErrorAction SilentlyContinue }
function Remove-Limits {
  # Só as políticas criadas aqui, e só no armazenamento temporário.
  @(Get-NetQosPolicy -PolicyStore ActiveStore -ErrorAction SilentlyContinue | Where-Object { $_.Name -like "$prefix*" }) |
    ForEach-Object { Remove-NetQosPolicy -Name $_.Name -PolicyStore ActiveStore -Confirm:$false -ErrorAction Stop }
}

try {
  $result = @{ ok = $true }
  if ($Mode -eq 'inspect') {
    $search = Get-Search
    $defrag = Get-Defrag
    $result.search = [bool]($search -and $search.Status -eq 'Running')
    $result.defrag = [bool]($defrag -and $defrag.State -eq 'Ready')
  }
  if ($Mode -eq 'apply') {
    if ($data.search) { Stop-Service -Name WSearch -Force -ErrorAction Stop }
    if ($data.defrag) { Disable-ScheduledTask -TaskPath $defragPath -TaskName $defragName -ErrorAction Stop | Out-Null }
    $limited = 0
    if ($data.qos) {
      Remove-Limits
      if ([int]$data.mbps -notin 1,2,5) { throw 'Limite de envio inválido.' }
      foreach ($exe in @($data.executables)) {
        if ($exe -notmatch '^[A-Za-z0-9._-]{1,60}\.exe$') { throw 'Aplicativo inválido.' }
        # ActiveStore não sobrevive a um reinício: o limite nunca fica preso no PC.
        New-NetQosPolicy -Name ($prefix + $exe) -AppPathNameMatchCondition $exe -ThrottleRateActionBitsPerSecond ([uint64]$data.mbps * 1000000) -PolicyStore ActiveStore -ErrorAction Stop | Out-Null
        $limited++
      }
    }
    $result.limited = $limited
  }
  if ($Mode -eq 'restore') {
    $failed = @()
    if ($data.qos) { try { Remove-Limits } catch { $failed += 'limite de envio' } }
    if ($data.defrag) {
      try { if ((Get-Defrag).State -eq 'Disabled') { Enable-ScheduledTask -TaskPath $defragPath -TaskName $defragName -ErrorAction Stop | Out-Null } }
      catch { $failed += 'desfragmentação' }
    }
    if ($data.search) {
      # Se a pessoa desativou o serviço durante a partida, a escolha dela é mantida.
      $search = Get-Search
      if ($search -and $search.StartType -ne 'Disabled' -and $search.Status -ne 'Running') {
        try { Start-Service -Name WSearch -ErrorAction Stop } catch { $failed += 'indexação' }
      }
    }
    if ($failed.Count) { throw ('Falta restaurar: ' + ($failed -join ', ') + '.') }
  }
} catch { $result = @{ ok = $false; error = $_.Exception.Message } }
$result | ConvertTo-Json -Compress
