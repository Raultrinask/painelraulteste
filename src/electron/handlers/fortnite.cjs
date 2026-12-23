const fs=require("node:fs/promises");
const path=require("node:path");
const os=require("node:os");
const exec=require("node:util").promisify(require("node:child_process").execFile);
const {createConfig,presets,validate}=require("./fortniteSettings.cjs");
const {listProcesses}=require("./memorySaver.cjs");
const {getPowerShellPath}=require("./_powershell.cjs");

async function install() {
  const roots=[process.env.ProgramW6432,process.env.ProgramFiles].filter(Boolean).map(x=>path.join(x,"Epic Games","Fortnite"));
  roots.push(path.join(process.env.SystemDrive||"C:","\\Fortnite"));
  const data=process.env.ProgramData||"C:\\ProgramData";
  try {
    const content=await fs.readFile(path.join(data,"Epic","UnrealEngineLauncher","LauncherInstalled.dat"),"utf8");
    for (const r of JSON.parse(content.replace(/^\uFEFF/,"")).InstallationList) {
      if(r.AppName==="Fortnite" && /^[a-z]:\\/i.test(r.InstallLocation)) roots.unshift(r.InstallLocation);
    }
  } catch {}
  try {
    const manifests=path.join(data,"Epic","EpicGamesLauncher","Data","Manifests");
    const entries=await fs.readdir(manifests);
    for(const n of entries.filter(n=>n.endsWith(".item"))) {
      try {
        const r=JSON.parse((await fs.readFile(path.join(manifests,n),"utf8")).replace(/^\uFEFF/,""));
        if(r.AppName==="Fortnite" && /^[a-z]:\\/i.test(r.InstallLocation)) roots.unshift(r.InstallLocation);
      } catch {}
    }
  } catch {}
  for(const root of new Set(roots)) {
    try {
      if((await fs.stat(path.join(root,"FortniteGame","Binaries","Win64","FortniteClient-Win64-Shipping.exe"))).isFile())return root;
    } catch {}
  }
  return null;
}
async function video() {
  const bin=path.join(process.env.SystemRoot||"C:\\Windows","System32","nvidia-smi.exe");
  const options={windowsHide:true,encoding:"utf8",timeout:6000};
  try {
    const {stdout}=await exec(bin,["--query-gpu=name,memory.total,memory.used","--format=csv,noheader,nounits"],options);
    const cards=stdout.trim().split(/\r?\n/).map(line=>{
      const [name,total,used]=line.split(/,\s*/);
      return {name,total:Number(total),used:Number(used)};
    }).filter(c=>c.total>0&&Number.isFinite(c.used));
    if(cards.length)return cards.sort((a,b)=>b.total-a.total)[0];
  } catch {}
  try {
    const code=String.raw`[Console]::OutputEncoding=[Text.Encoding]::UTF8
      Get-ChildItem 'HKLM:\SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}' -ErrorAction SilentlyContinue |
        Where-Object PSChildName -match '^\d{4}$' | ForEach-Object {
          $item=Get-ItemProperty -LiteralPath $_.PSPath
          if ($item.DriverDesc) {
            [PSCustomObject]@{name=$item.DriverDesc;total=if ($item.'HardwareInformation.qwMemorySize' -gt 0) {[int]($item.'HardwareInformation.qwMemorySize'/1MB)}}
          }
        } | Sort-Object total -Descending | Select-Object -First 1 | ConvertTo-Json -Compress`;
    return JSON.parse((await exec(getPowerShellPath(),["-NoProfile","-NonInteractive","-Command",code],options)).stdout.trim());
  } catch {return null;}
}
function recommend({ram,threads,video}) {
  if (ram<=8 || threads<=4 || (video?.total && video.total<3072)) return "extreme";
  if (ram<24 || threads<12 || !video?.total || video.total<6144) return "competitive";
  return "balanced";
}
async function portal(app,input) {
  if (!["save","delete","list"].includes(input?.action)) return {ok:false,error:"Ação inválida."};
  const {readSecureSession,PORTAL_URL_API}=require("./authDesktop.cjs");
  const session=readSecureSession(app);
  if (!session?.sessionToken) return {ok:false,error:"Entre no painel para acessar os perfis."};
  const url=new URL("/api/account/game-profiles",PORTAL_URL_API);
  if (url.protocol!=="https:" && !(url.protocol==="http:" && ["127.0.0.1","localhost","[::1]"].includes(url.hostname))) throw Error();
  const body={action:input.action};
  if(input.action==="save"){
    if(typeof input.name!=="string" || input.name.length>40 || !validate(input.settings))return {ok:false,error:"Confira o nome e as opções."};
    body.name=input.name;body.settings=input.settings;
  } else if(input.action==="delete"){
    if(typeof input.id!=="string"||input.id.length>40)throw Error();
    body.id=input.id;
  }
  const res=await fetch(url,{method:"POST",redirect:"error",headers:{"Content-Type":"application/json",
      Authorization:"Bearer "+session.sessionToken},body:JSON.stringify(body),signal:AbortSignal.timeout(9500)});
  if (res.status===404) return {ok:false,error:"O servidor da conta precisa da atualização 7.5."};
  const result=await res.json();
  if(readSecureSession(app)?.sessionToken!==session.sessionToken) throw Error();
  if(!res.ok||!result.ok)return {ok:false,error:result.error||"Perfil indisponível."};
  return {ok:true,profiles:result.profiles.filter(p=>validate(p.settings)&&typeof p.name==="string"&&typeof p.id==="string")
    .map(({id,name,settings})=>({id,name,settings})),local:["127.0.0.1","localhost","[::1]"].includes(url.hostname)};
}
function registerFortnite(ipc,app) {
  const file=path.join(process.env.LOCALAPPDATA || path.join(os.homedir(),"AppData","Local"),"FortniteGame","Saved","Config","WindowsClient","GameUserSettings.ini");
  const running=async()=> (await listProcesses()).some(g=>g.key.startsWith("fortniteclient-"));
  const config=()=>createConfig({file,dir:path.join(app.getPath("userData"),"backups","game-settings"),running});
  const manager=config();
  ipc.handle("fortnite:inspect",async()=>{
    const [root,card,open,info]=await Promise.all([install(),video(),running().catch(()=>null),
      manager.inspect().catch(e=>({warning:e.code?"Não foi possível ler o arquivo de vídeo. Abra o jogo e salve as configurações primeiro.":e.message}))]);
    const pc={ram:Math.round(os.totalmem()/1073741824),threads:os.cpus().length,video:card};
    return {ok:true,installed:!!root,open,pc,recommended:recommend(pc),latency:require("./pcAdvisor.cjs").latencyTip("fortnite",card?.name),presets,...info};
  });
  ipc.handle("fortnite:configure",async(_,input)=>{
    try {
      return {ok:true,...await manager.change(input)};
    } catch(e){return {ok:false,error:e.code?"Acesso ao arquivo indisponível. Confira se o jogo está fechado e o arquivo permite escrita.":e.message};}
  });
  ipc.handle("fortnite:profiles",async(_,input)=>{
    try{return await portal(app,input);}
    catch{return {ok:false,error:"Não foi possível sincronizar com o portal. Verifique a conta e a conexão."};}
  });
}
module.exports={registerFortnite,recommend,install,video};
