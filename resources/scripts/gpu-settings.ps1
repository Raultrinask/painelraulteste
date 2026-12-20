param(
  [ValidateSet("info","read","system","performance","saving")][string]$Mode = "info",
  [string]$GamePath = ""
)
$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)

function Get-Preference([string]$Value) {
  if ($Value -match '(?:^|;)\s*GpuPreference=2(?:;|$)') { return 'performance' }
  if ($Value -match '(?:^|;)\s*GpuPreference=1(?:;|$)') { return 'saving' }
  return 'system'
}

function Merge-Preference([string]$Value, [string]$Choice) {
  $parts = @($Value -split ';' | Where-Object { $_ -and $_ -notmatch '^\s*GpuPreference=' })
  if ($Choice -eq 'performance') { $parts += 'GpuPreference=2' }
  if ($Choice -eq 'saving') { $parts += 'GpuPreference=1' }
  if (!$parts.Count) { return '' }
  return ($parts -join ';') + ';'
}

if ($MyInvocation.InvocationName -eq '.') { return }
try {
  if ($Mode -eq 'info') {
    $controllers = @(Get-CimInstance -ClassName Win32_VideoController | ForEach-Object {
      [pscustomobject]@{ name = $_.Name; driver = $_.DriverVersion; width = $_.CurrentHorizontalResolution; height = $_.CurrentVerticalResolution; hz = $_.CurrentRefreshRate }
    })
    $hags = Get-ItemPropertyValue -LiteralPath 'HKLM:\SYSTEM\CurrentControlSet\Control\GraphicsDrivers' -Name HwSchMode -ErrorAction SilentlyContinue
    $result = @{ ok = $true; adapters = $controllers; hags = $hags }
  } else {
    if (![IO.Path]::IsPathRooted($GamePath) -or [IO.Path]::GetExtension($GamePath) -ne '.exe' -or ![IO.File]::Exists($GamePath)) { throw 'Selecione o executável do jogo novamente.' }
    $subkey = 'Software\Microsoft\DirectX\UserGpuPreferences'
    $key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($subkey, ($Mode -ne 'read'))
    try {
      $old = if ($key) { [string]$key.GetValue($GamePath, '') } else { '' }
      if ($Mode -ne 'read') {
        $new = Merge-Preference $old $Mode
        if ($new -ne $old) {
          if (!$key) { $key = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey($subkey) }
          if ($new) { $key.SetValue($GamePath, $new, [Microsoft.Win32.RegistryValueKind]::String) }
          else { $key.DeleteValue($GamePath, $false) }
        }
      }
      $value = if ($key) { [string]$key.GetValue($GamePath, '') } else { '' }
      if ($Mode -ne 'read' -and $value -ne $new) { throw 'O Windows não confirmou a preferência gráfica.' }
      $result = @{ ok = $true; preference = (Get-Preference $value) }
    } finally { if ($key) { $key.Dispose() } }
  }
} catch { $result = @{ ok = $false; error = $_.Exception.Message } }
$result | ConvertTo-Json -Depth 4 -Compress
