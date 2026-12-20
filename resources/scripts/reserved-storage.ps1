param([ValidateSet('status','enable','disable')][string]$Operation = 'status')
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$ErrorActionPreference = 'Stop'

function Read-ReserveState {
  if (Get-Command Get-WindowsReservedStorageState -ErrorAction SilentlyContinue) {
    try {
      $info = Get-WindowsReservedStorageState -ErrorAction Stop
      $state = [string]$info.ReservedStorageState
      if ($state -in @('Enabled','Disabled')) { return $state }
    } catch {
      # O DISM em inglês também atende versões com módulo PowerShell indisponível.
    }
  }
  $output = (& dism.exe /English /Online /Get-ReservedStorageState 2>&1 | Out-String).Trim()
  if ($LASTEXITCODE -ne 0) { throw "Não foi possível consultar a reserva pelo DISM (código $LASTEXITCODE)." }
  if ($output -match '(?im)^\s*Reserved storage(?: state)?\s*(?:is\s+|:\s*)(enabled|disabled)\.?\s*$') {
    return $Matches[1]
  }
  throw "O DISM não informou um estado reconhecido para a reserva."
}

function Invoke-ReserveChange([string]$Operation) {
  $state = Read-ReserveState
  if ($Operation -ne 'status') {
    $target = if ($Operation -eq 'disable') { 'Disabled' } else { 'Enabled' }
    if ($state -ne $target) {
      $details = (& dism.exe /English /Online /Set-ReservedStorageState "/State:$target" /NoRestart 2>&1 | Out-String).Trim()
      $code = $LASTEXITCODE
      if ($code -eq 3010) { throw 'O Windows solicitou uma reinicialização. Reinicie e consulte a reserva novamente.' }
      if ($code -ne 0) {
        if ($details -match 'in use|servicing operations|0x800f0975') {
          throw 'O Windows está usando a reserva. Aguarde o Windows Update concluir e tente novamente.'
        }
        throw "O DISM não conseguiu alterar a reserva (código $code). Consulte o log DISM do Windows."
      }
      $state = Read-ReserveState
      if ($state -ne $target) { throw 'O Windows ainda não confirmou a mudança. Verifique se há atualizações pendentes e atualize a leitura.' }
    }
  }
  return @{ ok = $true; enabled = ($state -eq 'Enabled'); state = $state }
}

if ($MyInvocation.InvocationName -ne '.') {
  try {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    if (-not ([Security.Principal.WindowsPrincipal]::new($identity)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
      throw 'Abra o painel como administrador para consultar ou alterar a reserva do Windows.'
    }
    $result = Invoke-ReserveChange $Operation
  } catch {
    $result = @{ ok = $false; enabled = $null; error = $_.Exception.Message }
  }
  $result | ConvertTo-Json -Compress
}
