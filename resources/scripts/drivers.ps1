param(
  [Parameter(Mandatory=$true)][ValidateSet("gpu","chipset","bios","all")][string]$Kind,
  [string]$AcceptOptional = "false"
)

[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
[System.Threading.Thread]::CurrentThread.CurrentCulture = [System.Globalization.CultureInfo]::InvariantCulture

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
  Write-Host "[ERRO] Requer Administrador." -ForegroundColor Red
  exit 2
}

function Format-DriverDate($val) {
  if (-not $val) { return "N/D" }
  if ($val -is [datetime]) { return $val.ToString("yyyy-MM-dd") }
  try { return ([datetime]$val).ToString("yyyy-MM-dd") } catch { return [string]$val }
}

function Show-Gpu {
  Write-Host "== GPUs Detectadas =="
  Get-CimInstance Win32_VideoController | ForEach-Object {
    Write-Host ("Nome: {0}" -f $_.Name)
    Write-Host ("Driver: {0} | Data: {1}" -f $_.DriverVersion, (Format-DriverDate $_.DriverDate))
    Write-Host ("Fabricante: {0}" -f $_.AdapterCompatibility)
  }
  Write-Host ""
  Write-Host "Portais oficiais para download de drivers:"
  Write-Host "  NVIDIA : https://www.nvidia.com/Download/index.aspx"
  Write-Host "  AMD    : https://www.amd.com/en/support"
  Write-Host "  Intel  : https://www.intel.com/content/www/us/en/download-center"
}

function Show-Chipset {
  Write-Host "== Placa-mãe / Chipset =="
  $mb = Get-CimInstance Win32_BaseBoard
  if ($mb) {
    Write-Host ("Fabricante: {0}" -f $mb.Manufacturer)
    Write-Host ("Produto: {0}" -f $mb.Product)
    Write-Host ("Versão: {0}" -f $mb.Version)
  } else {
    Write-Host "(Informações não disponíveis)"
  }
  Write-Host ""
  Write-Host "Para drivers de chipset, acesse o portal oficial do fabricante:"
  Write-Host "  Intel   : https://www.intel.com/content/www/us/en/support/detect.html"
  Write-Host "  AMD     : https://www.amd.com/en/support"
}

function Show-Bios {
  Write-Host "== BIOS =="
  $bios = Get-CimInstance Win32_BIOS
  if ($bios) {
    Write-Host ("Versão: {0} | Fabricante: {1} | Data: {2}" -f $bios.SMBIOSBIOSVersion, $bios.Manufacturer, (Format-DriverDate $bios.ReleaseDate))
  } else {
    Write-Host "(Não disponível)"
  }
  Write-Host ""
  Write-Host "Atualização de BIOS é OPCIONAL e sensível. Utilize apenas o portal oficial do fabricante."
}

switch ($Kind) {
  "gpu"     { Show-Gpu }
  "chipset" { Show-Chipset }
  "bios"    { Show-Bios }
  "all"     { Show-Gpu; Write-Host ""; Show-Chipset; Write-Host ""; Show-Bios }
}

Write-Host ""
Write-Host ("[OK] Detecção concluída. AcceptOptional=" + $AcceptOptional) -ForegroundColor Green
exit 0
