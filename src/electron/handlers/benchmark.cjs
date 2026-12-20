const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {randomUUID}=require("node:crypto");
const {spawn,execFile}=require("node:child_process");
const {promisify}=require("node:util");
const {createInterface}=require("node:readline");
const {checkIsAdmin}=require("./_runner.cjs");
const {GAMES}=require("./gameProfiles.cjs");
const {createFrames,createStore}=require("./benchmarkMetrics.cjs");
const {checkEntitlement}=require("./entitlements.cjs");

const games=GAMES.flatMap(g=>g.executables.filter(exe=>exe!=="javaw.exe").map(exe=>({exe,label:g.name})));
const allowed=new Set(games.map(g=>g.exe));
const sys=exe=>path.join(process.env.SystemRoot||"C:\\Windows","System32",exe);
const exec=promisify(execFile);

function getPresentMonPath() {
  if (process.resourcesPath) {
    const packaged=path.join(process.resourcesPath,"bin","PresentMon-x64.exe");
    if (fs.existsSync(packaged)) return packaged;
  }
  return path.join(__dirname,"..","..","..","resources","bin","PresentMon-x64.exe");
}

function capture(bin,request,signal,publish) {
  const {exe,duration}=request;
  const session="RaulBench-"+randomUUID();
  const args=["--process_name",exe,"--output_stdout","--timed",String(duration),
    "--terminate_after_timed","--session_name",session,"--no_console_stats","--v1_metrics"];
  return new Promise((resolve,reject)=>{
    const frames=createFrames(exe);
    const child=spawn(bin,args,{windowsHide:true,shell:false,stdio:["ignore","pipe","pipe"]});
    child.stderr.resume();
    const input=createInterface({input:child.stdout,crlfDelay:Infinity});
    input.on("line",frames.push);
    const started=Date.now();
    let done=false,lastSamples=0,usedTotal=0,peak=0,n=0;
    function progress() {
      if (done) return;
      const ramUsed=os.totalmem()-os.freemem();
      usedTotal+=ramUsed;
      n++;
      peak=Math.max(peak,ramUsed);
      const elapsed=Math.floor((Date.now()-started)/1000);
      const {samples,liveFps}=frames.live();
      publish({elapsed,remaining:Math.max(0,duration-elapsed),ramUsed,ramPeak:peak,
        samples,liveFps:samples===lastSamples?null:liveFps});
      lastSamples=samples;
    }
    const ticker=setInterval(progress,1000);
    const watchdog=setTimeout(()=>finish("Tempo limite da captura excedido."),(duration+20)*1000);
    const cancel=()=>finish("Captura cancelada.");
    async function finish(error) {
      if (done) return;
      done=true;
      signal.removeEventListener("abort",cancel);
      clearTimeout(watchdog);
      clearInterval(ticker);
      input.close();
      if (error) {
        // Só encerra o processo criado aqui e a sessão ETW com nome aleatório desta captura.
        if (child.pid) {
          if (child.exitCode===null && child.signalCode===null) child.kill();
          await exec(sys("logman.exe"),["stop",session,"-ets"],{windowsHide:true,timeout:4000}).catch(()=>{});
        }
        reject(Error(error));
        return;
      }
      try {
        resolve({...frames.finish(duration),ramAvg:Math.round(usedTotal/n),ramPeak:peak,ramTotal:os.totalmem()});
      } catch(e){ reject(e); }
    }
    signal.addEventListener("abort",cancel,{once:true});
    child.once("error",()=>finish("Não foi possível iniciar a ferramenta de captura."));
    child.once("close",code=>finish(code===0?null:"O PresentMon não concluiu a captura. Verifique os privilégios e tente de novo."));
    progress();
  });
}

function registerBenchmarkHandlers(ipcMain) {
  let active=null,store;
  const app=()=>require("electron").app;
  const db=()=>store ||= createStore(app().getPath("userData"),allowed);
  const advanced=()=>{
    try { return !!checkEntitlement("benchmark.history",app())?.allowed; }
    catch { return false; }
  };
  ipcMain.handle("benchmark:history", (event,req={})=>{
    try {
      if (req?.action==="cancel") {
        if (!active || active.owner!==event.sender) return {ok:false,error:"Nenhuma captura desta janela."};
        active.controller.abort();
      } else if (req?.action==="clear") {
        if (active || !allowed.has(req.exe)) return {ok:false,error:"Aguarde o fim da captura."};
        db().clear(req.exe);
      } else if (req?.action && req.action!=="get") return {ok:false,error:"Ação inválida."};
      const {pairs,history}=db().read();
      const vip=advanced();
      return {ok:true,pairs,history:vip?history:[],vip,games,active:active?.progress||null};
    } catch { return {ok:false,error:"Histórico indisponível. Verifique a pasta de dados do painel."}; }
  });

  ipcMain.handle("benchmark:start-presentmon",async(event,payload={})=>{
    if (active) return {success:false,error:"Já existe uma captura em andamento."};
    const {exe,slot="antes",duration=60}=payload||{};
    if (!allowed.has(exe)||!["antes","depois"].includes(slot)||!Number.isInteger(duration)||duration<5||duration>300)
      return {success:false,error:"Escolha um jogo e uma duração válidos."};
    const request={exe,slot,duration};
    const owner=event.sender;
    const controller=new AbortController();
    const {signal}=controller;
    const stop=()=>controller.abort();
    active={owner,controller,progress:{...request,remaining:duration}};
    const publish=partial=>{
      active.progress={...request,...partial};
      if (!owner.isDestroyed()) owner.send("benchmark:progress",active.progress);
    };
    const electronApp=app();
    owner.once("destroyed",stop);
    electronApp.once("before-quit",stop);
    let message="";
    try {
      const bin=getPresentMonPath();
      if (!fs.existsSync(bin)) throw Error("O pacote do painel não contém o PresentMon.");
      if (!(await checkIsAdmin())) throw Error("Abra o painel como administrador para usar o PresentMon.");
      const pair=db().read().pairs[exe];
      if (slot==="depois" && pair?.before?.duration!==duration)
        throw Error("Faça primeiro uma captura base com o mesmo jogo e duração.");
      const {stdout}=await exec(sys("tasklist.exe"),["/FI","IMAGENAME eq "+exe,"/FO","CSV","/NH"],{timeout:5000,windowsHide:true});
      if (!stdout.split(/\r?\n/).some(l=>l.toLowerCase().startsWith('"'+exe.toLowerCase()+'",')))
        throw Error("Abra o jogo selecionado e carregue a cena de teste primeiro.");
      for (let lead=5;lead>0;lead--) {
        signal.throwIfAborted();
        publish({lead,remaining:duration});
        await require("node:timers/promises").setTimeout(1000,undefined,{signal});
      }
      signal.throwIfAborted();
      const data=await capture(bin,request,signal,publish);
      signal.throwIfAborted();
      const entry=db().add(request,data,advanced());
      return {success:true,data:entry};
    } catch(e) {
      message=signal.aborted ? "Captura cancelada." : e?.code||e instanceof SyntaxError ? "Não foi possível ler o jogo ou salvar os dados no painel." : e.message;
      return {success:false,error:message};
    } finally {
      electronApp.removeListener("before-quit",stop);
      owner.removeListener("destroyed",stop);
      active=null;
      if (!owner.isDestroyed()) owner.send("benchmark:progress",{...request,finished:true,error:message});
    }
  });
}
module.exports={registerBenchmarkHandlers,getPresentMonPath};
