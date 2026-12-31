const os=require("node:os");
const fs=require("node:fs");
const path=require("node:path");
const exec=require("node:util").promisify(require("node:child_process").execFile);
const {setTimeout:delay}=require("node:timers/promises");
const {getPowerShellPath}=require("./_powershell.cjs");
const {getMemoryPressure}=require("./memoryPolicy.cjs");
const {listProcesses}=require("./memorySaver.cjs");

function cpu() {
  return os.cpus().reduce((acc,{times})=>{
    acc.all+=Object.values(times).reduce((a,b)=>a+b,0);
    acc.idle+=times.idle;
    return acc;
  },{idle:0,all:0});
}
const pct=n=>Number.isFinite(n) ? Math.round(Math.min(100,Math.max(0,n))) : null;
const values=rows=>rows.filter(Number.isFinite);
function metric(data,threshold) {
  const numbers=values(data);
  return {avg:numbers.length ? pct(numbers.reduce((a,b)=>a+b)/numbers.length) : null,
    count:numbers.length, high:numbers.length>=3 && numbers.filter(n=>n>=threshold).length>=Math.ceil(numbers.length*0.75)};
}

async function counters(nvidia) {
  const code=String.raw`
    $ErrorActionPreference='SilentlyContinue'
    $page=@(Get-CimInstance Win32_PageFileUsage)
    $samples=foreach ($i in 1..4) {
      $gpu=$null
      if (${nvidia?"$false":"$true"}) {
        $engines=Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine |
          Where-Object { $_.Name -like '*engtype_3D*' } | Group-Object { $_.Name -replace '^pid_[0-9]+_','' }
        $gpu=$engines | ForEach-Object { ($_.Group | Measure-Object UtilizationPercentage -Sum).Sum } | Measure-Object -Maximum | Select-Object -ExpandProperty Maximum
      }
      [pscustomobject]@{gpu=$gpu}
      if($i -lt 4) { Start-Sleep -Milliseconds 1000 }
    }
    [pscustomobject]@{samples=@($samples);pageMiB=if ($page.Count) {($page | Measure-Object CurrentUsage -Sum).Sum}} | ConvertTo-Json -Depth 3 -Compress
  `;
  const {stdout}=await exec(getPowerShellPath(),["-NoProfile","-NonInteractive","-Command",code],{windowsHide:true,timeout:15000});
  return JSON.parse(stdout.trim());
}
// O contador de disco do WMI não responde em alguns PCs. O driver do disco informa o mesmo dado direto.
async function diskBusy() {
  const {runPowerShell}=require("./_runner.cjs");
  const res=await runPowerShell("disk-busy.ps1",[],{timeoutMs:15000}).promise;
  const list=JSON.parse(res.stdout.trim());
  return Array.isArray(list) ? list : [];
}
async function sample(nvidia) {
  const rows=[];
  let prior=cpu();
  for (let i=0;i<4;i++) {
    const [gpu]=await Promise.all([nvidia ? exec(nvidia,["--query-gpu=utilization.gpu","--format=csv,noheader,nounits"],
      {windowsHide:true,timeout:1800}).then(({stdout})=>{
        const nums=stdout.trim().split(/\r?\n/).filter(x=>/^\d+$/.test(x.trim())).map(Number);
        return nums.length?Math.max(...nums):null;
      }).catch(()=>null) : null,delay(1000)]);
    const next=cpu();
    rows.push({cpu:pct(100*(1-(next.idle-prior.idle)/(next.all-prior.all))),available:os.freemem(),gpu});
    prior=next;
  }
  return rows;
}
function analyze({rows,counters,diskUse=[],volume,total,groups}) {
  const cpu=metric(rows.map(r=>r.cpu),90);
  const gpu=metric(rows.map(r=>r.gpu),95);
  const fallback=metric(counters.samples.map(r=>pct(r.gpu)),95);
  const disk=metric(diskUse.map(pct),90);
  const ram=metric(rows.map(r=>100*(1-r.available/total)),90);
  ram.high=rows.filter(r=>getMemoryPressure(total,r.available)==="high").length>=3;
  const storage=volume && volume.blocks>0 ? {free:volume.bavail*volume.bsize,percent:pct(100*volume.bavail/volume.blocks)} : null;
  const apps=groups.slice(0,3).map(({name,bytes,count})=>({name,bytes,count}));
  return {at:Date.now(),cpu,gpu:gpu.count?gpu:fallback,ram,disk,storage,apps,
    pageMiB:counters.pageMiB??null, total,available:rows.at(-1).available};
}
async function diagnose() {
  const root=process.env.SystemRoot || "C:\\Windows";
  const tool=path.join(root,"System32","nvidia-smi.exe");
  const nvidia=fs.existsSync(tool) ? tool : null;
  const [rows,perf,diskUse,volume,groups]=await Promise.all([sample(nvidia),counters(nvidia).catch(()=>({samples:[]})),diskBusy().catch(()=>[]),
    fs.promises.statfs(path.parse(root).root).catch(()=>null),listProcesses().catch(()=>[])]);
  return analyze({rows,counters:perf,diskUse,volume,total:os.totalmem(),groups});
}
function registerDiagnostic(ipcMain) {
  let report=null,busy=null;
  ipcMain.handle("diagnostic:last",()=>({report,running:!!busy}));
  ipcMain.handle("diagnostic:run",()=>{
    if (!busy) busy=diagnose().then(value=>{report=value;return {report};}).catch(()=>({error:"Falha na medição. Repita o diagnóstico."})).finally(()=>{busy=null;});
    return busy;
  });
}
module.exports={diagnose,analyze,metric,registerDiagnostic};
