const fs=require("node:fs");
const path=require("node:path");
const {execFile,spawn}=require("node:child_process");
const {getPowerShellPath}=require("./_powershell.cjs");
const GUID=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

const args=mode=>{
  const {getScriptPath}=require("./_runner.cjs");
  return ["-NoProfile","-NonInteractive","-ExecutionPolicy","Bypass","-File",getScriptPath("wifi-session.ps1"),"-Mode",mode];
};
const parse=text=>{
  const result=JSON.parse(text.trim().split(/\r?\n/).pop());
  if (!result.ok) throw Error(result.error);
  return result;
};
function wifiCall(mode,items=[]) {
  return new Promise((resolve,reject)=>{
    const child=execFile(getPowerShellPath(),args(mode),{windowsHide:true,timeout:30000,encoding:"utf8"},(_e,stdout)=>{
      try { resolve(parse(stdout)); } catch(e) { reject(e instanceof SyntaxError?Error("O Windows não respondeu sobre o Wi-Fi."):e); }
    });
    child.stdin.on("error",()=>{});
    child.stdin.end(JSON.stringify(items)+"\n");
  });
}
// O pedido ao driver vale enquanto este processo estiver aberto. Fechar a entrada dele encerra tudo.
function wifiHold(items) {
  return new Promise((resolve,reject)=>{
    const child=spawn(getPowerShellPath(),args("hold"),{windowsHide:true,stdio:["pipe","pipe","ignore"]});
    let text="",done=false;
    const exit=new Promise(r=>child.once("close",r));
    const release=()=>{child.stdin.end();return Promise.race([exit,new Promise(r=>setTimeout(r,5000).unref())]);};
    const finish=(error,value)=>{
      if (done) return;
      done=true;clearTimeout(timer);
      if (error) {child.stdin.end();reject(error);} else resolve(value);
    };
    const timer=setTimeout(()=>finish(Error("O Windows não respondeu sobre o Wi-Fi.")),30000);
    child.on("error",e=>finish(e));
    child.stdin.on("error",()=>{});
    child.stdout.setEncoding("utf8");
    child.stdout.on("data",part=>{
      text+=part;
      if (!text.includes("\n")) return;
      try { finish(null,{changed:parse(text).changed,release}); } catch(e) { finish(e); }
    });
    exit.then(()=>finish(Error("O Windows não respondeu sobre o Wi-Fi.")));
    child.stdin.write(JSON.stringify(items)+"\n");
  });
}

const valid=items=>Array.isArray(items) && items.every(i=>GUID.test(i?.id) && typeof i.scan==="boolean" && typeof i.stream==="boolean");
// Pede ao driver para não procurar outras redes durante a partida. O estado anterior fica gravado antes.
function createWifiSession({file,call,hold}) {
  let notes=[],held=null;
  const pending=()=>fs.existsSync(file);
  async function restore() {
    if (held) { await held.release(); held=null; }
    if (!pending()) return;
    let items=null;
    try { items=JSON.parse(fs.readFileSync(file,"utf8")); } catch { /* tratado abaixo */ }
    if (valid(items)) await call("restore",items);
    fs.rmSync(file,{force:true});
    notes=[];
  }
  async function start({wifi=false}) {
    notes=[];
    if (!wifi) return;
    if (pending()) await restore();
    const {items}=await call("inspect");
    const open=items.filter(i=>i.scan || !i.stream);
    if (!open.length || !valid(open)) return;
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file+".tmp",JSON.stringify(open));
    fs.renameSync(file+".tmp",file);
    try { held=await hold(open); }
    catch(e) { await restore(); throw e; }
    if (!held.changed) { await restore(); notes=["O driver do Wi-Fi não aceita pausar a busca de redes"]; return; }
    notes=["Busca de redes Wi-Fi pausada"];
  }
  return {start,restore,pending,notes:()=>notes};
}
module.exports={createWifiSession,wifiCall,wifiHold};
