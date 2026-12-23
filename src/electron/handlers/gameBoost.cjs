const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { GAMES } = require("./gameProfiles.cjs");
const { pcProfile } = require("./pcProfile.cjs");
const { LIMITS } = require("./matchSession.cjs");

const games = GAMES.map(({id,name,executables})=>({
  id,name,keys:executables.map(x=>x.toLowerCase().replace(/\.exe$/,""))
    .filter(x=>!["javaw","leagueclientux"].includes(x))
})).filter(g=>g.keys.length);
const unique = items => [...new Set(items)];
function validate(input,apps) {
  if (typeof input?.enabled!=="boolean" || !Array.isArray(input.games) || !Array.isArray(input.apps) ||
      input.games.some(id=>!games.some(g=>g.id===id)) || input.apps.some(id=>!apps.has(id)) ||
      (input.enabled && (!input.games.length || !input.apps.length))) {
    throw Error("Selecione pelo menos um jogo e um aplicativo compatível.");
  }
  const {efficiency=false,pause=false,power=false,cores=false,wifi=false,uploadLimit=0}=input;
  if (typeof efficiency!=="boolean" || typeof pause!=="boolean" || [power,cores,wifi].some(v=>typeof v!=="boolean") || !LIMITS.includes(uploadLimit)) throw Error("Opção do Modo Partida inválida.");
  return {enabled:input.enabled, games:unique(input.games), apps:unique(input.apps), efficiency, pause, power, cores, wifi, uploadLimit};
}

const noSession={start:async()=>{},restore:async()=>{},pending:()=>false,notes:()=>[]};
function createBoost({file,list,get,apps,free=os.freemem,session=noSession,profile=()=>pcProfile({threads:os.cpus().length,total:os.totalmem(),cpu:os.cpus()[0]?.model})}) {
  let config={enabled:false,games:[],apps:[],efficiency:false,pause:false,power:false,cores:false,wifi:false,uploadLimit:0}, error="";
  let sessionError="";
  try {
    if (fs.existsSync(file)) config=validate(JSON.parse(fs.readFileSync(file,"utf8")),apps);
  } catch {error="Preferência inválida. Configure o Modo Partida novamente.";}
  let idle=null,peak=null,base=null;
  let active=[], changed=0, before=null, last=null, checkedAt=null, stopping=false;
  let queue=Promise.resolve();
  const seen=new Set();
  let recovery=false;
  const run=task=>{
    const next=queue.then(task);
    queue=next.catch(()=>{});
    return next;
  };
  const status=()=>({ok:true, config, active, changed, checkedAt, before, last, error, base,peak,
    profile:profile(), session:{notes:session.notes(),error:sessionError},
    games:games.map(({id,name})=>({id,name})),
    apps:[...apps].map(([key,label])=>({key,label}))});

  async function restore(groups) {
    recovery=true;
    // Os dois lados são tentados sempre: uma falha nos serviços não prende a prioridade dos apps, nem o contrário.
    let sessionFailure=null;
    if (session.pending()) await session.restore().catch(e=>{sessionFailure=e;});
    sessionError=sessionFailure?.message||"";
    const saver=get();
    const keys=unique(saver.automated().map(r=>r.key));
    if (keys.length) {
      const res=await saver.change("undo",keys,"boost",groups);
      if (res.pending) throw Error("Restauração pendente. O painel tentará novamente.");
    }
    if (sessionFailure) throw sessionFailure;
    if (before!==null) last={before,after:free(),changed,endedAt:Date.now(),base,peak};
    base=null;peak=null;
    active=[]; changed=0; before=null; seen.clear(); recovery=false;
  }

  async function scan() {
    if (stopping) return status();
    try {
      if (!recovery && !config.enabled && !get().automated().length && !session.pending() && before===null) return status();
      if (recovery) await restore();
      const groups=await list();
      const running=new Set(groups.map(g=>g.key));
      const detected=games.filter(g=>config.enabled && config.games.includes(g.id) && g.keys.some(k=>running.has(k)));
      checkedAt=Date.now();
      if (!detected.length) {
        await restore(groups);
        idle={at:checkedAt,used:os.totalmem()-free()};
      } else {
        if (before===null) {
          // Recupera uma sessão interrompida antes de iniciar outra.
          if (get().automated().length || session.pending()) await restore(groups);
          base=idle && checkedAt-idle.at<45000 ? idle.used : null;
          idle=null;
          before=free();
          // Falha aqui não impede o restante do Modo Partida.
          try { await session.start(config); sessionError=""; }
          catch(e) { sessionError=e.message; }
        } else if (session.check) {
          await session.check().catch(e=>{sessionError=e.message;});
        }
        active=detected.map(g=>g.name);
        peak=Math.max(peak||0,os.totalmem()-free());
        const selected=groups.filter(g=>config.apps.includes(g.key));
        const fresh=selected.filter(g=>g.pids.some(pid=>!seen.has(pid)));
        if (fresh.length) {
          const res=await get().change("apply",fresh.map(g=>g.key),"boost",groups,config.efficiency,config.cores && !profile().dualCcd);
          changed+=res.changed;
        }
        seen.clear();
        for (const group of selected) for (const pid of group.pids) seen.add(pid);
      }
      error="";
    } catch(e) {
      error=e.message;
      if (before!==null) recovery=true;
    }
    return status();
  }
  return {
    status, tick:()=>run(scan),
    save:input=>run(async()=>{
      if (stopping) throw Error("Painel em encerramento.");
      const next=validate(input,apps);
      fs.mkdirSync(path.dirname(file),{recursive:true});
      fs.writeFileSync(file+".tmp",JSON.stringify(next));
      fs.renameSync(file+".tmp",file);
      config=next;
      try { await restore(); error=""; }
      catch (e) {error=e.message;return status();}
      return scan();
    }),
    needsWork:()=>recovery || config.enabled || before!==null || session.pending() || get().automated().length>0,
    stop:()=>{stopping=true;return run(()=>restore());}
  };
}

let controller, timer, closing=false, start;
function register(ipcMain,get,list,apps) {
  const instance=()=>{
    const {createMatchSession,nativeCall}=require("./matchSession.cjs");
    const {getScriptPath,checkIsAdmin}=require("./_runner.cjs");
    const {createPowerSession,combine}=require("./powerSession.cjs");
    const {processorProfile}=require("./processorProfile.cjs");
    const {createWifiSession,wifiCall,wifiHold}=require("./wifiSession.cjs");
    const {app,powerMonitor}=require("electron");
    if (!controller) controller=createBoost({get,list,apps,
      session:combine([
        createMatchSession({file:path.join(app.getPath("userData"),"match-session.json"),
          isAdmin:checkIsAdmin,call:(mode,data)=>nativeCall(getScriptPath("match-session.ps1"),mode,data)}),
        createPowerSession({file:path.join(app.getPath("userData"),"power-session.json"),manager:require("./powerManager.cjs"),
          onBattery:()=>powerMonitor.isOnBatteryPower(),dualCcd:()=>processorProfile(os.cpus()[0]?.model).isDualCCD}),
        createWifiSession({file:path.join(app.getPath("userData"),"wifi-session.json"),call:wifiCall,hold:wifiHold})]),
      file:path.join(require("electron").app.getPath("userData"),"game-boost.json")});
    return controller;
  };
  function schedule() {
    clearTimeout(timer);
    if (closing) return;
    timer=setTimeout(async()=>{
      try { if (instance().needsWork()) await instance().tick(); }
      catch(e) { console.warn("Game Boost",e.message); }
      finally {schedule();}
    },15000);
    timer.unref();
  }
  ipcMain.handle("boost:status",()=>instance().status());
  ipcMain.handle("boost:scan",()=>instance().tick());
  ipcMain.handle("boost:save",async(_,input)=>{
    try { return await instance().save(input); }
    catch(e) {return {ok:false,error:e.message};}
  });
  start=async()=>{schedule();return instance().tick();};
}
function startup() {start?.().catch(e=>console.warn("Game Boost",e.message));}
function shutdown() {
  closing=true;
  clearTimeout(timer);
  return controller?.stop();
}
module.exports={register,createBoost,validate,games,startup,shutdown};
