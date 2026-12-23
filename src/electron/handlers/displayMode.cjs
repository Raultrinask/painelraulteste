const {execFile}=require("node:child_process");
const {getPowerShellPath}=require("./_powershell.cjs");

const CONFIRM_MS=15000;
// Margem que mantém o jogo dentro da faixa do G-SYNC/FreeSync: pelo menos 3 FPS abaixo, e mais em telas rápidas.
function fpsCap(hz) {
  if (!(hz>=50)) return null;
  return Math.min(hz-3,Math.floor(hz-hz*hz/3600));
}
function describe(display) {
  const best=Math.max(display.hz,...display.rates);
  // 59 e 60 Hz são o mesmo modo para o Windows.
  return {...display,best,wrong:best-display.hz>=5,cap:fpsCap(display.hz),bestCap:fpsCap(best)};
}

function native(mode,args=[]) {
  const {getScriptPath}=require("./_runner.cjs");
  return new Promise((resolve,reject)=>{
    execFile(getPowerShellPath(),["-NoProfile","-NonInteractive","-ExecutionPolicy","Bypass","-File",getScriptPath("display-mode.ps1"),"-Mode",mode,...args],
      {windowsHide:true,timeout:20000,encoding:"utf8"},(_error,stdout)=>{
        try {
          const result=JSON.parse(stdout.trim().split(/\r?\n/).pop());
          if (!result.ok) throw Error(result.error);
          resolve(result);
        } catch(e) { reject(Error(e instanceof SyntaxError?"O Windows não respondeu sobre o monitor.":e.message)); }
      });
  });
}

// A troca vale só na memória até a pessoa confirmar. Sem resposta, volta sozinha.
function createDisplay({call=native,wait=CONFIRM_MS}={}) {
  let trial=null;
  const status=async()=>({ok:true,displays:(await call("list")).displays.map(describe)});
  async function revert() {
    if (!trial) return;
    clearTimeout(trial.timer);
    const {device,previous}=trial;
    await call("test",["-Device",device,"-Hz",String(previous)]);
    trial=null;
  }
  async function set({device,hz}={}) {
    if (trial) throw Error("Confirme a troca atual primeiro.");
    const display=(await call("list")).displays.find(d=>d.device===device);
    if (!display || !display.rates.includes(hz)) throw Error("Este monitor não informou essa frequência.");
    if (display.hz===hz) throw Error("O monitor já está nessa frequência.");
    trial={device,hz,previous:display.hz};
    try { await call("test",["-Device",device,"-Hz",String(hz)]); }
    catch(e) { trial=null; throw e; }
    trial.timer=setTimeout(()=>revert().catch(e=>console.warn("Monitor",e.message)),wait);
    return {ok:true,confirmMs:wait};
  }
  async function confirm(keep) {
    if (!trial) throw Error("O tempo acabou e a frequência anterior já voltou.");
    if (!keep) await revert();
    else {
      clearTimeout(trial.timer);
      const {device,hz}=trial;
      try { await call("save",["-Device",device,"-Hz",String(hz)]); trial=null; }
      catch(e) { await revert(); throw e; }
    }
    return status();
  }
  return {status,set,confirm,revert};
}
function registerDisplay(ipcMain) {
  const display=createDisplay();
  const safe=fn=>async(_event,args)=>{
    try { return await fn(args); } catch(e) { return {ok:false,error:e.message}; }
  };
  ipcMain.handle("display:status",safe(()=>display.status()));
  ipcMain.handle("display:set-hz",safe(args=>display.set(args)));
  ipcMain.handle("display:confirm",safe(keep=>display.confirm(keep===true)));
}
module.exports={registerDisplay,createDisplay,fpsCap,describe};
