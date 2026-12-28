# Cada consulta isolada, com limite de 20 s.
$q=[ordered]@{
 Vazio='1'; OS='Get-CimInstance Win32_OperatingSystem'; Placa='Get-CimInstance Win32_BaseBoard'; Cpu='Get-CimInstance Win32_Processor'; Video='Get-CimInstance Win32_VideoController'
 SecureBoot='Confirm-SecureBootUEFI'; Tpm='Get-Tpm'; TpmPnp='Get-CimInstance Win32_PnPEntity -Filter "PNPClass = ''SecurityDevices''"'; BitLocker='Get-BitLockerVolume'
 NetAdapter='Get-NetAdapter -Physical'; NetIP='Get-NetIPConfiguration'; ServicoWmi='Get-CimInstance Win32_Service -Filter "Name=''SysMain''"'; ServicoSCM='Get-Service SysMain'
}
foreach($k in $q.Keys){ $i=[Diagnostics.ProcessStartInfo]::new('powershell.exe',"-NoProfile -NonInteractive -EncodedCommand "+[Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes('$ProgressPreference="SilentlyContinue";'+$q[$k]+' | Out-Null'))); $i.UseShellExecute=$false
 $t=[Diagnostics.Stopwatch]::StartNew(); $p=[Diagnostics.Process]::Start($i); $ok=$p.WaitForExit(20000); if(!$ok){$p.Kill()}; "{0,-12} {1,6} ms {2}" -f $k,$t.ElapsedMilliseconds,$(if($ok){'ok'}else{'TRAVOU'}) }
