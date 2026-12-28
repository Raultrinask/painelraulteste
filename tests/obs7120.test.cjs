const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const crypto=require("node:crypto");
const {execFileSync}=require("node:child_process");
const {createObs,EXE,OBS,guessEncoder,pickEncoder,recommend,outputSize,mergeIni,parseIni,sceneCollection}=require("../src/electron/handlers/obsLight.cjs");

const zip=Buffer.from("pacote do obs");
const release={version:"1.0.0",url:"https://exemplo/obs.zip",size:zip.length,sha256:crypto.createHash("sha256").update(zip).digest("hex")};
const pc={gpus:["NVIDIA GeForce RTX 3060"],screen:{width:2560,height:1440},monitorId:"\\\\?\\DISPLAY#X",running:false,threads:12,ramGb:16};
function setup(t,extra={}) {
  const base=fs.mkdtempSync(path.join(os.tmpdir(),"obs-"));
  t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
  const root=path.join(base,"Raul OBS"),calls=[];
  const obs=createObs({root,release,allowed:()=>true,facts:async()=>pc,freeBytes:async()=>1e12,
    fetcher:async()=>new Response(zip),
    extractor:async dir=>{ const exe=path.join(dir,"obs",EXE); fs.mkdirSync(path.dirname(exe),{recursive:true}); fs.writeFileSync(exe,""); },
    detector:async()=>"nvenc",shortcut:async()=>true,open:async()=>calls.push("open"),
    trash:async dir=>{ calls.push(dir); fs.rmSync(dir,{recursive:true}); },...extra});
  return {base,root,obs,calls};
}
const profile=root=>fs.readFileSync(path.join(root,"config/obs-studio/basic/profiles/Raul_OBS/basic.ini"),"utf8");

test("codificador segue o teste do próprio OBS",()=>{
  assert.equal(pickEncoder({nvenc:"[general]\nnvenc_supported=true\n\n[h264]\ncodec_supported=1\n",amd:"",qsv:""}),"nvenc");
  assert.equal(pickEncoder({nvenc:"[general]\nreason=outdated_driver\nnvenc_supported=false\n\n[h264]\ncodec_supported=0",amd:"[0]\r\nis_amd=true\r\nsupports_avc=true",qsv:""}),"amd");
  assert.equal(pickEncoder({nvenc:"",amd:"[error]\nstring=Failed",qsv:"[0]\nis_intel=true"}),"qsv");
  assert.equal(pickEncoder({nvenc:"",amd:"",qsv:""}),"x264");
  assert.equal(guessEncoder(["Intel(R) UHD","NVIDIA GeForce MX150"]),"nvenc");
  assert.equal(guessEncoder(["AMD Radeon(TM) Graphics"]),"amd");
  assert.equal(guessEncoder(null),"x264");
});
test("PC fraco recebe a opção leve e a imagem nunca aumenta",()=>{
  assert.equal(recommend({encoder:"x264",threads:32,ramGb:64}),"leve");
  assert.equal(recommend({encoder:"nvenc",threads:4,ramGb:16}),"leve");
  assert.equal(recommend({encoder:"amd",threads:16,ramGb:32}),"equilibrado");
  assert.equal(recommend({encoder:"nvenc",threads:12,ramGb:15.9}),"qualidade");
  assert.deepEqual(outputSize({width:3440,height:1440},720),{width:1720,height:720});
  assert.deepEqual(outputSize({width:1366,height:768},1080),{width:1366,height:768});
});
test("configurar de novo preserva o que a pessoa mudou no OBS",()=>{
  const out=mergeIni("\uFEFF[General]\r\nName=X\r\n\r\n[SimpleOutput]\r\nFilePath=D:\\\\Videos\r\nVBitrate=1\r\n",{SimpleOutput:{VBitrate:3000,RecRB:"false"},Video:{BaseCX:10}});
  assert.deepEqual(parseIni(out),{General:{Name:"X"},SimpleOutput:{FilePath:"D:\\\\Videos",VBitrate:"3000",RecRB:"false"},Video:{BaseCX:"10"}});
  assert.equal(out.match(/VBitrate/g).length,1);
});
test("cenas apontam para fontes que existem, uma por cena",()=>{
  const data=sceneCollection(pc),scenes=data.sources.filter(s=>s.id==="scene");
  assert.deepEqual(scenes.map(s=>s.name),data.scene_order.map(s=>s.name));
  for (const s of scenes) {
    assert.equal(s.settings.items.length,1);
    assert.equal(data.sources.find(x=>x.uuid===s.settings.items[0].source_uuid)?.name,s.settings.items[0].name);
  }
  assert.equal(data.sources.find(s=>s.id==="monitor_capture").settings.monitor_id,pc.monitorId);
});
test("instala, configura e remove só com confirmação",async t=>{
  const {base,root,obs,calls}=setup(t);
  assert.equal((await obs.status()).installed,null);
  assert.equal((await obs.install({level:"leve",use:"live"})).ok,true);
  assert.deepEqual(fs.readdirSync(base),["Raul OBS"]);
  assert.ok(fs.existsSync(path.join(root,"portable_mode.txt")));
  let ini=parseIni(profile(root));
  assert.deepEqual([ini.Video.OutputCX,ini.Video.OutputCY,ini.Video.FPSCommon,ini.SimpleOutput.StreamEncoder,ini.SimpleOutput.RecQuality],["1280","720","30","nvenc","Stream"]);
  await assert.rejects(obs.install({level:"leve",use:"live"}),/já está instalado/);
  const scenes=path.join(root,"config/obs-studio/basic/scenes/Raul_OBS.json");
  fs.writeFileSync(scenes,"cenas da pessoa");
  await obs.configure({level:"qualidade",use:"gravar"});
  ini=parseIni(profile(root));
  assert.deepEqual([ini.Video.OutputCY,ini.Video.FPSCommon,ini.SimpleOutput.RecQuality],["1080","60","Small"]);
  assert.equal(fs.readFileSync(scenes,"utf8"),"cenas da pessoa");
  assert.equal((await obs.status()).installed.level,"qualidade");
  await assert.rejects(obs.remove(),/Confirme/);
  assert.ok(fs.existsSync(root));
  await obs.remove(true);
  assert.deepEqual(calls,[root]);
});
test("sem VIP não baixa nem configura",async t=>{
  let fetched=0;
  const {base,obs}=setup(t,{allowed:()=>false,fetcher:async()=>{fetched++;}});
  await assert.rejects(obs.install({level:"leve",use:"live"}),/VIP/);
  await assert.rejects(obs.configure({level:"leve",use:"live"}),/VIP/);
  assert.equal(fetched,0);
  assert.deepEqual(fs.readdirSync(base),[]);
});
test("arquivo diferente do oficial é descartado",async t=>{
  for (const [body,erro] of [["pacote do obz",/não é igual/],["curto",/incompleto/],["pacote do obs com sobra",/maior/]]) {
    const {base,obs}=setup(t,{fetcher:async()=>new Response(body),extractor:()=>assert.fail("não pode extrair")});
    await assert.rejects(obs.install({level:"leve",use:"live"}),erro);
    assert.deepEqual(fs.readdirSync(base),[]);
  }
});
test("cancelar não deixa sobras e OBS aberto não é alterado",async t=>{
  const {base,obs}=setup(t,{extractor:async(_dir,signal)=>{ obs.cancel(); signal.throwIfAborted(); }});
  assert.equal((await obs.install({level:"leve",use:"live"})).cancelled,true);
  assert.deepEqual(fs.readdirSync(base),[]);
  let running=false;
  const b=setup(t,{facts:async()=>({...pc,running})});
  await b.obs.install({level:"leve",use:"live"});
  running=true;
  await assert.rejects(b.obs.configure({level:"qualidade",use:"live"}),/Feche o OBS/);
  await assert.rejects(b.obs.remove(true),/Feche o OBS/);
  assert.equal(parseIni(profile(b.root)).Video.OutputCY,"720");
});
test("pasta que não é do painel não é tocada",async t=>{
  const {root,obs}=setup(t);
  fs.mkdirSync(root);
  await assert.rejects(obs.install({level:"leve",use:"live"}),/não foi feita pelo painel/);
  await assert.rejects(obs.remove(true),/não está instalado/);
});
test("uso do OBS só é medido depois de instalado e com ele aberto",async t=>{
  let reading={ok:true,running:true,ramMb:310,cpu:4.2,gpu:null},reads=0;
  const {obs}=setup(t,{measure:async()=>{ reads++; return reading; }});
  assert.deepEqual(await obs.usage(),{ok:true,running:false});
  assert.equal(reads,0);
  await obs.install({level:"leve",use:"live"});
  assert.deepEqual(await obs.usage(),{ok:true,running:true,ramMb:310,cpu:4.2,gpu:null});
  await Promise.all([obs.usage(),obs.usage()]);
  assert.equal(reads,2,"duas leituras ao mesmo tempo viram uma");
  reading={ok:true,running:false};
  assert.deepEqual(await obs.usage(),{ok:true,running:false});
});
test("o endereço é o oficial do OBS",()=>{
  assert.ok(OBS.url.startsWith("https://github.com/obsproject/obs-studio/releases/download/"+OBS.version+"/"));
  assert.match(OBS.sha256,/^[a-f0-9]{64}$/);
});
test("leitura do PC responde no Windows",{skip:process.platform!=="win32"},()=>{
  const script=path.resolve(__dirname,"../resources/scripts/obs-facts.ps1");
  const out=execFileSync("powershell.exe",["-NoProfile","-ExecutionPolicy","Bypass","-File",script,"-Root","C:\\nada"],{encoding:"utf8"});
  const data=JSON.parse(out.trim().split(/\r?\n/).pop());
  assert.equal(data.ok,true,data.error);
  const usage=JSON.parse(execFileSync("powershell.exe",["-NoProfile","-ExecutionPolicy","Bypass","-File",path.resolve(__dirname,"../resources/scripts/obs-usage.ps1"),"-Root","C:\\nada"],{encoding:"utf8"}).trim().split(/\r?\n/).pop());
  assert.deepEqual(usage,{ok:true,running:false});
  assert.ok(data.screen.width>0 && Array.isArray(data.gpus) && data.running===false);
});
