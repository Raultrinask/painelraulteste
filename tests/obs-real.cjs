// Prova em um Windows real: baixa o OBS oficial, configura como o painel e abre o programa.
// Não entra no `npm test` porque baixa 225 MB. Roda no fluxo obs.yml.
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {spawn,execFileSync}=require("node:child_process");
const {createObs,EXE}=require("../src/electron/handlers/obsLight.cjs");

const base=fs.mkdtempSync(path.join(process.env.RUNNER_TEMP||os.tmpdir(),"João obs "));
const root=path.join(base,"Raul OBS"),videos=path.join(base,"videos");
const ps=args=>execFileSync("powershell.exe",["-NoProfile","-ExecutionPolicy","Bypass",...args],{encoding:"utf8"});
const facts=async()=>({...JSON.parse(ps(["-File",path.resolve(__dirname,"../resources/scripts/obs-facts.ps1"),"-Root",root]).trim().split(/\r?\n/).pop()),
  threads:os.cpus().length,ramGb:os.totalmem()/1024**3});
const wait=ms=>new Promise(r=>setTimeout(r,ms));

(async()=>{
  const obs=createObs({root,allowed:()=>true,facts,fetcher:fetch,freeBytes:async()=>1e12,shortcut:async()=>false});
  console.log(await facts());
  const status=await obs.status();
  console.log(await obs.install({level:status.recommended,use:"gravar"}));
  const ini=path.join(root,"config/obs-studio/basic/profiles/Raul_OBS/basic.ini");
  fs.mkdirSync(videos);
  fs.writeFileSync(ini,fs.readFileSync(ini,"utf8").replace("[SimpleOutput]",`[SimpleOutput]\nFilePath=${videos.replace(/\\/g,"\\\\")}`));
  const exe=path.join(root,EXE);
  const child=spawn(exe,["--startrecording","--disable-updater"],{cwd:path.dirname(exe),stdio:"ignore"});
  let exited=null;
  child.on("exit",code=>{exited=code;});
  await wait(35000);
  const shot=path.resolve(process.env.OBS_SHOT||path.join(base,"obs.png"));
  try {
    ps(["-Command",`Add-Type -AssemblyName System.Windows.Forms,System.Drawing;$b=[Windows.Forms.Screen]::PrimaryScreen.Bounds;$i=New-Object Drawing.Bitmap $b.Width,$b.Height;[Drawing.Graphics]::FromImage($i).CopyFromScreen(0,0,0,0,$i.Size);$i.Save('${shot.replace(/'/g,"''")}')`]);
  } catch (e) { console.log("Sem imagem da tela:",e.message); }
  const running=(await obs.status()).running;
  if (exited===null) { child.kill(); await wait(2000); }
  const logs=path.join(root,"config/obs-studio/logs");
  const log=fs.existsSync(logs)?fs.readdirSync(logs).map(f=>fs.readFileSync(path.join(logs,f),"utf8")).join("\n"):"";
  console.log(log);
  console.log("Saiu antes da hora:",exited);
  assert.match(log,/Portable mode: true/);
  // O log não cita o nome do perfil, então a prova são valores que só a nossa configuração define.
  assert.match(log,/output resolution:\s+\d+x720\b/);
  assert.match(log,/fps:\s+30\/1\b/);
  assert.match(log,/'simple_video_recording'\] preset: ultrafast/);
  assert.equal(exited,null,"o OBS fechou sozinho");
  assert.equal(running,true);
  assert.match(log,/Captura do jogo/);
  assert.match(log,/Captura da tela/);
  assert.match(log,/Recording Start/);
  const files=fs.readdirSync(videos).map(f=>[f,fs.statSync(path.join(videos,f)).size]);
  console.log(files);
  assert.ok(files.some(([,size])=>size>0),"nenhuma gravação foi salva");
})().catch(e=>{ console.error(e); process.exitCode=1; });
