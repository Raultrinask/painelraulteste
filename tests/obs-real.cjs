// Prova em um Windows real: baixa o OBS oficial, configura como o painel e abre o programa.
// Não entra no `npm test` porque baixa 225 MB. Roda no fluxo obs.yml.
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {spawn,execFileSync}=require("node:child_process");
const {enableRemote,connect}=require("./obs-remote.cjs");
const {createObs,EXE,OBS,OBS_OLD,elevateShortcut}=require("../src/electron/handlers/obsLight.cjs");

const base=fs.mkdtempSync(path.join(process.env.RUNNER_TEMP||os.tmpdir(),"João obs "));
const root=path.join(base,"Raul OBS"),videos=path.join(base,"videos");
const ps=args=>execFileSync("powershell.exe",["-NoProfile","-ExecutionPolicy","Bypass",...args],{encoding:"utf8"});
const facts=async()=>({...JSON.parse(ps(["-File",path.resolve(__dirname,"../resources/scripts/obs-facts.ps1"),"-Root",root]).trim().split(/\r?\n/).pop()),
  threads:os.cpus().length,ramGb:os.totalmem()/1024**3,...(OLD?{nvidiaDriver:"30.0.14.7514"}:{})});
// O computador do GitHub não tem placa: um driver antigo de mentira faz o painel escolher o OBS 30.
const OLD=process.env.OBS_DRIVER==="antigo",LEVEL=OLD?"minimo":"leve";
const wait=ms=>new Promise(r=>setTimeout(r,ms));

(async()=>{
  const obs=createObs({root,allowed:()=>true,facts,fetcher:fetch,freeBytes:async()=>1e12,shortcut:async()=>false});
  console.log(await facts());
  const status=await obs.status();
  assert.equal(status.version,OLD?OBS_OLD.version:OBS.version);
  console.log(await obs.install({level:LEVEL,use:"gravar"}));
  const ini=path.join(root,"config/obs-studio/basic/profiles/Raul_OBS/basic.ini");
  fs.mkdirSync(videos);
  fs.writeFileSync(ini,fs.readFileSync(ini,"utf8").replace("[SimpleOutput]",`[SimpleOutput]\nFilePath=${videos.replace(/\\/g,"\\\\")}`));
  enableRemote(root);
  const exe=path.join(root,EXE);
  const child=spawn(exe,["--startrecording","--scene","Tela","--disable-updater"],{cwd:path.dirname(exe),stdio:"ignore"});
  let exited=null;
  child.on("exit",code=>{exited=code;});
  await wait(35000);
  const shot=path.resolve(process.env.OBS_SHOT||path.join(base,"obs.png"));
  try {
    ps(["-Command",`Add-Type -AssemblyName System.Windows.Forms,System.Drawing;$b=[Windows.Forms.Screen]::PrimaryScreen.Bounds;$i=New-Object Drawing.Bitmap $b.Width,$b.Height;[Drawing.Graphics]::FromImage($i).CopyFromScreen(0,0,0,0,$i.Size);$i.Save('${shot.replace(/'/g,"''")}')`]);
  } catch (e) { console.log("Sem imagem da tela:",e.message); }
  const running=(await obs.status()).running;
  const priority=ps(["-Command",`(Get-Process -Id ${child.pid}).PriorityClass`]).trim();
  // O mesmo script que o painel roda, com os direitos de administrador retirados.
  const usage=path.join(base,"uso.json"),bat=path.join(base,"uso.cmd");
  fs.writeFileSync(bat,`@chcp 65001 >nul\r\n@powershell -NoProfile -ExecutionPolicy Bypass -File "${path.resolve(__dirname,"../resources/scripts/obs-usage.ps1")}" -Root "${root}" > "${usage}" 2>&1\r\n`);
  execFileSync("runas.exe",["/trustlevel:0x20000",`cmd /c "${bat}"`],{windowsVerbatimArguments:false});
  await wait(12000);
  const raw=fs.existsSync(usage)?fs.readFileSync(usage,"utf8"):"";
  console.log("Leitura sem administrador:",raw);
  const limited=JSON.parse(raw.trim().split(/\r?\n/).pop()||"{}");
  // O Windows precisa continuar entendendo o atalho depois da marca de administrador.
  const lnk=path.join(base,"teste.lnk");
  ps(["-Command",`$s=(New-Object -ComObject WScript.Shell).CreateShortcut('${lnk}');$s.TargetPath='${exe}';$s.Save()`]);
  elevateShortcut(lnk);
  assert.equal(ps(["-Command",`[Console]::OutputEncoding=[Text.Encoding]::UTF8;(New-Object -ComObject WScript.Shell).CreateShortcut('${lnk}').TargetPath`]).trim().toLowerCase(),fs.realpathSync.native(exe).toLowerCase());
  // Encerrar o processo no meio perde o que ainda está na memória, então a gravação é parada como no botão do OBS.
  let recording,stats,saved,failure;
  try {
    const remoteObs=await connect();
    recording=await remoteObs.call("GetRecordStatus");
    stats=await remoteObs.call("GetStats");
    saved=(await remoteObs.call("StopRecord")).outputPath;
    for (let i=0;i<20 && (await remoteObs.call("GetRecordStatus")).outputActive;i++) await wait(500);
    remoteObs.close();
  } catch (e) { failure=e; }
  if (exited===null) { child.kill(); await wait(2000); }
  const logs=path.join(root,"config/obs-studio/logs");
  const log=fs.existsSync(logs)?fs.readdirSync(logs).map(f=>fs.readFileSync(path.join(logs,f),"utf8")).join("\n"):"";
  console.log(log);
  console.log("Saiu antes da hora:",exited);
  assert.match(log,/Portable mode: true/);
  // O log não cita o nome do perfil, então a prova são valores que só a nossa configuração define.
  assert.match(log,/output resolution:\s+\d+x720\b/);
  assert.match(log,OLD?/fps:\s+24000\/1001\b/:/fps:\s+30\/1\b/);
  assert.ok(log.includes(`OBS ${status.version} (64-bit`),"abriu outra versão");
  assert.equal(priority,"AboveNormal");
  assert.equal(limited.running,true,"sem administrador, o painel não enxergou o OBS");
  assert.ok(limited.cpu>0 && limited.ramMb>0);
  assert.match(log,/'simple_video_recording'\] preset: ultrafast/);
  assert.equal(exited,null,"o OBS fechou sozinho");
  assert.equal(running,true);
  assert.match(log,/Captura do jogo/);
  assert.match(log,/Captura da tela/);
  assert.match(log,/Recording Start/);
  if (failure) throw failure;
  console.log({recording,stats});
  const video=fs.readFileSync(saved);
  console.log(saved,video.length);
  assert.equal(path.resolve(path.dirname(saved)),path.resolve(videos));
  assert.ok(recording.outputDuration>15000,"a gravação não andou");
  assert.ok(video.length>50000,"o vídeo salvo está vazio");
  // O OBS 30 grava em MKV, e o índice (Cues) só é escrito quando a gravação termina.
  assert.ok(video.includes(saved.endsWith(".mkv")?Buffer.from("1c53bb6b","hex"):"moov"),"o vídeo não foi finalizado");
})().catch(e=>{ console.error(e); process.exitCode=1; });
