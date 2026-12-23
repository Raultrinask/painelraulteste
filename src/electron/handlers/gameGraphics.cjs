const fs=require("node:fs/promises");
const os=require("node:os");
const path=require("node:path");
const {promisify}=require("node:util");
const exec=promisify(require("node:child_process").execFile);
const {editor,preview,hash}=require("./graphicsEditor.cjs");
const {definitions}=require("./graphicsCatalog.cjs");
const {video,recommend}=require("./fortnite.cjs");
const {latencyTip}=require("./pcAdvisor.cjs");
const {listProcesses}=require("./memorySaver.cjs");
const join=path.join;
async function steamRoot(){
  const {stdout}=await exec(join(process.env.SystemRoot||"C:\\Windows","System32","reg.exe"),
    ["query","HKCU\\Software\\Valve\\Steam","/v","SteamPath"],{windowsHide:true,timeout:3000});
  const root=stdout.match(/SteamPath\s+REG_SZ\s+(.+)/i)?.[1]?.trim();
  if(!root||!/^[a-z]:[\\/]/i.test(root))throw Error("Steam não localizada.");
  return root;
}
async function candidates(id,docs,exe,env=process.env){
  const local=env.LOCALAPPDATA,home=env.USERPROFILE;
  async function folders(root,pattern,...rest){
    const dirs=await fs.readdir(root,{withFileTypes:true});
    return dirs.filter(d=>d.isDirectory()&&pattern.test(d.name)).slice(0,64).map(d=>join(root,d.name,...rest));
  }
  switch(id){
    case "cs2":return folders(join(await steamRoot(),"userdata"),/^\d+$/,"730","local","cfg","cs2_video.txt");
    case "valorant":return folders(join(local,"VALORANT","Saved","Config"),/^[a-f\d-]{30,}(?:-\w+)?$/i,"WindowsClient","GameUserSettings.ini");
    case "rocketleague":return [join(docs,"My Games","Rocket League","TAGame","Config","TASystemSettings.ini")];
    case "minecraft":return [join(env.APPDATA,".minecraft","options.txt")];
    case "pubg":return [join(local,"TslGame","Saved","Config","WindowsNoEditor","GameUserSettings.ini")];
    case "gta5":return [join(docs,"Rockstar Games","GTA V","settings.xml")];
    case "apex":return [join(home,"Saved Games","Respawn","Apex","local","videoconfig.txt")];
    case "overwatch":return [join(docs,"Overwatch","Settings","Settings_v0.ini")];
    case "r6":return folders(join(docs,"My Games","Rainbow Six - Siege"),/^[a-f0-9-]{32,}$/i,"GameSettings.ini");
    case "lol":return exe?[join(path.dirname(exe),path.basename(exe).toLowerCase()==="leagueclientux.exe"?"": "..","Config","game.cfg")]:[];
    default:return [];
  }
}
// Permitir gravação só para formatos validados em cópias de arquivos reais.
const writable=new Set(["cs2","valorant","rocketleague","minecraft"]);
let hardware;
async function machine(){
  if(!hardware)hardware=video().catch(()=>null).then(card=>({ram:Math.round(os.totalmem()/1073741824),threads:os.cpus().length,video:card}));
  return hardware;
}
async function locate(id,docs,file,req){
  const files=await candidates(id,docs,file).catch(()=>[]);
  const found=(await Promise.all(files.map(async f=>{
    const stat=await fs.lstat(f).catch(()=>null);
    if(!stat?.isFile())return null;
    return {file:f,account:hash(f).slice(0,16),date:stat.mtimeMs};
  }))).filter(Boolean).sort((a,b)=>b.date-a.date);
  const accounts=found.map(({account,date})=>({account,date}));
  const selected=found.find(x=>x.account===req.account)||(!req.account&&found.length===1?found[0]:null);
  return {accounts,selected};
}
function registerGraphics(ipc,app){
  let saving=false;
  const run=async(req,save)=>{
    const {gameId,installId}=req||{};
    const game=require("./gameProfiles.cjs").GAMES.find(g=>g.id===gameId);
    if(!game||gameId==="fortnite")throw Error("Escolha um jogo compatível.");
    const file=installId?require("./gameDiscovery.cjs").resolveInstall(gameId,installId):null;
    const exe=path.basename(file||"").toLowerCase();
    const id=exe==="minecraft.windows.exe"?"bedrock":exe==="fivem.exe"?"fivem":gameId;
    const def=definitions[id];
    const {accounts,selected}=await locate(id,app.getPath("documents"),file,req);
    const pc=await machine();
    const result={ok:true,accounts,account:selected?.account,menu:def.menu,rows:preview(def),recommended:recommend(pc),pc,latency:latencyTip(id,pc.video?.name)};
    if(file&&!/^[A-Za-z]:[\\/]/.test(file))throw Error("Instalação inválida.");
    if(!file||!selected){
      if(save)throw Error("Selecione a instalação e confira os valores.");
      return {...result,notice:!file?"Instalação não localizada. Consulte o preset abaixo.":accounts.length?"Escolha o perfil local antes de continuar.":"Ajuste estes valores no menu do jogo."};
    }
    const running=async()=>{
      const processes=await listProcesses();
      const exes=[...game.executables, ...(id==="gta5"?["FiveM.exe"]:[])].map(x=>path.parse(x).name.toLowerCase());
      return processes.some(p=>exes.includes(p.key)||id==="valorant"&&p.key.startsWith("valorant"));
    };
    const service=editor({file:selected.file,def,id:id+"|"+installId,dir:join(app.getPath("userData"),"backups","game-settings"),running});
    if(save){
      if(!writable.has(id)||req.account!==selected.account)throw Error("Edição indisponível.");
      return {ok:true,...await service.change(req)};
    }
    try{
      const info=await service.inspect();
      if(!writable.has(id))return {...result,rows:info.rows,notice:"Leitura disponível. Faça os ajustes no menu do jogo."};
      return {...result,...info,editable:true};
    }catch{return {...result,notice:"Arquivo não reconhecido ou indisponível. Use as instruções abaixo."};}
  };
  for(const [channel,save] of [["games:graphics",false],["games:configure",true]]){
    ipc.handle(channel,async(_,req)=>{
      if(save&&saving)return {ok:false,error:"Aguarde o ajuste em andamento."};
      if(save)saving=true;
      try{return await run(req,save);}
      catch(e){return {ok:false,error:e.code?"Falha ao verificar o jogo ou acessar as preferências.":e.message};}
      finally{if(save)saving=false;}
    });
  }
}
module.exports={registerGraphics,candidates,locate};
