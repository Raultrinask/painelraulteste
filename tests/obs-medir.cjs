// Mede RAM e processador do OBS em um Windows real, com a configuração do painel e com a original do OBS.
// Não entra no `npm test`. Roda à mão pelo fluxo obs-medir.yml, e os resultados vão para src/features/obs/measured.js.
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
const median=list=>[...list].sort((a,b)=>a-b)[Math.floor(list.length/2)];

// "original" é o que o OBS usa quando ninguém mexe em nada.
const CASES={
  "original 720p30":{original:{}},
  "original 1080p60":{original:{OutputCX:1920,OutputCY:1080,FPSCommon:60}},
  "leve live":{level:"leve",use:"live"},
  "equilibrado live":{level:"equilibrado",use:"live"},
  "qualidade live":{level:"qualidade",use:"live"},
  "leve gravar":{level:"leve",use:"gravar"},
};

async function measure(obs,setup) {
  fs.rmSync(ini);
  if (setup.original) fs.writeFileSync(ini,mergeIni("",{General:{Name:"Raul OBS"},Video:setup.original}));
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
    await remote.call("StopRecord");
    await wait(2000);
    remote.close();
    assert.ok(parado.running && gravando.running);
    return {video:`${outputWidth}x${outputHeight}@${fpsNumerator}`,parado,gravando,perdidos:`${outputSkippedFrames}/${outputTotalFrames}`,atrasados:`${renderSkippedFrames}/${renderTotalFrames}`};
  } finally { child.kill(); await wait(3000); }
}

(async()=>{
  const pc=await facts();
  console.log(os.cpus()[0].model,os.cpus().length,"threads",Math.round(pc.ramGb),"GB",pc.gpus,pc.screen);
  assert.deepEqual([pc.screen.width,pc.screen.height],[1920,1080],"a tela de teste precisa estar em 1920x1080");
  const obs=createObs({root,allowed:()=>true,facts,fetcher:fetch,freeBytes:async()=>1e12,shortcut:async()=>false});
  console.log(await obs.install({level:"leve",use:"live"}));
  fs.mkdirSync(videos);
  enableRemote(root);
  const results=Object.fromEntries(Object.keys(CASES).map(k=>[k,[]]));
  // Rodadas alternadas, para uma oscilação da máquina não pesar em uma configuração só.
  for (let i=0;i<ROUNDS;i++) for (const [name,setup] of Object.entries(CASES)) {
    const r=await measure(obs,setup);
    results[name].push(r);
    console.log(i+1,name,JSON.stringify(r));
  }
  console.log("\nRESUMO (mediana)");
  for (const [name,list] of Object.entries(results)) {
    const of=(when,key)=>median(list.map(r=>r[when][key]));
    console.log(JSON.stringify({name,video:list[0].video,paradoRam:of("parado","ramMb"),paradoCpu:of("parado","cpu"),gravandoRam:of("gravando","ramMb"),gravandoCpu:of("gravando","cpu"),gpu:list[0].gravando.gpu}));
  }
})().catch(e=>{ console.error(e); process.exitCode=1; });
