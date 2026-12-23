param([string]$Cenario='base'); $Cenario=$Cenario -replace '-2$',''
$ErrorActionPreference='Continue';$ProgressPreference='SilentlyContinue'
New-Item saida -ItemType Directory -Force | Out-Null
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
Add-Type @'
using System;using System.Text;using System.Collections.Generic;using System.Runtime.InteropServices;
public static class U{
 [StructLayout(LayoutKind.Sequential)]public struct P{public int X,Y;}
 [StructLayout(LayoutKind.Sequential)]public struct R{public int L,T,Rr,B;}
 public delegate bool E(IntPtr h,IntPtr l);
 [DllImport("user32.dll")]public static extern bool EnumWindows(E e,IntPtr l);
 [DllImport("user32.dll")]public static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")]public static extern bool GetWindowRect(IntPtr h,out R r);
 [DllImport("user32.dll")]public static extern IntPtr WindowFromPoint(P p);
 [DllImport("user32.dll")]public static extern IntPtr GetAncestor(IntPtr h,uint f);
 [DllImport("user32.dll")]public static extern uint GetWindowThreadProcessId(IntPtr h,out int p);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)]public static extern int GetClassName(IntPtr h,StringBuilder s,int n);
 [DllImport("user32.dll")]public static extern bool SetCursorPos(int x,int y);
 [DllImport("user32.dll")]public static extern void mouse_event(uint f,int x,int y,uint d,UIntPtr e);
 [DllImport("user32.dll")]public static extern void keybd_event(byte k,byte s,uint f,UIntPtr e);
 public static string D(IntPtr h){int p;GetWindowThreadProcessId(h,out p);var s=new StringBuilder(200);GetClassName(h,s,200);R r;GetWindowRect(h,out r);string n="?";try{n=System.Diagnostics.Process.GetProcessById(p).ProcessName;}catch{}return n+" | "+s+" | "+r.L+","+r.T+","+r.Rr+","+r.B;}
 public static string At(int x,int y){P p;p.X=x;p.Y=y;return D(GetAncestor(WindowFromPoint(p),2));}
 public static List<string> All(){var l=new List<string>();EnumWindows((h,a)=>{if(IsWindowVisible(h))l.Add(D(h));return true;},IntPtr.Zero);return l;}
 public static void Combo(){byte[] k={0x5B,0x10,0x53};foreach(var b in k)keybd_event(b,0,0,UIntPtr.Zero);System.Threading.Thread.Sleep(80);for(int i=2;i>=0;i--)keybd_event(k[i],0,2,UIntPtr.Zero);}
}
'@
function Foto($n){try{$b=[Windows.Forms.SystemInformation]::VirtualScreen;$i=New-Object Drawing.Bitmap $b.Width,$b.Height;$g=[Drawing.Graphics]::FromImage($i);$g.CopyFromScreen($b.X,$b.Y,0,0,$i.Size);$s=New-Object Drawing.Bitmap $i,768,576;$m=New-Object IO.MemoryStream;$s.Save($m,[Drawing.Imaging.ImageFormat]::Jpeg);"IMG $n "+[Convert]::ToBase64String($m.ToArray());$g.Dispose()}catch{"foto $n falhou: $_"}}
"INICIO $Cenario"
Get-Process WWAHost,SystemPropertiesPerformance -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep 2
$grupos=@{
 lote='disable_advertising_id disable_suggested_content disable_lockscreen_ads disable_transparency disable_animations disable_start_recommendations'
 visual='disable_transparency disable_animations visualfx_performance classic_context_menu enable_taskbar_end_task'
 sistema='disable_windows_ai disable_cross_device_sync disable_telemetry disable_telemetry_tasks disable_bing_websearch disable_wsearch disable_sysmain disable_start_recommendations powershell_telemetry_optout disable_wpbt disable_wu_p2p'
 tela='disable_mpo disable_fse dxgi_flip_model disable_gamebar disable_gamebar_recording system_profile_games system_profile_responsiveness optimize_keyboard_response disable_sticky_keys'
}
$grupos.amigo='disable_suggested_content disable_bing_websearch disable_lockscreen_ads disable_start_recommendations visualfx_performance disable_fse system_profile_responsiveness disable_office_telemetry disable_nagle disable_sticky_keys disable_usb_selective_suspend disable_nic_interrupt_moderation disable_windows_ai dxgi_flip_model disable_telemetry_tasks detailed_bsod powershell_telemetry_optout disable_cross_device_sync'; $grupos.todos=$grupos.lote+' '+$grupos.visual+' '+$grupos.sistema+' '+$grupos.tela; $grupos.painel=$grupos.todos; $grupos['todos-2']=$grupos.todos
$r='resources\scripts'
foreach($t in ("$($grupos[$Cenario])" -split ' ' | ? {$_})){ $o=& powershell -NoProfile -ExecutionPolicy Bypass -File teste-print\optimize.ps1 -Tweak $t -Action apply -SnapshotDir "$pwd\snap" 2>&1; "$t -> $LASTEXITCODE $(if($LASTEXITCODE){$o})" }
if($Cenario -like 'servicos*'){
 $src=Get-Content src\electron\handlers\services.cjs -Raw -Encoding UTF8
 foreach($m in [regex]::Matches($src,'\{ id: "(\w+)".*?recommendation: "(\w+)"')){ $st=if($Cenario -eq 'servicos'){$m.Groups[2].Value}else{'disabled'}; $null=& powershell -NoProfile -ExecutionPolicy Bypass -File $r\services.ps1 -ServiceId $m.Groups[1].Value -State $st 2>&1; "$($m.Groups[1].Value) $st -> $LASTEXITCODE" }
}
if($Cenario -eq 'bloatware'){
 $env:RAUL_DEBLOATER_IDS='["Microsoft.ZuneVideo","Microsoft.ZuneMusic","Microsoft.BingNews","Microsoft.BingWeather","Microsoft.WindowsFeedbackHub","Microsoft.GetHelp","Microsoft.YourPhone","Microsoft.MicrosoftSolitaireCollection","Microsoft.People","Microsoft.WindowsMaps","Microsoft.XboxGameOverlay","Microsoft.XboxGamingOverlay"]'
 & powershell -NoProfile -ExecutionPolicy Bypass -File $r\uninstall-debloater.ps1
}
if($Cenario -ne 'base'){ Stop-Process -Name dwm -Force -ErrorAction SilentlyContinue; Start-Sleep 3 }
Stop-Process -Name explorer,SnippingTool,StartMenuExperienceHost -Force -ErrorAction SilentlyContinue; Start-Sleep 8
if(!(Get-Process explorer -ErrorAction SilentlyContinue)){Start-Process explorer; Start-Sleep 5}
reg add HKLM\SOFTWARE\Policies\Microsoft\Windows\OOBE /v DisablePrivacyExperience /t REG_DWORD /d 1 /f | Out-Null
foreach($i in 1..8){$w=Get-Process WWAHost,StartMenuExperienceHost -ErrorAction SilentlyContinue | ? {$_.Name -eq 'WWAHost'}; if($w){$w|Stop-Process -Force}; Start-Sleep 1}
if($Cenario -eq 'painel'){
 Invoke-WebRequest (Invoke-RestMethod https://api.github.com/repos/Raultrinask/painelraulteste/releases/tags/v7.7.1).assets.Where({$_.name -like '*.exe'})[0].browser_download_url -OutFile $env:TEMP\p.exe -UseBasicParsing
 Start-Process $env:TEMP\p.exe '/S'; foreach($i in 1..60){Start-Sleep 2; if(!(Get-Process p -ErrorAction SilentlyContinue)){break}}
 $exe=Get-ChildItem "$env:LOCALAPPDATA\Programs","$env:ProgramFiles" -Recurse -Filter 'Raul*.exe' -ErrorAction SilentlyContinue | ? {$_.Name -notlike '*ninstall*'} | select -First 1
 "painel: $($exe.FullName)"; if(!(Get-Process -Name $exe.BaseName -ErrorAction SilentlyContinue)){Start-Process $exe.FullName}; Start-Sleep 15; "processos do painel: $(@(Get-Process -Name $exe.BaseName -ErrorAction SilentlyContinue).Count)"; Foto 'painel'
}
$script:cliques=0
$f=New-Object Windows.Forms.Form; $f.Text='alvo'; $f.StartPosition='Manual'; $f.SetBounds(100,60,820,600); $f.TopMost=$true
$b=New-Object Windows.Forms.Button; $b.Dock='Fill'; $b.Text='ALVO'; $b.Add_MouseDown({$script:cliques++}); $f.Controls.Add($b); $f.Show(); $f.Activate()
function Espera($ms){$w=[Diagnostics.Stopwatch]::StartNew(); while($w.ElapsedMilliseconds -lt $ms){[Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 15}}
function Clique($x,$y){[U]::SetCursorPos($x,$y)|Out-Null; Espera 80; [U]::mouse_event(2,0,0,0,[UIntPtr]::Zero); Espera 60; [U]::mouse_event(4,0,0,0,[UIntPtr]::Zero); Espera 150}
function Tecla($k){[U]::keybd_event($k,0,0,[UIntPtr]::Zero); Espera 40; [U]::keybd_event($k,0,2,[UIntPtr]::Zero)}
foreach($i in 1..5){Espera 1200; $a=$script:cliques; Clique 500 600; if($script:cliques -gt $a){break}; if([U]::At(500,600) -like 'StartMenu*'){Tecla 0x5B}else{Tecla 0x1B}; Espera 800; $f.Activate()} "clique antes de tudo: $($script:cliques-$a) sob=$([U]::At(500,600))"
if($script:cliques -eq $a){Foto 'preparo'; "PREPARO FALHOU"; "FIM"; exit 0}
[U]::Combo(); foreach($i in 1..60){Espera 500; if([U]::At(500,360) -like '*Shell_SystemDialog*'){break}}; Espera 800; "primeira: $([U]::At(500,360))"
if([U]::At(500,360) -like '*Shell_SystemDialog*'){Clique 386 429; Espera 2500; "apos permitir: $([U]::At(500,360))"}
Foto 'permitido'; Tecla 0x1B; Espera 1500
$ruim=0
foreach($n in 1..20){
 $modo=@('recorte','esc','duplo')[$n%3]
 [U]::Combo(); if($modo -eq 'duplo'){Espera 250;[U]::Combo()}
 $w=[Diagnostics.Stopwatch]::StartNew(); while([U]::At(500,360) -notlike 'SnippingTool*' -and $w.ElapsedMilliseconds -lt 4000){Espera 60}
 $abriu=[U]::At(500,360) -like 'SnippingTool*'; $t=$w.ElapsedMilliseconds; Espera 700
 if($n -eq 2){Foto 'aberta'}
 if($modo -eq 'esc'){Tecla 0x1B}else{
  [U]::SetCursorPos(250,250)|Out-Null; Espera 80; [U]::mouse_event(2,0,0,0,[UIntPtr]::Zero); foreach($d in 1..8){[U]::SetCursorPos(250+$d*30,250+$d*20)|Out-Null; Espera 25}; [U]::mouse_event(4,0,0,0,[UIntPtr]::Zero)}
 Espera 1500; $sob=[U]::At(500,600); $a=$script:cliques; Clique 500 600; $ok=$script:cliques -gt $a; if(!$ok){$ruim++; if($ruim -le 2){Foto "presa$n"}}
 "$n $modo abriu=$abriu ${t}ms clique=$ok sob=$sob"
 if(!$ok){Tecla 0x1B; Espera 800}
}
"RESULTADO $Cenario travas=$ruim de 20"
Foto 'fim'
"FIM"
