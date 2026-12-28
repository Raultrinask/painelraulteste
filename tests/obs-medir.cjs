// Mede RAM e processador do OBS em um Windows real, com a configuração do painel e com a original do OBS.
// Não entra no `npm test`. Uso: node tests/obs-medir.cjs. Usa uma cópia temporária do OBS e não toca no OBS da pessoa.
// Os resultados vão para src/features/obs/measured.js.
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {spawn,execFileSync}=require("node:child_process");
const {enableRemote,connect}=require("./obs-remote.cjs");
const {createObs,EXE,mergeIni}=require("../src/electron/handlers/obsLight.cjs");

const ROUNDS=Number(process.env.OBS_ROUNDS||3);
const base=fs.mkdtempSync(path.join(process.env.RUNNER_TEMP||os.tmpdir(),"obs-medir-"));
const root=path.join(base,"Raul OBS"),videos=path.join(base,"videos"),exe=path.join(root,EXE);
const ini=path.join(root,"config/obs-studio/basic/profiles/Raul_OBS/basic.ini");
const script=(name,...args)=>JSON.parse(execFileSync("powershell.exe",["-NoProfile","-ExecutionPolicy","Bypass","-File",path.resolve(__dirname,"../resources/scripts",name),"-Root",root,...args],{encoding:"utf8"}).trim().split(/\r?\n/).pop());
const facts=async()=>({...script("obs-facts.ps1"),threads:os.cpus().length,ramGb:os.totalmem()/1024**3});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const powershell=command=>execFileSync("powershell.exe",["-NoProfile","-Command",command],{encoding:"utf8"}).trim();
// Imagem sempre em movimento, igual em todas as medições. Uma tela parada daria números baixos demais.
const PAGE=`<body style="margin:0;background:#123;overflow:hidden"><canvas id="c" width="1920" height="1080" style="width:100vw;height:100vh"></canvas><script>
const x=c.getContext("2d");let n=0;
setInterval(()=>{x.fillStyle="#123";x.fillRect(0,0,1920,1080);for(let i=0;i<60;i++){x.fillStyle="hsl("+(i*6+n)+" 80% 50%)";x.fillRect((i*97+n*(3+i%7))%1920,(i*53+n*(1+i%5))%1080,140,90)}n++},1000/60);
</script></body>`;
function openMotion() {
  const edge=[process.env["ProgramFiles(x86)"],process.env.ProgramFiles].map(d=>path.join(d,"Microsoft/Edge/Application/msedge.exe")).find(f=>fs.existsSync(f));
  assert.ok(edge,"não achei o Edge para mostrar a imagem em movimento");
  const page=path.join(base,"movimento.html");
  fs.writeFileSync(page,PAGE);
  return spawn(edge,["--no-first-run",`--user-data-dir=${path.join(base,"edge")}`,"--kiosk",`file:///${page.replace(/\\/g,"/")}`],{stdio:"ignore"});
}
const median=list=>[...list].sort((a,b)=>a-b)[Math.floor(list.length/2)];

// "original" é o que o OBS usa quando ninguém mexe em nada.
const CASES={
  "original 720p30":{original:{}},
  "original 1080p60":{original:{OutputCX:1920,OutputCY:1080,FPSCommon:60}},
  // Sem placa NVIDIA, o OBS sem configurar faz o vídeo pelo processador. O painel usa a placa AMD ou Intel.
  "original 1080p60 pelo processador":{original:{OutputCX:1920,OutputCY:1080,FPSCommon:60},encoder:"x264"},
  "leve live":{level:"leve",use:"live"},
  "equilibrado live":{level:"equilibrado",use:"live"},
  "qualidade live":{level:"qualidade",use:"live"},
};

// Fecha como no X da janela. Encerrado à força, o OBS abre da próxima vez com um aviso e não segue sozinho.
async function closeObs(child) {
  for (let i=0;i<60 && child.exitCode===null;i++) {
    if (i%10===0) try { execFileSync("taskkill",["/PID",String(child.pid)],{stdio:"ignore"}); } catch (_) {}
    await wait(500);
  }
  if (child.exitCode===null) { child.kill(); throw Error("o OBS não fechou sozinho"); }
  await wait(2000);
}

async function measure(obs,setup) {
  fs.rmSync(ini);
  if (setup.original) fs.writeFileSync(ini,mergeIni("",{General:{Name:"Raul OBS"},Video:setup.original,SimpleOutput:setup.encoder?{StreamEncoder:setup.encoder,RecEncoder:setup.encoder}:{}}));
  else await obs.configure(setup);
  fs.writeFileSync(ini,mergeIni(fs.readFileSync(ini,"utf8"),{SimpleOutput:{FilePath:videos.replace(/\\/g,"\\\\")}}));
  const child=spawn(exe,["--scene","Tela","--disable-updater"],{cwd:path.dirname(exe),stdio:"ignore"});
  try {
    await wait(20000);
    const remote=await connect();
    const {outputWidth,outputHeight,fpsNumerator}=await remote.call("GetVideoSettings");
    const parado=script("obs-usage.ps1","-Seconds","10");
    await remote.call("StartRecord");
    await wait(5000);
    const gravando=script("obs-usage.ps1","-Seconds","20");
    const {outputSkippedFrames,outputTotalFrames,renderSkippedFrames,renderTotalFrames}=await remote.call("GetStats");
    // Gravações do teste, com o som do PC e do microfone: apagadas assim que o OBS solta o arquivo.
    const {outputPath}=await remote.call("StopRecord");
    for (let i=0;i<30 && (await remote.call("GetRecordStatus")).outputActive;i++) await wait(500);
    await wait(2000);
    fs.rmSync(outputPath,{force:true,maxRetries:10,retryDelay:300});
    remote.close();
    assert.ok(parado.running && gravando.running);
    return {video:`${outputWidth}x${outputHeight}@${fpsNumerator}`,parado,gravando,perdidos:`${outputSkippedFrames}/${outputTotalFrames}`,atrasados:`${renderSkippedFrames}/${renderTotalFrames}`};
  } finally { await closeObs(child); }
}

let motion;
(async()=>{
  assert.equal(powershell("@(Get-Process obs64 -ErrorAction SilentlyContinue).Count"),"0","feche o OBS antes de medir");
  const pc=await facts();
  console.log(os.cpus()[0].model,os.cpus().length,"threads",Math.round(pc.ramGb),"GB",pc.gpus,pc.screen);
  assert.ok(pc.screen.height>=1080,"a tela precisa ter pelo menos 1080 linhas");
  const obs=createObs({root,allowed:()=>true,facts,fetcher:fetch,freeBytes:async()=>1e12,shortcut:async()=>false});
  console.log(await obs.install({level:"leve",use:"live"}));
  fs.mkdirSync(videos);
  enableRemote(root);
  motion=openMotion();
  await wait(10000);
  const results=Object.fromEntries(Object.keys(CASES).map(k=>[k,[]]));
  // Rodadas alternadas, para uma oscilação da máquina não pesar em uma configuração só.
  for (let i=0;i<ROUNDS;i++) for (const [name,setup] of Object.entries(CASES)) {
    const r=await measure(obs,setup);
    results[name].push(r);
    console.log(i+1,name,JSON.stringify(r));
  }
  console.log(`\nRESUMO (mediana de ${ROUNDS} rodadas)`);
  for (const [name,list] of Object.entries(results)) {
    const of=(when,key)=>median(list.map(r=>r[when][key]));
    console.log(JSON.stringify({name,video:list[0].video,paradoRam:of("parado","ramMb"),paradoCpu:of("parado","cpu"),gravandoRam:of("gravando","ramMb"),gravandoCpu:of("gravando","cpu"),paradoGpu:of("parado","gpu"),gravandoGpu:of("gravando","gpu"),quadrosPerdidos:list.map(r=>r.perdidos)}));
  }
})().catch(e=>{ console.error(e); process.exitCode=1; }).finally(async()=>{
  if (motion) try { execFileSync("taskkill",["/PID",String(motion.pid),"/T","/F"],{stdio:"ignore"}); } catch (_) {}
  await wait(3000);
  // Só a pasta temporária criada por este teste, e pela Lixeira.
  try { powershell(`Add-Type -AssemblyName Microsoft.VisualBasic;[Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory('${base.replace(/'/g,"''")}','OnlyErrorDialogs','SendToRecycleBin')`); }
  catch (_) { console.log("Sobrou a pasta de teste:",base); }
});
