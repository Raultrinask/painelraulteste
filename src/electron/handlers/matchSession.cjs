const fs=require("node:fs");
const path=require("node:path");
const {execFile}=require("node:child_process");
const {getPowerShellPath}=require("./_powershell.cjs");
const {VOICE}=require("./voiceApps.cjs");

const LIMITS=[0,1,2,5];
// Executáveis que costumam enviar dados durante a partida. Voz fica sempre de fora.
const UPLOADERS={msedge:"msedge.exe",chrome:"chrome.exe",firefox:"firefox.exe",brave:"brave.exe",opera:"opera.exe",
  steamwebhelper:"steam.exe",epicgameslauncher:"EpicGamesLauncher.exe",ccxprocess:"CCXProcess.exe",onedrive:"OneDrive.exe"};

function plan({pause=false,uploadLimit=0,apps=[]}) {
  const limited=uploadLimit>0?apps.filter(k=>UPLOADERS[k] && !VOICE.has(k)).map(k=>UPLOADERS[k]):[];
  return {pause:!!pause,mbps:uploadLimit,executables:limited};
}
function validJournal(j) {
  return j && typeof j==="object" && typeof j.search==="boolean" && typeof j.defrag==="boolean" && typeof j.qos==="boolean";
}

function nativeCall(script,mode,data) {
  return new Promise((resolve,reject)=>{
    const child=execFile(getPowerShellPath(),["-NoProfile","-NonInteractive","-ExecutionPolicy","Bypass","-File",script,mode],
      {windowsHide:true,timeout:45000,encoding:"utf8"},(error,stdout)=>{
        let result;
        try { result=JSON.parse(stdout.trim().split(/\r?\n/).pop()); }
        catch { return reject(Error("O Windows não confirmou os ajustes da partida.")); }
        if (error || !result.ok) return reject(Error(result.error || "O Windows não confirmou os ajustes da partida."));
        resolve(result);
      });
    child.stdin.on("error",()=>{});
    child.stdin.end(JSON.stringify(data));
  });
}

// O diário é gravado antes de mudar algo. Se o painel ou o PC cair, a próxima abertura restaura.
function createMatchSession({file,call,isAdmin}) {
  let notes=[];
  const pending=()=>fs.existsSync(file);
  function read() {
    const data=JSON.parse(fs.readFileSync(file,"utf8"));
    if (!validJournal(data)) throw Error("Registro da última partida inválido.");
    return data;
  }
  async function restore() {
    if (!pending()) return;
    let journal;
    try { journal=read(); }
    catch { journal={search:false,defrag:false,qos:true}; } // Os limites de envio têm nome próprio e podem sair sem o diário.
    await call("restore",journal);
    fs.rmSync(file,{force:true});
    notes=[];
  }
  async function start(options) {
    const wanted=plan(options);
    if (!wanted.pause && !wanted.executables.length) return;
    if (!(await isAdmin())) {
      notes=["Abra o painel como administrador para pausar tarefas e limitar o envio."];
      return;
    }
    if (pending()) await restore();
    const state=await call("inspect",{});
    const journal={search:wanted.pause && !!state.search,defrag:wanted.pause && !!state.defrag,qos:wanted.executables.length>0};
    if (!journal.search && !journal.defrag && !journal.qos) return;
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file+".tmp",JSON.stringify(journal));
    fs.renameSync(file+".tmp",file);
    const result=await call("apply",{...journal,mbps:wanted.mbps,executables:wanted.executables});
    notes=[journal.search && "Indexação pausada",journal.defrag && "Desfragmentação adiada",
      result.limited>0 && "Envio limitado a "+wanted.mbps+" Mb/s em "+result.limited+" app(s)"].filter(Boolean);
  }
  return {start,restore,pending,notes:()=>notes};
}
module.exports={createMatchSession,nativeCall,plan,LIMITS,UPLOADERS};
