param([string]$Versoes = 'antes')
$ErrorActionPreference = 'Stop'
$out = "$PWD\resultado.jsonl"; $env:BENCH_OUT = $out
$electron = "$PWD\node_modules\electron\dist\electron.exe"
Add-Type -Namespace N -Name P -MemberDefinition '[DllImport("ntdll.dll")] public static extern int NtSuspendProcess(IntPtr h); [DllImport("ntdll.dll")] public static extern int NtResumeProcess(IntPtr h); [DllImport("kernel32.dll")] public static extern IntPtr OpenProcess(uint a, bool b, int pid);'
# 150 programas de exemplo
$base = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall'
1..150 | ForEach-Object { $k = "$base\Bench$_"; New-Item $k -Force | Out-Null; @{DisplayName="Programa de Exemplo $_";Publisher="Exemplo";DisplayVersion="1.$_";InstallLocation="C:\Exemplo\P$_";UninstallString="C:\Exemplo\P$_\unins000.exe"}.GetEnumerator() | ForEach-Object { Set-ItemProperty $k $_.Key $_.Value } }
$ps = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
function Etapa($nome, $bloco) { $t = [Diagnostics.Stopwatch]::StartNew(); & $bloco | Out-Null; "ETAPA $nome $($t.ElapsedMilliseconds) ms" }
foreach ($i in 1..2) {
  Etapa 'powershell vazio' { & $ps -NoProfile -Command '1' }
  Etapa 'scan-uninstaller.ps1' { & $ps -NoProfile -ExecutionPolicy Bypass -File antes\resources\scripts\scan-uninstaller.ps1 }
  Etapa 'consulta de discos (CIM)' { & $ps -NoProfile -Command "Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | ConvertTo-Json" }
}
function Medir($cenario) {
  foreach ($v in $Versoes -split ',') { foreach ($i in 1..$(if ($cenario -eq 'wmi-travado') {1} else {3})) {
    $env:BENCH_ROOT = "$PWD\$v"; $env:BENCH_LABEL = "$cenario|$v|$i"
    & $electron "$PWD\medicao\main.cjs" 2>&1 | Out-Null
    # Espera o processo de janela terminar
    while (Get-Process electron -ErrorAction SilentlyContinue) { Start-Sleep -Milliseconds 200 }
  } }
}
Medir 'normal'
$burn = 1..([Environment]::ProcessorCount * 4) | ForEach-Object { Start-Process node -ArgumentList '-e','"while(1){}"' -PassThru -WindowStyle Hidden }
Medir 'cpu-ocupada'
$burn | Stop-Process -Force
$wmi = (Get-CimInstance Win32_Service -Filter "Name='Winmgmt'").ProcessId
$h = [N.P]::OpenProcess(0x1F0FFF, $false, $wmi)
"WMI pid $wmi suspenso: $([N.P]::NtSuspendProcess($h))"
try { Medir 'wmi-travado' } finally { [void][N.P]::NtResumeProcess($h) }
Get-Content $out
