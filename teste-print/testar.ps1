$ErrorActionPreference='Continue'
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
function Foto($n){try{$b=[Windows.Forms.SystemInformation]::VirtualScreen;$i=New-Object Drawing.Bitmap $b.Width,$b.Height;$g=[Drawing.Graphics]::FromImage($i);$g.CopyFromScreen($b.X,$b.Y,0,0,$i.Size);$i.Save("$pwd\saida\$n.png");$g.Dispose();$i.Dispose()}catch{"foto $n falhou: $_"}}
Get-ComputerInfo OsName,OsBuildNumber,WindowsVersion | Format-List
"sessao $((Get-Process -Id $PID).SessionId) usuario $env:USERNAME"
Get-AppxPackage *ScreenSketch* | Format-List Name,Version,Status
Get-Process explorer,ShellExperienceHost,StartMenuExperienceHost,SnippingTool,ShellHost -ErrorAction SilentlyContinue | Format-Table Name,Id,SessionId
[U]::All()
Foto '0-inicio'
'--- Win+Shift+S'
[U]::Combo(); Start-Sleep 6; Foto '1-atalho'; [U]::All(); "centro: $([U]::At(500,400))"
'--- ms-screenclip'
Start-Process 'ms-screenclip:'; Start-Sleep 8; Foto '2-uri'; [U]::All(); "centro: $([U]::At(500,400))"
Get-Process SnippingTool,ScreenClippingHost -ErrorAction SilentlyContinue | Format-Table Name,Id,SessionId
