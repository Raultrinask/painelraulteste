param([string]$Versoes, [string]$Cenario)
$ErrorActionPreference = 'Stop'
$out = "$PWD\resultado.jsonl"; $env:BENCH_OUT = $out; New-Item $out -Force | Out-Null
$env:NODE_ENV = ''
$electron = "$PWD\node_modules\electron\dist\electron.exe"
Add-Type -Namespace N -Name P -MemberDefinition '[DllImport("ntdll.dll")] public static extern int NtSuspendProcess(IntPtr h); [DllImport("ntdll.dll")] public static extern int NtResumeProcess(IntPtr h); [DllImport("kernel32.dll")] public static extern IntPtr OpenProcess(uint a, bool b, int pid);'
$base = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall'
1..150 | ForEach-Object { $k = "$base\Bench$_"; New-Item $k -Force | Out-Null; @{DisplayName="Programa de Exemplo $_";Publisher="Exemplo";DisplayVersion="1.$_";InstallLocation="C:\Exemplo\P$_";UninstallString="C:\Exemplo\P$_\unins000.exe"}.GetEnumerator() | ForEach-Object { Set-ItemProperty $k $_.Key $_.Value } }
$rotas = '/limpeza','/otimizacao','/apps','/games','/discos','/memoria','/servicos','/drivers','/otimizacao-bios','/recuperacao','/benchmark','/software-updater','/panel-update','/debloater','/uninstaller','/system-repair','/network-cleanup','/componentes','/registry-system'
function Rodar($v, $modo, $lista, $limite) {
  $env:BENCH_ROOT = "$PWD\$v"; $env:BENCH_MODO = $modo; $env:BENCH_ROTAS = $lista -join ','; $env:BENCH_LIMITE = $limite; $env:BENCH_LABEL = "$Cenario|$v|$modo"
  $p = Start-Process $electron -ArgumentList "`"$PWD\medicao\main.cjs`"" -PassThru
  $p.WaitForExit()
}
$h = [IntPtr]::Zero; $burn = @()
if ($Cenario -eq 'pc-lento') { $burn = 1..([Environment]::ProcessorCount * 4) | ForEach-Object { Start-Process node -ArgumentList '-e','"while(1){}"' -PassThru -WindowStyle Hidden } }
if ($Cenario -eq 'wmi-travado') {
  $wmi = (Get-CimInstance Win32_Service -Filter "Name='Winmgmt'").ProcessId
  $h = [N.P]::OpenProcess(0x1F0FFF, $false, $wmi); "WMI $wmi suspenso: $([N.P]::NtSuspendProcess($h))"
}
try {
  foreach ($v in $Versoes -split ',') {
    if ($Cenario -ne 'wmi-travado') { Rodar $v 'sequencia' $rotas 90; foreach ($r in $(if ($Cenario -eq 'pc-lento') { '/uninstaller','/servicos','/drivers','/otimizacao-bios','/software-updater' } else { $rotas })) { Rodar $v 'direto' @($r) 90 } }
    else { Rodar $v 'direto' @('/uninstaller') 240; Rodar $v 'sequencia' $rotas 75 }
  }
} finally { $burn | Stop-Process -Force -ErrorAction SilentlyContinue; if ($h -ne [IntPtr]::Zero) { [void][N.P]::NtResumeProcess($h) } }
Get-Content $out
exit 0
