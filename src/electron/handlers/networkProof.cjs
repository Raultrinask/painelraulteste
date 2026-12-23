const {execFile}=require("node:child_process");
const {getPowerShellPath}=require("./_powershell.cjs");

const round=n=>Math.round(n*10)/10;
// samples: tempo em ms, ou null quando não houve resposta.
function summarize(samples) {
  const good=samples.filter(Number.isFinite);
  if (good.length<10) return null;
  let steps=0,sum=0;
  for (let i=1;i<samples.length;i++) if (Number.isFinite(samples[i]) && Number.isFinite(samples[i-1])) {sum+=Math.abs(samples[i]-samples[i-1]);steps++;}
  const sorted=[...good].sort((a,b)=>a-b);
  return {avg:round(good.reduce((a,b)=>a+b,0)/good.length),jitter:round(steps?sum/steps:0),
    p95:sorted[Math.min(sorted.length-1,Math.floor(sorted.length*0.95))],
    loss:round(100*(samples.length-good.length)/samples.length),sent:samples.length};
}

function run(mode) {
  const {getScriptPath}=require("./_runner.cjs");
  return new Promise((resolve,reject)=>{
    execFile(getPowerShellPath(),["-NoProfile","-NonInteractive","-ExecutionPolicy","Bypass","-File",getScriptPath("network-proof.ps1"),"-Mode",mode],
      {windowsHide:true,timeout:120000,encoding:"utf8"},(_error,stdout)=>{
        try {
          const result=JSON.parse(stdout.trim().split(/\r?\n/).pop());
          if (!result.ok) throw Error(result.error);
          resolve(result);
        } catch(e) { reject(Error(e instanceof SyntaxError?"O Windows não respondeu sobre a rede.":e.message)); }
      });
  });
}
// Só acusa cabo ruim quando a placa é gigabit e o enlace fechou em 100 Mb/s ou menos.
function linkWarning({wired,mbps,gigabit}) {
  if (!wired || !(mbps>0) || mbps>100 || !gigabit) return null;
  return "Sua placa é gigabit, mas a conexão fechou em "+mbps+" Mb/s. Troque o cabo por um Cat5e ou melhor, teste outra porta e confira se o roteador é gigabit.";
}
function registerNetworkProof(ipcMain) {
  let busy=null;
  ipcMain.handle("network:link-check",async()=>{
    try {
      const {adapters}=await run("link");
      return {ok:true,adapters:adapters.map(a=>({...a,warning:linkWarning(a)}))};
    } catch(e) { return {ok:false,error:e.message}; }
  });
  ipcMain.handle("network:quality",async()=>{
    if (busy) return {ok:false,error:"Já existe uma medição em andamento."};
    try {
      busy=run("ping");
      const {router,internet}=await busy;
      const remote=summarize(internet);
      if (!remote) throw Error("Sem respostas suficientes. Confira a internet e meça de novo.");
      return {ok:true,at:Date.now(),internet:remote,router:router?.length?summarize(router):null};
    } catch(e) { return {ok:false,error:e.message}; }
    finally { busy=null; }
  });
}
module.exports={registerNetworkProof,summarize,linkWarning};
