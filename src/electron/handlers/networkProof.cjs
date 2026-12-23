const os=require("node:os");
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
// Texto do netsh em português ou inglês. Sem a linha de faixa (Windows 10), o canal resolve: lá não existe 6 GHz.
function wifiInfo(text) {
  if (typeof text!=="string") return null;
  const band=text.match(/^\s*Band[a]?\s*:\s*(2[.,]4|5|6)\s*GHz/im)?.[1]?.replace(",",".");
  const channel=Number(text.match(/^\s*(?:Channel|Canal)\s*:\s*(\d+)/im)?.[1]);
  const signal=Number(text.match(/^\s*(?:Signal|Sinal)\s*:\s*(\d+)\s*%/im)?.[1]);
  const ghz=band?Number(band):channel>14?5:channel>0?2.4:null;
  if (!ghz) return {ghz:null,signal:null,warning:"O Windows não informou a faixa do Wi-Fi. No Windows 11, ligue Configurações > Privacidade e segurança > Localização e abra esta aba de novo."};
  const warning=ghz===2.4?"Você está no Wi-Fi de 2,4 GHz, que sofre mais interferência. Conecte na rede de 5 ou 6 GHz do roteador, ou use cabo para jogar."
    :signal>0 && signal<60?"O sinal está em "+signal+"%. Aproxime o PC do roteador ou use cabo para jogar.":null;
  return {ghz,signal:signal||null,warning};
}
// Entregar cada pacote na hora custa processador. Compensa no cabo, até 1 Gb/s e com núcleos sobrando.
function moderationAdvice(adapters,threads) {
  const wired=adapters.find(a=>a.wired);
  if (!wired) return adapters.length?{recommended:false,text:"No Wi-Fi quase não muda. Prefira resolver o sinal primeiro."}:null;
  if (threads<=8) return {recommended:false,text:"Seu processador tem "+threads+" threads. Mantenha a moderação ligada para não tirar FPS."};
  if (wired.mbps>1000) return {recommended:false,text:"Sua rede passa de 1 Gb/s. Mantenha a moderação ligada, porque seriam interrupções demais."};
  return {recommended:true,text:"Recomendado testar: cabo de até 1 Gb/s e processador com "+threads+" threads."};
}
function registerNetworkProof(ipcMain) {
  let busy=null;
  ipcMain.handle("network:link-check",async()=>{
    try {
      const {adapters,wifi}=await run("link");
      return {ok:true,moderation:moderationAdvice(adapters,os.cpus().length),wifi:adapters.some(a=>!a.wired)?wifiInfo(wifi):null,adapters:adapters.map(a=>({...a,warning:linkWarning(a)}))};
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
module.exports={registerNetworkProof,summarize,linkWarning,wifiInfo,moderationAdvice};
