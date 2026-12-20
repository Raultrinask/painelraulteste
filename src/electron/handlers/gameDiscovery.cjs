const fs = require("node:fs");
const fsp = fs.promises;
const path = require("node:path");
const {createHash, randomUUID} = require("node:crypto");
const {promisify} = require("node:util");
const exec = promisify(require("node:child_process").execFile);
const {getPowerShellPath} = require("./_powershell.cjs");

const TTL = 5*60_000;
const sources = new Set(["Steam","Epic Games","Riot Games","EA","Battle.net","Ubisoft","Xbox","Minecraft","Roblox","FiveM","Windows","Manual","Disco"]);
const low = s => s.toLowerCase();
const hash = file => createHash("sha256").update(low(file)).digest("hex").slice(0,24);
const idKey = entry => entry.gameId+":"+entry.installId;
const names = () => new Map(require("./gameProfiles.cjs").GAMES.flatMap(g=>g.executables.map(exe=>[low(exe),g])));
const listed = new Map();

// Registros e metadados locais servem somente de pistas. Não abre executáveis encontrados.
async function windowsInventory(signal) {
  const script = String.raw`
    $ErrorActionPreference = "SilentlyContinue"
    [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
    $drives = @([IO.DriveInfo]::GetDrives() | Where-Object { $_.DriveType -eq 'Fixed' -and $_.IsReady } | ForEach-Object { $_.Name })
    $hints = @(
      foreach ($store in 'HKLM:\SOFTWARE','HKLM:\SOFTWARE\WOW6432Node','HKCU:\SOFTWARE') {
        $steam=Get-ItemProperty -LiteralPath "$store\Valve\Steam"
        foreach ($folder in $steam.InstallPath,$steam.SteamPath) {
          if ($folder) { @{source="Steam";folder=[string]$folder} }
        }
        foreach ($key in 'Ubisoft\Launcher\Installs','EA Games','Electronic Arts\EA Games','Blizzard Entertainment','Riot Games') {
          foreach ($entry in (Get-ChildItem -LiteralPath "$store\$key")) {
            $source=if($key -like 'Ubisoft*'){'Ubisoft'}elseif($key -like 'Blizzard*'){'Battle.net'}elseif($key -like 'Riot*'){'Riot Games'}else{'EA'}
            $info=Get-ItemProperty -LiteralPath $entry.PSPath
            foreach($folder in $info.InstallDir,$info.InstallLocation,$info.InstallPath,$info.'Install Dir') {
              if ($folder) { @{source=$source;folder=[string]$folder} }
            }
          }
        }
        Get-ItemProperty "$store\Microsoft\Windows\CurrentVersion\Uninstall\*" | Where-Object {
          $_.InstallLocation -and $_.DisplayName -match 'Counter-Strike|VALORANT|Fortnite|Apex Legends|Call of Duty|Overwatch|Minecraft|Roblox|League of Legends|Grand Theft Auto|FiveM|Rainbow Six|Rocket League|Rust|PUBG|EA Desktop|Ubisoft'
        } | ForEach-Object { @{source='Windows';folder=[string]$_.InstallLocation} }
      }
      Get-AppxPackage -Name 'Microsoft.Minecraft*' | Where-Object InstallLocation | ForEach-Object {
        @{source='Xbox';folder=[string]$_.InstallLocation}
      }
    )
    [pscustomobject]@{drives=$drives;hints=$hints} | ConvertTo-Json -Compress -Depth 4
  `;
  const {stdout} = await exec(getPowerShellPath(),["-NoProfile","-NonInteractive","-Command",script],
    {windowsHide:true,timeout:18000,maxBuffer:1024*1024,encoding:"utf8",signal});
  return JSON.parse(stdout.trim().replace(/^\uFEFF/,""));
}

function safePath(value,drives) {
  if (typeof value!=="string" || /[\x00-\x1f"<>*?|]/.test(value) || !path.isAbsolute(value)) return null;
  if (process.platform==="win32" && (!/^[a-z]:[\\/]/i.test(value) || value.slice(2).includes(":"))) return null;
  const resolved = path.resolve(value);
  return drives.some(root=>{
    const rel=path.relative(root,resolved);
    return !path.isAbsolute(rel) && rel!==".." && !rel.startsWith(".."+path.sep);
  }) ? resolved : null;
}

function isPhysicalExe(file,drives) {
  const resolved=safePath(file,drives);
  if (!resolved || !/\.exe$/i.test(file)) return false;
  let fd;
  try {
    if (low(fs.realpathSync.native(resolved))!==low(resolved)) return false;
    const stat=fs.lstatSync(resolved);
    if (!stat.isFile() || stat.size<88) return false;
    fd=fs.openSync(resolved,"r");
    const head=Buffer.alloc(64);
    if(fs.readSync(fd,head,0,64,0)!==64 || head.readUInt16LE(0)!==0x5a4d) return false;
    const pos=head.readUInt32LE(60);
    if(pos<64 || pos+24>stat.size || fs.readSync(fd,head,0,24,pos)!==24) return false;
    const flags=head.readUInt16LE(22);
    return head.readUInt32LE(0)===0x4550 && !!(flags & 2) && !(flags & 0x2000);
  } catch { return false; }
  finally { if (fd!==undefined) fs.closeSync(fd); }
}

function resolveInstall(gameId,installId) {
  if (typeof gameId!=="string" || typeof installId!=="string") return null;
  const known=listed.get(gameId+":"+installId);
  if (!known || known.gameId!==gameId || names().get(low(known.exe))?.id!==gameId) return null;
  return isPhysicalExe(known.path,known.drives) ? known.path : null;
}

async function direct(file,drives) {
  const full=safePath(file,drives);
  if (!full) return null;
  try {
    if (low(await fsp.realpath(full))!==low(full)) return null;
    return full;
  } catch {return null;}
}

async function metadata(file,drives) {
  try {
    if (!await direct(file,drives)) return "";
    const stat=await fsp.stat(file);
    if (!stat.isFile() || stat.size>4*1024*1024) return "";
    const b=await fsp.readFile(file);
    return b.toString(b[0]===255 && b[1]===254?"utf16le":"utf8").replace(/^\uFEFF/,"");
  } catch {return "";}
}

async function *entries(folder,drives,signal) {
  signal.throwIfAborted();
  if (!await direct(folder,drives)) return;
  try {
    const stream=await fsp.opendir(folder);
    for await (const item of stream) {
      signal.throwIfAborted();
      if (!item.isSymbolicLink()) yield item;
    }
  } catch {signal.throwIfAborted();}
}

// Leitura limitada a campos de instalação. Não registra conteúdo de manifestos ou credenciais.
function locations(text,source) {
  const found=new Set();
  const add=value=>{if(typeof value==="string" && value.length<1024) found.add(value.replace(/\\\\/g,"\\"));};
  if (source==="Steam") {
    for(const match of text.matchAll(/"(?:path|\d+)"\s+"([^"]+)"/gi)) add(match[1]);
  } else {
    try {
      const stack=[JSON.parse(text)];
      while (stack.length && found.size<500) {
        const obj=stack.pop();
        if (!obj || typeof obj!=="object") continue;
        for (const [key,value] of Object.entries(obj)) {
          if (/^(?:install.?location|install.?dir(?:ectory)?|install.?path|game.?path|game.?dir|path|LastInstallPath|GameInstallPath)$/i.test(key)) add(value);
          if (source==="Riot Games" && key==="associated_client" && value) Object.keys(value).forEach(add);
          if (typeof value==="object") stack.push(value);
        }
      }
    } catch {
      for(const match of text.matchAll(/(?:install.?location|install.?path|install.?dir(?:ectory)?|game.?path|product_install_full_path|game_installation_path)\s*[:=>]\s*["']?([^"'<>;\r\n]+)/ig)) add(match[1].trim());
    }
  }
  return [...found].filter(value=>path.isAbsolute(value));
}

async function javaInstalled(roaming,drives,signal) {
  if(!roaming) return false;
  const root=path.join(roaming,".minecraft","versions");
  for await(const item of entries(root,drives,signal)) {
    if (!item.isDirectory()) continue;
    const jar=path.join(root,item.name,item.name+".jar");
    if (await direct(jar,drives) && (await fsp.stat(jar).catch(()=>null))?.isFile()) return true;
  }
  return false;
}
const commonFolders=[
  ["Steam","Steam"],["SteamLibrary","Steam"],["SteamApps","Steam"],
  ["Epic Games","Epic Games"],["EpicGames","Epic Games"],["Fortnite","Epic Games"],
  ["Riot Games","Riot Games"],["EA Games","EA"],["Origin Games","EA"],
  ["Battle.net","Battle.net"],["Overwatch","Battle.net"],["Call of Duty","Battle.net"],
  ["Ubisoft/Ubisoft Game Launcher/games","Ubisoft"],["Ubisoft","Ubisoft"],
  ["XboxGames","Xbox"],["Xbox Games","Xbox"],["Rockstar Games","Windows"],
  ["Minecraft Launcher/runtime","Minecraft"],["Games","Windows"],["Jogos","Windows"]
];
const titleFolder=/counter.strike|cs2|^valorant|fortnite|apex|call.of.duty|cod|modern.warfare|overwatch|roblox|minecraft|league.of.legends|grand.theft.auto|gta|fivem|rainbow.six|rocketleague|rocket.league|rust|pubg|tslgame/i;
const omit=/^(?:System Volume Information|\$Recycle\.Bin|Windows|WindowsApps|Recovery|node_modules|\.git|\.svn|AppData|Temp|logs?|crashes|webcache|cache|redist|_CommonRedist|Shaders|Paks|Manifests|DerivedDataCache|__Installer|\.cache|\.codex|\.ssh|\.vscode|OneDrive(?: - .*)?)$/i;

async function discoveryRoots(drives,hints,env,signal) {
  const roots=new Map();
  const add=(folder,source,depth=6,limited=false)=>{
    const p=safePath(folder,drives);
    if (!p || drives.some(d=>low(path.resolve(d))===low(p)) || !sources.has(source)) return;
    const key=low(p);
    if (!roots.has(key) || roots.get(key).source==="Windows") roots.set(key,{folder:p,source,depth,limited});
  };
  const libraryRoots=new Set();
  for (const d of drives) {
    const gamingRoot=path.join(d,".GamingRoot");
    if(await direct(gamingRoot,drives)){
      const binary=await fsp.stat(gamingRoot).catch(()=>null);
      if (binary?.size<4096) {
        const b=await fsp.readFile(gamingRoot).catch(()=>null);
        if(b?.length>8 && b.toString("ascii",0,4)==="RGBX") add(path.join(d,b.toString("utf16le",8).split("\0")[0]),"Xbox",6,true);
      }
    }
    for (const base of [d,path.join(d,"Program Files"),path.join(d,"Program Files (x86)")]) {
      for(const [relative,source] of commonFolders) {
        const folder=path.join(base,relative);
        if(source==="Steam") libraryRoots.add(relative==="SteamApps"?base:folder);
        else add(folder,source,7,!titleFolder.test(relative) && !relative.includes("runtime"));
      }
    }
  }
  if (env.LOCALAPPDATA) {
    add(path.join(env.LOCALAPPDATA,"Roblox","Versions"),"Roblox",1);
    add(path.join(env.LOCALAPPDATA,"FiveM"),"FiveM",1);
    add(path.join(env.LOCALAPPDATA,"Packages","Microsoft.4297127D64EC6_8wekyb3d8bbwe","LocalCache","Local","runtime"),"Minecraft",6);
  }
  if(env.APPDATA) add(path.join(env.APPDATA,".minecraft","runtime"),"Minecraft",6);
  for(const item of hints) {
    if(item.source==="Steam" && safePath(item.folder,drives)) libraryRoots.add(item.folder);
    else add(item.folder,item.source);
  }
  const launcherFile=async (file,source)=>{
    const data=await metadata(file,drives);
    if(!data) return;
    for(const target of locations(data,source)) add(target,source);
    if(source==="Battle.net" && file.endsWith(".db")) {
      // product.db é binário. Somente diretórios absolutos legíveis são considerados.
      for (const match of data.matchAll(/[A-Za-z]:[\\/][^\x00-\x1f"<>|?*]{1,512}/g)) {
        if(titleFolder.test(match[0])) add(match[0],source);
      }
    }
  };
  if(env.APPDATA) await launcherFile(path.join(env.APPDATA,"Battle.net","Battle.net.config"),"Battle.net");
  if(env.PROGRAMDATA) {
    const data=env.PROGRAMDATA;
    await launcherFile(path.join(data,"Epic","UnrealEngineLauncher","LauncherInstalled.dat"),"Epic Games");
    await launcherFile(path.join(data,"Riot Games","RiotClientInstalls.json"),"Riot Games");
    await launcherFile(path.join(data,"Battle.net","Agent","product.db"),"Battle.net");
    for(const [relative,source,ext] of [
      ["Epic/EpicGamesLauncher/Data/Manifests","Epic Games",/\.item$/i],
      ["Riot Games/Metadata","Riot Games",/\.ya?ml$/i],
      ["Electronic Arts/EA Desktop/InstallData","EA",/\.(?:json|xml|mfst)$/i],
      ["Origin/LocalContent","EA",/\.(?:json|xml|mfst)$/i],
      ["Ubisoft/Ubisoft Game Launcher","Ubisoft",/\.(?:ya?ml|json)$/i]
    ]){
      const base=path.join(data,relative);
      const inspect=async (dir,depth)=>{
        for await (const item of entries(dir,drives,signal)) {
          const full=path.join(dir,item.name);
          if(item.isFile() && ext.test(item.name)) await launcherFile(full,source);
          if(item.isDirectory() && depth) await inspect(full,depth-1);
        }
      };
      await inspect(base,1);
    }
  }
  for(const base of [env["ProgramFiles(x86)"],env.ProgramFiles].filter(Boolean)) {
    await launcherFile(path.join(base,"Ubisoft","Ubisoft Game Launcher","settings.yml"),"Ubisoft");
  }
  for(const steam of [...libraryRoots]){
    const vdf=await metadata(path.join(steam,"steamapps","libraryfolders.vdf"),drives);
    for(const folder of locations(vdf,"Steam")) if(safePath(folder,drives)) libraryRoots.add(folder);
  }
  for(const steam of libraryRoots) {
    const dir=path.join(steam,"steamapps");
    add(path.join(dir,"common"),"Steam",7,true);
    for await(const item of entries(dir,drives,signal)) {
      if(!item.isFile() || !/^appmanifest_\d+\.acf$/i.test(item.name)) continue;
      const acf=await metadata(path.join(dir,item.name),drives);
      const sub=acf.match(/"installdir"\s+"([^"]+)"/i)?.[1];
      if(sub && !/[\\/:]/.test(sub) && titleFolder.test(acf)) add(path.join(dir,"common",sub),"Steam");
    }
  }
  return [...roots.values()].sort((a,b)=>Number(a.limited)-Number(b.limited));
}
function createDiscovery({folder,inventory=windowsInventory,env=process.env,pick}) {
  const file=path.join(folder,"game-discovery-v1.json");
  let last=[],memory=null,job=null;
  const games=names();
  const result=()=>({ok:true,installations:last});
  async function read() {
    if(memory) return memory;
    try {
      if ((await fsp.stat(file)).size>2*1024*1024) return {};
      return JSON.parse((await fsp.readFile(file,"utf8")).replace(/^\uFEFF/,"")) || {};
    } catch {return {};}
  }
  function cancel(sender) {
    if (!job || job.sender!==sender || job.saving) return {ok:false};
    job.controller.abort();
    return {ok:true};
  }
  async function run(sender,options={},addManual=false) {
    if (job) return {ok:false,error:"Já existe uma busca em andamento."};
    const controller=new AbortController(),{signal}=controller;
    const abort=()=>controller.abort();
    job={sender,controller,saving:false};
    sender?.once?.("destroyed",abort);
    const deep=options?.deep===true,force=options?.force===true;
    try {
      let selected;
      if (addManual) {
        selected=await pick();
        if (!selected) return {...result(),cancelled:true};
      }
      const cached=await read();
      const current=!!memory && !force && !addManual && Date.now()-memory.at<TTL;
      const info=current ? memory.info : await inventory(signal);
      const drives=info.drives.filter(s=>typeof s==="string" && path.isAbsolute(s));
      if (!drives.length) throw Error("drives");
      const roaming=env.APPDATA;
      const java=await javaInstalled(roaming,drives,signal);
      const rows=new Map(),physical=new Set();
      let scanned=0,lastUpdate=0;
      function progress(folder,end=false) {
        const now=Date.now();
        if (!end && now-lastUpdate<250) return;
        lastUpdate=now;
        if (!sender?.isDestroyed?.()) sender?.send?.("games:discovery-progress",{
          scanned,found:rows.size,drive:path.parse(folder).root
        });
      }
      function include(file,source) {
        if (!sources.has(source) || typeof file!=="string") return false;
        const exe=path.basename(file);
        let game=games.get(low(exe));
        const isJava=low(exe)==="javaw.exe";
        if (isJava && (!java || !/[\\/](?:\.minecraft|minecraft launcher|Microsoft\.4297127D64EC6_8wekyb3d8bbwe)[\\/].*?runtime[\\/]/i.test(file))) game=null;
        if (!game && source!=="Manual") return false;
        const installId=hash(file);
        if (rows.has(installId)) return true;
        if (!isPhysicalExe(file,drives)) return false;
        const stat=fs.statSync(file,{bigint:true,throwIfNoEntry:false});
        if (!stat) return false;
        const key=stat.ino ? stat.dev+":"+stat.ino : low(file);
        if (physical.has(key)) return true;
        physical.add(key);
        const name=game?.id==="minecraft"?(isJava?"Minecraft Java":"Minecraft Bedrock"):game?.name||path.parse(exe).name;
        rows.set(installId,{installId,gameId:game?.id||"custom-"+installId,name,exe,path:file,source});
        return true;
      }
      const useCache=!force && !addManual && cached.at<=Date.now() && Date.now()-cached.at<TTL && (!deep||cached.deep);
      const old=Array.isArray(cached.entries)?cached.entries.slice(0,1000):[];
      for(const entry of old) {
        if (entry?.source==="Manual" || useCache || addManual || (!deep && entry?.source==="Disco")) include(entry?.path,entry?.source);
      }
      if (addManual && !include(selected,"Manual")) {
        return {ok:false,error:"Escolha um executável Windows válido em uma unidade local fixa, sem atalhos."};
      }
      if (!useCache && (!addManual || !old.length)) {
        progress(drives[0]);
        const roots=await discoveryRoots(drives,info.hints||[],env,signal);
        const visited=new Map();
        async function walk(base,source,depth,limited=false) {
          signal.throwIfAborted();
          const key=low(base);
          const rank=limited?0:depth+1;
          if ((visited.get(key)??-1)>=rank) return;
          visited.set(key,rank);
          for await (const item of entries(base,drives,signal)) {
            scanned++;
            progress(base);
            const target=path.join(base,item.name);
            if (item.isFile() && games.has(low(item.name))) include(target,source);
            if (!item.isDirectory() || !depth || omit.test(item.name)) continue;
            if (limited && !titleFolder.test(item.name) && !/^(?:live|games|game|content|riot games|ubisoft game launcher|blizzard entertainment|bin|binaries)$/i.test(item.name)) continue;
            if (source==="Xbox" && /^(?:content|game)$/i.test(item.name)) {
              const config=await metadata(path.join(target,"MicrosoftGame.config"),drives);
              for(const m of config.matchAll(/<Executable\b[^>]*\bName\s*=\s*"([^"]+\.exe)"/ig)) {
                if (!path.isAbsolute(m[1]) && !m[1].includes("..")) include(path.join(target,m[1]),source);
              }
            }
            await walk(target,source,depth-1);
          }
        }
        for (const root of roots) await walk(root.folder,root.source,root.depth,root.limited);
        if (deep) for (const drive of drives) await walk(drive,"Disco",40);
        progress(drives.at(-1),true);
      }
      signal.throwIfAborted();
      const installations=[...rows.values()].sort((a,b)=>a.name.localeCompare(b.name,"pt-BR") || a.path.localeCompare(b.path));
      const state={at:useCache || (addManual && old.length) ? cached.at:Date.now(),
        deep:useCache || (addManual && old.length) ? cached.deep:deep,entries:installations.map(({path,source})=>({path,source}))};
      job.saving=true;
      if (!useCache || old.length!==state.entries.length) {
        const tmp=file+"."+randomUUID()+".tmp";
        try {
          await fsp.mkdir(folder,{recursive:true});
          await fsp.writeFile(tmp,JSON.stringify(state),{flag:"wx"});
          await fsp.rename(tmp,file);
        } finally { await fsp.unlink(tmp).catch(()=>{}); }
      }
      memory={...state,info};
      last=installations;
      listed.clear();
      for(const row of last) if (!row.gameId.startsWith("custom-")) listed.set(idKey(row),{...row,drives});
      return result();
    } catch {
      if (signal.aborted) return {...result(),cancelled:true};
      return {ok:false,error:"Falha na busca de jogos. Confira as permissões de leitura das unidades e da pasta do painel."};
    } finally {
      sender?.removeListener?.("destroyed",abort);
      job=null;
    }
  }
  return {run,cancel};
}

function registerDiscovery(ipcMain,app) {
  const service=createDiscovery({folder:app.getPath("userData"),pick:async()=>{
    const {canceled,filePaths}=await require("electron").dialog.showOpenDialog({
      title:"Adicionar um jogo",properties:["openFile"],filters:[{name:"Executáveis Windows",extensions:["exe"]}]
    });
    return canceled?null:filePaths[0];
  }});
  ipcMain.handle("games:discover",(event,options)=>service.run(event.sender,options));
  ipcMain.handle("games:add",event=>service.run(event.sender,{},true));
  ipcMain.handle("games:cancel-discovery",event=>service.cancel(event.sender));
}
module.exports={registerDiscovery,resolveInstall,createDiscovery,isPhysicalExe,locations};
