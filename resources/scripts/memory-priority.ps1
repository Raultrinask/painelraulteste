param([Parameter(Mandatory=$true)][ValidateSet('inspect','apply','undo','topology')][string]$Mode)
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
    [StructLayout(LayoutKind.Sequential)] struct Throttle { public uint Version, Control, State; }
    [DllImport("kernel32.dll", EntryPoint="GetProcessInformation")] static extern bool GetThrottle(IntPtr h, int kind, ref Throttle data, uint size);
    [DllImport("kernel32.dll", EntryPoint="SetProcessInformation")] static extern bool SetThrottle(IntPtr h, int kind, ref Throttle data, uint size);
    [DllImport("kernel32.dll")] static extern uint GetPriorityClass(IntPtr h);
    [DllImport("kernel32.dll")] static extern bool SetPriorityClass(IntPtr h, uint value);
    const uint Normal=0x20, BelowNormal=0x4000;
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out int pid);
    static bool Background(string name) {
        int pid;
        if (GetWindowThreadProcessId(GetForegroundWindow(),out pid)==0) return false;
        using (var active=Process.GetProcessById(pid)) {
            return !String.Equals(name, active.ProcessName, StringComparison.OrdinalIgnoreCase);
        }
    }
    [DllImport("kernel32.dll")] static extern bool GetSystemCpuSetInformation(IntPtr data, uint size, out uint needed, IntPtr process, uint flags);
    [DllImport("kernel32.dll")] static extern bool GetProcessDefaultCpuSets(IntPtr h, uint[] ids, uint count, out uint needed);
    [DllImport("kernel32.dll")] static extern bool SetProcessDefaultCpuSets(IntPtr h, uint[] ids, uint count);
    public class Cpu { public uint id; public int group; public int core; public int eff; }
    public static Cpu[] Topology() {
        var list=new System.Collections.Generic.List<Cpu>();
        uint size;
        GetSystemCpuSetInformation(IntPtr.Zero,0,out size,IntPtr.Zero,0);
        if (size==0) return list.ToArray();
        IntPtr data=Marshal.AllocHGlobal((int)size);
        try {
            if (!GetSystemCpuSetInformation(data,size,out size,IntPtr.Zero,0)) return list.ToArray();
            for (int at=0; at<size; at+=Marshal.ReadInt32(data,at)) {
                if (Marshal.ReadInt32(data,at+4)!=0) continue;
                list.Add(new Cpu {id=(uint)Marshal.ReadInt32(data,at+8),group=Marshal.ReadInt16(data,at+12),
                    core=Marshal.ReadByte(data,at+15),eff=Marshal.ReadByte(data,at+18)});
            }
        } finally {Marshal.FreeHGlobal(data);}
        return list.ToArray();
    }
    static uint[] Current(IntPtr h) {
        uint n;
        if (GetProcessDefaultCpuSets(h,null,0,out n)) return new uint[0];
        var ids=new uint[n];
        return GetProcessDefaultCpuSets(h,ids,n,out n) ? ids : null;
    }
    static bool Same(uint[] a,uint[] b) {
        if (a==null || a.Length!=b.Length) return false;
        Array.Sort(a);
        var other=(uint[])b.Clone();
        Array.Sort(other);
        for (int i=0;i<a.Length;i++) if (a[i]!=other[i]) return false;
        return true;
    }
    // Preferência de núcleos do Windows (CPU Sets). Quem já tem escolha própria fica como está.
    static void Cores(IntPtr h,uint[] sets,bool undo) {
        if (sets==null || sets.Length==0) return;
        var now=Current(h);
        if (undo) { if (Same(now,sets)) SetProcessDefaultCpuSets(h,null,0); }
        else if (now!=null && now.Length==0) SetProcessDefaultCpuSets(h,sets,(uint)sets.Length);
    }
    public class Result {
        public int pid;
        public string key;
        public string started;
        public uint original;
        public uint cls;
        public uint ctl;
        public uint eco;
        public bool eff;
        public uint[] sets;
        public string state;
    }
    // Modo eficiência: processador em segundo plano (EcoQoS) e prioridade abaixo do normal.
    static void Efficiency(IntPtr h) {
        if (GetPriorityClass(h)==Normal) SetPriorityClass(h,BelowNormal);
        var t=new Throttle {Version=1,Control=1,State=1};
        SetThrottle(h,4,ref t,12);
    }
    // Só repõe o que ainda está como o painel deixou.
    static void Normalize(IntPtr h,uint cls,uint ctl,uint eco) {
        if (cls==Normal && GetPriorityClass(h)==BelowNormal) SetPriorityClass(h,cls);
        var t=new Throttle {Version=1};
        if (GetThrottle(h,4,ref t,12) && t.Control==1 && t.State==1) {
            t.Control=ctl; t.State=eco;
            SetThrottle(h,4,ref t,12);
        }
    }
    public static Result Run(string mode,int pid,string name,string stamp,uint original,bool eff,uint cls,uint ctl,uint eco,uint[] sets) {
        Result result=new Result {pid=pid,key=name,started=stamp,original=original,eff=eff,cls=cls,ctl=ctl,eco=eco,sets=sets,state="skipped"};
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
                var t=new Throttle {Version=1};
                if (GetThrottle(h,4,ref t,12)) {result.ctl=t.Control; result.eco=t.State;}
                result.cls=GetPriorityClass(h);
                result.state="read";
                return result;
            }
            if (original!=4 && original!=5) return result;
            if (mode=="undo") Cores(h,sets,true);
            if (mode=="undo" && eff) Normalize(h,cls,ctl,eco);
            if (mode=="undo" && current!=3) {result.state="restored";return result;}
            if (mode=="apply" && current!=original) return result;
            uint target=mode=="undo" ? original : 3u;
            if (!SetProcessInformation(h,0,ref target,4)) return result;
            if (mode=="apply" && eff) Efficiency(h);
            if (mode=="apply") Cores(h,sets,false);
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
if ($Mode -eq 'topology') { ConvertTo-Json -InputObject @([RamPolicy]::Topology()) -Compress; return }
$results = foreach ($item in $rows) {
    [RamPolicy]::Run($Mode, [int]$item.pid, [string]$item.key, [string]$item.started, [uint32]$item.original,
      [bool]$item.eff, [uint32]$item.cls, [uint32]$item.ctl, [uint32]$item.eco, [uint32[]]@($item.sets | Where-Object { $null -ne $_ }))
}
ConvertTo-Json -InputObject @($results) -Compress
