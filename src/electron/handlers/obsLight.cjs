// OBS leve (apoiadores): baixa o OBS oficial, sem alterar nenhum arquivo dele, e
// grava uma configuração portátil separada de qualquer OBS que a pessoa já use.
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const crypto=require("node:crypto");
const {execFile}=require("node:child_process");
const {pipeline}=require("node:stream/promises");
const {Readable,Transform}=require("node:stream");

const ENTITLEMENT="obs.light_setup";
// Versões conferidas à mão. Para trocar, atualize os campos com os dados da release oficial.
const OBS={
  version:"33.0.3",
  url:"https://github.com/obsproject/obs-studio/releases/download/33.0.3/OBS-Studio-33.0.3-Windows-x64.zip",
  size:235774237,
  sha256:"18a68c325adbda6f6082d5281021a8d1e35a6432842800618e8690b71925c107",
};
// A partir do 31, o OBS não usa mais o NVENC das NVIDIA Kepler (linhas 600 e 700) e exige driver 551.76.
// O 30.2.3 aceita o NVENC 11.1, que o último driver dessas placas (47x) ainda oferece.
const OBS_OLD={
  version:"30.2.3",
  url:"https://github.com/obsproject/obs-studio/releases/download/30.2.3/OBS-Studio-30.2.3-Windows.zip",
  size:158525553,
  sha256:"c5bf721258f6d8b2342ed39f04e65cdd3a07a9d1300654471d4be91d87fee65b",
};
const NEW_DRIVER=551.76, OLD_DRIVER=471.41;
// O próprio OBS 30 recusa estas NVIDIA, que não têm o codificador de vídeo.
const NO_NVENC=/\b(?:GT 10[13]0|MX ?\d{3}|(?:6[1-3]|7[1-4]|8[1-4]|9[2-4])[05](?:M|MX|A))\b/i;
const NEEDED_BYTES=1.2*1024**3;
const NAME="Raul OBS";
const MARKER="raul-obs.json";
const EXE=path.join("bin","64bit","obs64.exe");
const CONFIG=path.join("config","obs-studio");

const LEVELS={
  minimo:{height:720,fps:24,bitrate:3000},
  leve:{height:720,fps:30,bitrate:3000},
  equilibrado:{height:720,fps:60,bitrate:4500},
  qualidade:{height:1080,fps:60,bitrate:6000},
};
const USES=["live","gravar"];
const ENCODERS={nvenc:"NVIDIA (NVENC)",amd:"AMD (AMF)",qsv:"Intel (Quick Sync)",x264:"processador"};

// O Windows guarda o driver 551.76 como 31.0.15.5176: valem os cinco últimos números.
function nvidiaDriver(raw) {
  const digits=String(raw||"").replace(/\D/g,"");
  return digits.length<9?null:Number(digits.slice(-5))/100;
}
// Pelo driver, e não pelo nome: nenhuma Kepler recebe driver novo o bastante para o OBS atual.
function pickRelease(info,releases) {
  const driver=nvidiaDriver(info.nvidiaDriver);
  return driver!==null && driver<NEW_DRIVER?releases.old:releases.current;
}
const major=version=>Number(String(version).split(".")[0]);
// Palpite pelo nome, só para mostrar antes do download. Depois vale o teste do próprio OBS.
function guessEncoder(gpus) {
  const names=(gpus||[]).join(" ").toLowerCase();
  if (/nvidia|geforce|quadro|rtx/.test(names)) return "nvenc";
  if (/radeon|\bamd\b/.test(names)) return "amd";
  if (/intel/.test(names)) return "qsv";
  return "x264";
}
function parseIni(text) {
  const out={};
  let section;
  for (const line of String(text||"").split(/\r?\n/)) {
    const head=line.match(/^\[(.+)\]$/);
    if (head) section=out[head[1]]={};
    else if (section && line.includes("=")) section[line.slice(0,line.indexOf("="))]=line.slice(line.indexOf("=")+1);
  }
  return out;
}
// Os mesmos critérios que o OBS usa para liberar cada codificador.
function pickEncoder({nvenc,amd,qsv},info={}) {
  const n=parseIni(nvenc);
  if (n.general?.nvenc_supported==="true" && Number(n.h264?.codec_supported)>0) return "nvenc";
  // O teste do OBS 30 só diz que existe uma NVIDIA. O driver e o modelo completam a resposta.
  if (Object.values(n).some(a=>a.is_nvidia==="true") && nvidiaDriver(info.nvidiaDriver)>=OLD_DRIVER
    && (info.gpus||[]).some(g=>/nvidia/i.test(g) && !NO_NVENC.test(g))) return "nvenc";
  if (Object.values(parseIni(amd)).some(a=>a.supports_avc==="true")) return "amd";
  if (Object.values(parseIni(qsv)).some(a=>a.is_intel==="true")) return "qsv";
  return "x264";
}
function recommend({encoder,threads,ramGb}) {
  if (encoder==="x264" || threads<=4 || ramGb<7) return "leve";
  return encoder==="nvenc" && threads>=12 && ramGb>=15 ? "qualidade" : "equilibrado";
}
const even=n=>Math.max(2,Math.round(n/2)*2);
// Mantém a proporção do monitor e nunca aumenta a imagem.
function outputSize(screen,height) {
  if (screen.height<=height) return {width:even(screen.width),height:even(screen.height)};
  return {width:even(screen.width*height/screen.height),height};
}
function profileValues({encoder,level,use,screen}) {
  const {height,fps,bitrate}=LEVELS[level], out=outputSize(screen,height);
  return {
    General:{Name:NAME},
    Output:{Mode:"Simple"},
    Video:{
      BaseCX:even(screen.width),BaseCY:even(screen.height),OutputCX:out.width,OutputCY:out.height,
      FPSType:0,FPSCommon:fps===24?"24 NTSC":fps,ScaleType:["minimo","leve"].includes(level)?"bilinear":"bicubic",ColorFormat:"NV12",
    },
    SimpleOutput:{
      StreamEncoder:encoder,RecEncoder:encoder==="x264"?"x264_lowcpu":encoder,VBitrate:bitrate,ABitrate:160,
      Preset:"superfast",NVENCPreset2:"p4",AMDPreset:"balanced",QSVPreset:"balanced",
      // Em live, a gravação reaproveita o vídeo já codificado e não custa nada a mais.
      RecQuality:use==="live"?"Stream":"Small",RecRB:"false",
    },
  };
}
// Troca só as chaves do painel e preserva o que a pessoa mudou no OBS.
function mergeIni(text,values) {
  const lines=String(text||"").replace(/^\uFEFF/,"").split(/\r?\n/);
  while (lines.length && !lines.at(-1).trim()) lines.pop();
  for (const [section,pairs] of Object.entries(values)) {
    let start=lines.indexOf(`[${section}]`);
    if (start<0) { if (lines.length) lines.push(""); start=lines.push(`[${section}]`)-1; }
    for (const [key,value] of Object.entries(pairs)) {
      let end=lines.findIndex((l,i)=>i>start && l.startsWith("["));
      if (end<0) end=lines.length;
      const at=lines.findIndex((l,i)=>i>start && i<end && l.startsWith(key+"="));
      if (at>=0) lines[at]=`${key}=${value}`;
      else lines.splice(start+1,0,`${key}=${value}`);
    }
  }
  return lines.join("\n")+"\n";
}
function sceneCollection({screen,monitorId},version=OBS.version) {
  const [a,b,c]=version.split(".").map(Number);
  const width=even(screen.width),height=even(screen.height),prev_ver=(a<<24)|(b<<16)|c;
  const source=(name,id,settings)=>({prev_ver,name,uuid:crypto.randomUUID(),id,versioned_id:id,settings});
  // O jogo é copiado na velocidade do vídeo, e não a cada quadro do jogo.
  const game=source("Captura do jogo","game_capture",{capture_mode:"any_fullscreen",limit_framerate:true});
  const screenSource=source("Captura da tela","monitor_capture",monitorId?{monitor_id:monitorId}:{});
  // Cada cena tem uma fonte só: a que não está no ar não gasta placa de vídeo.
  const scene=(name,item)=>source(name,"scene",{id_counter:1,custom_size:false,items:[{
    name:item.name,source_uuid:item.uuid,id:1,visible:true,locked:false,rot:0,align:5,
    pos:{x:0,y:0},scale:{x:1,y:1},bounds_type:2,bounds_align:0,bounds:{x:width,y:height},
  }]});
  return {
    name:NAME,version:2,current_scene:"Jogo",current_program_scene:"Jogo",
    scene_order:[{name:"Jogo"},{name:"Tela"}],
    DesktopAudioDevice1:source("Som do PC","wasapi_output_capture",{device_id:"default"}),
    AuxAudioDevice1:source("Microfone","wasapi_input_capture",{device_id:"default"}),
    sources:[game,screenSource,scene("Jogo",game),scene("Tela",screenSource)],
  };
}
function writeAtomic(file,text) {
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file+".raul",text);
  fs.renameSync(file+".raul",file);
}
const read=file=>{ try { return fs.readFileSync(file,"utf8"); } catch (e) { if (e.code==="ENOENT") return ""; throw e; } };
function writeConfig(root,choice,version=OBS.version) {
  const dir=path.join(root,CONFIG), basic=path.join(dir,"basic"), folder=NAME.replace(" ","_");
  fs.writeFileSync(path.join(root,"portable_mode.txt"),"");
  const ini=path.join(basic,"profiles",folder,"basic.ini");
  writeAtomic(ini,mergeIni(read(ini),profileValues(choice)));
  const old=major(version)<31, global=path.join(dir,"global.ini");
  // O processador atende o OBS antes dos programas comuns, sem passar na frente do sistema. Se a pessoa mudar, fica.
  if (!parseIni(read(global)).General?.ProcessPriority) writeAtomic(global,mergeIni(read(global),{General:{ProcessPriority:"AboveNormal"}}));
  // Sem isto, o OBS 30 oferece a atualização para uma versão que não usa a placa deste PC.
  if (old) fs.writeFileSync(path.join(root,"disable_updater.txt"),"");
  // Até o 30, as preferências da pessoa também ficavam no global.ini.
  const user=old?global:path.join(dir,"user.ini"), before=parseIni(read(user)).Basic;
  // Só na primeira vez: depois, idioma, perfil e cenas escolhidos no OBS são da pessoa.
  if (!before) writeAtomic(user,mergeIni(read(user),{
    General:{FirstRun:"true",Language:"pt-BR"},
    Basic:{Profile:NAME,ProfileDir:folder,SceneCollection:NAME,SceneCollectionFile:folder},
  }));
  const scenes=path.join(basic,"scenes",folder+".json");
  if (!fs.existsSync(scenes)) writeAtomic(scenes,JSON.stringify(sceneCollection(choice,version),null,2));
  const {encoder,level,use}=choice;
  writeAtomic(path.join(root,MARKER),JSON.stringify({version,encoder,level,use}));
}
function readMarker(root) {
  try {
    const m=JSON.parse(fs.readFileSync(path.join(root,MARKER),"utf8"));
    if (!fs.existsSync(path.join(root,EXE)) || !ENCODERS[m.encoder] || !Object.hasOwn(LEVELS,m.level) || !USES.includes(m.use)) return null;
    return {version:m.version,encoder:m.encoder,level:m.level,use:m.use};
  } catch (_) { return null; }
}

async function download({release,file,fetcher,signal,onProgress}) {
  const res=await fetcher(release.url,{signal,headers:{"User-Agent":"Raul-Otimizacao",Accept:"application/octet-stream"}});
  if (!res.ok || !res.body) throw Error(`O GitHub do OBS respondeu com erro ${res.status}. Tente de novo.`);
  const hash=crypto.createHash("sha256");
  let received=0;
  const meter=new Transform({transform(chunk,_enc,done) {
    received+=chunk.length;
    if (received>release.size) return done(Error("O arquivo veio maior que o oficial e foi descartado."));
    hash.update(chunk);
    onProgress(received);
    done(null,chunk);
  }});
  await pipeline(Readable.fromWeb(res.body),meter,fs.createWriteStream(file,{flags:"wx"}),{signal});
  if (received!==release.size) throw Error("O download veio incompleto. Tente de novo.");
  if (hash.digest("hex")!==release.sha256) throw Error("O arquivo não é igual ao oficial do OBS e foi descartado.");
}
// Roda um programa e devolve a saída mesmo com código de erro: os testes do OBS usam isso para dizer "não".
const capture=(file,args,options)=>new Promise(resolve=>execFile(file,args,{windowsHide:true,...options},(error,stdout)=>resolve({error,stdout:String(stdout||"")})));
async function extract(dir,signal) {
  const tar=path.join(process.env.SystemRoot||"C:\\Windows","System32","tar.exe");
  // Nomes relativos: o tar do Windows erra com acentos no caminho.
  const {error}=await capture(tar,["-xf","obs.zip","-C","obs"],{cwd:dir,signal,timeout:600000});
  if (error) { signal.throwIfAborted(); throw Error("Não consegui abrir o pacote do OBS. Confira o espaço em disco e o antivírus."); }
}
async function detect(root,info) {
  const cwd=path.join(root,"bin","64bit");
  const run=async name=>(await capture(path.join(cwd,`obs-${name}-test.exe`),[],{cwd,timeout:15000})).stdout;
  return pickEncoder({nvenc:await run("nvenc"),amd:await run("amf"),qsv:await run("qsv")},info);
}
// Marca "Executar como administrador" no atalho: é o que deixa o OBS reservar parte da placa de vídeo.
function elevateShortcut(file) {
  const data=fs.readFileSync(file);
  if (data.length<76 || data.readUInt32LE(0)!==0x4c) throw Error("O atalho do OBS não foi criado direito.");
  data[21]|=0x20;
  fs.writeFileSync(file,data);
}
// O antivírus costuma segurar a pasta por alguns instantes logo depois da extração.
async function moveInto(from,to,wait=500) {
  for (let left=20;;left--) {
    try { fs.renameSync(from,to); return; }
    catch (e) { if (!left || !["EPERM","EBUSY","EACCES"].includes(e.code)) throw e; }
    await new Promise(r=>setTimeout(r,wait));
  }
}

function createObs({root,releases={current:OBS,old:OBS_OLD},allowed,facts,measure,fetcher,extractor=extract,detector=detect,trash,shortcut,open,notify=()=>{},freeBytes}) {
  const state={step:null,received:0,total:releases.current.size};
  let controller=null,working=false;
  const send=change=>{ Object.assign(state,change); notify({...state}); };
  const checkChoice=c=>{ if (!Object.hasOwn(LEVELS,c?.level||"") || !USES.includes(c?.use)) throw Error("Escolha o uso e a qualidade."); };
  const vip=()=>{ if (!allowed()) throw Error("O OBS leve é exclusivo para apoiadores (VIP)."); };
  const closed=info=>{ if (info.running) throw Error("Feche o OBS antes de continuar."); };
  async function exclusive(task) {
    if (working) throw Error("Aguarde a operação atual terminar.");
    working=true;
    try { return await task(); } finally { working=false; }
  }

  async function status() {
    const marker=readMarker(root),info=await facts(),release=pickRelease(info,releases);
    const encoder=marker?.encoder||guessEncoder(info.gpus);
    const output=Object.fromEntries(Object.entries(LEVELS).map(([id,l])=>[id,{...outputSize(info.screen,l.height),fps:l.fps,bitrate:l.bitrate}]));
    return {ok:true,allowed:allowed(),version:release.version,size:release.size,old:release===releases.old,driver:nvidiaDriver(info.nvidiaDriver),
      installed:marker,wrongVersion:Boolean(marker) && (major(marker.version)<31)!==(major(release.version)<31),encoder,encoderName:ENCODERS[encoder],
      gpu:(info.gpus||[]).join(" + "),ramMb:Math.round(info.ramGb*1024),running:info.running,levels:output,recommended:recommend({...info,encoder}),folder:root,progress:{...state}};
  }
  const install=choice=>exclusive(async()=>{
    vip(); checkChoice(choice);
    if (fs.existsSync(root)) throw Error(readMarker(root)?"O OBS leve já está instalado.":`Já existe uma pasta em ${root} que não foi feita pelo painel. Mude o nome dela e tente de novo.`);
    const parent=path.dirname(root);
    fs.mkdirSync(parent,{recursive:true});
    if (await freeBytes(parent)<NEEDED_BYTES) throw Error("Faltam 1,2 GB livres no disco do Windows para baixar e instalar o OBS.");
    const info=await facts(),release=pickRelease(info,releases);
    controller=new AbortController();
    const {signal}=controller;
    const dir=fs.mkdtempSync(path.join(parent,".raul-obs-"));
    try {
      send({step:"download",received:0,total:release.size});
      let last=0;
      await download({release,file:path.join(dir,"obs.zip"),fetcher,signal,onProgress:received=>{
        state.received=received;
        if (Date.now()-last>200) { last=Date.now(); send({}); }
      }});
      send({step:"extract",received:release.size});
      const fresh=path.join(dir,"obs");
      fs.mkdirSync(fresh);
      await extractor(dir,signal);
      if (!fs.existsSync(path.join(fresh,EXE))) throw Error("O pacote do OBS veio sem o programa. Tente de novo.");
      send({step:"configure"});
      const encoder=await detector(fresh,info);
      signal.throwIfAborted();
      writeConfig(fresh,{...info,encoder,level:choice.level,use:choice.use},release.version);
      await moveInto(fresh,root);
      const linked=await shortcut(path.join(root,EXE));
      return {ok:true,encoder,shortcut:linked};
    } catch (e) {
      if (signal.aborted) return {ok:false,cancelled:true,error:"Download cancelado."};
      throw e;
    } finally {
      controller=null;
      // Só a pasta temporária criada agora, com o pacote baixado.
      try { fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:300}); } catch (_) {}
      send({step:null,received:0});
    }
  });
  const configure=choice=>exclusive(async()=>{
    vip(); checkChoice(choice);
    const marker=readMarker(root);
    if (!marker) throw Error("Instale o OBS leve primeiro.");
    const info=await facts();
    closed(info);
    writeConfig(root,{...info,encoder:marker.encoder,level:choice.level,use:choice.use},marker.version);
    return {ok:true};
  });
  const launch=()=>exclusive(async()=>{
    if (!readMarker(root)) throw Error("Instale o OBS leve primeiro.");
    await open(path.join(root,EXE));
    return {ok:true};
  });
  const remove=confirmed=>exclusive(async()=>{
    if (confirmed!==true) throw Error("Confirme antes de remover.");
    if (!readMarker(root)) throw Error("O OBS leve não está instalado.");
    closed(await facts());
    await trash(root);
    return {ok:true};
  });
  // Medido agora, no PC da pessoa. Sem o OBS aberto não há o que mostrar.
  let measuring=null;
  const usage=()=>measuring??=(async()=>{
    if (!readMarker(root)) return {ok:true,running:false};
    const {running,ramMb,cpu,gpu}=await measure();
    return running?{ok:true,running,ramMb,cpu,gpu:gpu??null}:{ok:true,running:false};
  })().finally(()=>{ measuring=null; });
  return {status,usage,install,configure,launch,remove,cancel:()=>{ controller?.abort(); return {ok:true}; }};
}

function registerObsLight(ipcMain,getWin) {
  let obs;
  const get=()=>{
    if (obs) return obs;
    const {app,shell,net}=require("electron");
    const {runPowerShell}=require("./_runner.cjs");
    const {checkEntitlement}=require("./entitlements.cjs");
    const root=path.join(process.env.LOCALAPPDATA||path.join(os.homedir(),"AppData","Local"),NAME);
    const desktop=()=>path.join(app.getPath("desktop"),"OBS leve.lnk");
    const link=(file,exe)=>{
      if (!shell.writeShortcutLink(file,"create",{target:exe,cwd:path.dirname(exe),description:"OBS Studio com a configuração leve do painel",icon:exe,iconIndex:0})) return false;
      elevateShortcut(file);
      return true;
    };
    const script=async name=>{
      const res=await runPowerShell(name,["-Root",root],{timeoutMs:20000}).promise;
      let data;
      try { data=JSON.parse(res.stdout.trim().split(/\r?\n/).pop()); } catch { throw Error("O Windows não respondeu à leitura do PC."); }
      if (!data.ok) throw Error(data.error);
      return data;
    };
    obs=createObs({
      root,
      allowed:()=>checkEntitlement(ENTITLEMENT,app)?.allowed===true,
      facts:async()=>({...await script("obs-facts.ps1"),threads:os.cpus().length,ramGb:os.totalmem()/1024**3}),
      measure:()=>script("obs-usage.ps1"),
      freeBytes:async dir=>{ const s=await fs.promises.statfs(dir); return s.bavail*s.bsize; },
      fetcher:(url,options)=>net.fetch(url,options),
      notify:data=>{ const win=getWin(); if (win && !win.isDestroyed()) win.webContents.send("obs:progress",data); },
      shortcut:async exe=>{ try { return !fs.existsSync(desktop()) && link(desktop(),exe); } catch (_) { return false; } },
      open:async exe=>{
        const file=path.join(root,"Abrir OBS leve.lnk");
        // Refeito sempre: os atalhos das versões antigas do painel não pediam administrador.
        if (!link(file,exe)) throw Error("O Windows não deixou abrir o OBS.");
        const failed=await shell.openPath(file);
        if (failed) throw Error("O OBS não abriu. Ele precisa da permissão de administrador: tente de novo e clique em Sim.");
      },
      trash:async dir=>{
        await shell.trashItem(dir);
        try { if (shell.readShortcutLink(desktop()).target.toLowerCase()===path.join(root,EXE).toLowerCase()) await shell.trashItem(desktop()); } catch (_) {}
      },
    });
    return obs;
  };
  const handle=(channel,task)=>ipcMain.handle(channel,async(_e,data)=>{
    try { return await task(data||{}); } catch (e) { return {ok:false,error:e.message}; }
  });
  handle("obs:status",async()=>({...await get().status(),siteUrl:require("./_serverUrl.cjs").SITE_URL}));
  handle("obs:usage",()=>get().usage());
  handle("obs:install",data=>get().install(data));
  handle("obs:configure",data=>get().configure(data));
  handle("obs:launch",()=>get().launch());
  handle("obs:remove",data=>get().remove(data.confirmed));
  handle("obs:cancel",()=>get().cancel());
}
module.exports={registerObsLight,createObs,OBS,OBS_OLD,nvidiaDriver,pickRelease,elevateShortcut,LEVELS,EXE,guessEncoder,pickEncoder,recommend,outputSize,mergeIni,parseIni,sceneCollection,writeConfig,extract,detect};
