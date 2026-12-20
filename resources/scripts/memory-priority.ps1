param([Parameter(Mandatory=$true)][ValidateSet('inspect','apply','undo')][string]$Mode)
$ErrorActionPreference = 'Stop'
$rows = [Console]::In.ReadToEnd() | ConvertFrom-Json
[Console]::OutputEncoding = [Text.Encoding]::UTF8

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Diagnostics;
public static class RamPolicy {
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint rights, bool inherit, int pid);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll")] static extern bool GetProcessTimes(IntPtr h, out long created, out long end, out long kernel, out long user);
    [DllImport("kernel32.dll")] static extern bool GetProcessInformation(IntPtr h, int kind, out uint data, uint size);
    [DllImport("kernel32.dll")] static extern bool SetProcessInformation(IntPtr h, int kind, ref uint data, uint size);
    [DllImport("advapi32.dll")] static extern bool OpenProcessToken(IntPtr h, uint access, out IntPtr token);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out int pid);
    static bool Background(string name) {
        int pid;
        if (GetWindowThreadProcessId(GetForegroundWindow(),out pid)==0) return false;
        using (var active=Process.GetProcessById(pid)) {
            return !String.Equals(name, active.ProcessName, StringComparison.OrdinalIgnoreCase);
        }
    }
    public class Result {
        public int pid;
        public string key;
        public string started;
        public uint original;
        public string state;
    }
    public static Result Run(string mode,int pid,string name,string stamp,uint original) {
        Result result=new Result {pid=pid,key=name,started=stamp,original=original,state="skipped"};
        IntPtr h=IntPtr.Zero, token=IntPtr.Zero;
        try {
            if (pid<=4 || pid==Process.GetCurrentProcess().Id) return result;
            // PROCESS_QUERY_INFORMATION, mais PROCESS_SET_INFORMATION somente ao mudar.
            h=OpenProcess(mode=="inspect" ? 0x400u : 0x600u,false,pid);
            if (h==IntPtr.Zero) return result;
            long created,end,kernel,user;
            if (!GetProcessTimes(h,out created,out end,out kernel,out user)) return result;
            string id=created.ToString();
            if (mode!="inspect" && stamp!=id) {result.state="gone"; return result;}
            using (var p=Process.GetProcessById(pid)) {
                if (p.SessionId!=Process.GetCurrentProcess().SessionId ||
                    !String.Equals(name,p.ProcessName,StringComparison.OrdinalIgnoreCase)) return result;
            }
            if (!OpenProcessToken(h,8u,out token)) return result;
            using (var userId=new WindowsIdentity(token))
            using (var me=WindowsIdentity.GetCurrent()) {
                if (!me.User.Equals(userId.User)) return result;
            }
            uint current;
            if (!GetProcessInformation(h,0,out current,4)) return result;
            if (mode!="undo" && !Background(name)) return result;
            if (mode=="inspect") {
                result.started=id;
                result.original=current;
                result.state="read";
                return result;
            }
            if (original!=4 && original!=5) return result;
            if (mode=="undo" && current!=3) {result.state="restored";return result;}
            if (mode=="apply" && current!=original) return result;
            uint target=mode=="undo" ? original : 3u;
            if (!SetProcessInformation(h,0,ref target,4)) return result;
            result.state=GetProcessInformation(h,0,out current,4) && current==target ? "changed" : "unknown";
        } catch { }
        finally {
            if(token!=IntPtr.Zero) CloseHandle(token);
            if(h!=IntPtr.Zero) CloseHandle(h);
        }
        return result;
    }
}
'@
$results = foreach ($item in $rows) {
    [RamPolicy]::Run($Mode, [int]$item.pid, [string]$item.key, [string]$item.started, [uint32]$item.original)
}
ConvertTo-Json -InputObject @($results) -Compress
