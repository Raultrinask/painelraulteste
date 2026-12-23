const os=require("node:os");
const {processorProfile}=require("./processorProfile.cjs");
const {advancedGuides}=require("./advancedGuides.cjs");

// Cada dica: level "ok" (nada a fazer), "warn" (vale mexer) ou "info" (opcional).
const tip=(id,level,title,text,steps=[])=>({id,level,title,text,steps});
function vendor(name="") {
  if (/nvidia|geforce|\brtx\b|\bgtx\b/i.test(name)) return "nvidia";
  if (/amd|radeon/i.test(name)) return "amd";
  return /intel|\barc\b/i.test(name)?"intel":null;
}

function x3d(cpu,facts) {
  if (!processorProfile(cpu).isDualCCD) return null;
  const steps=[];
  if (facts.gameBar===false) steps.push("Instale a Xbox Game Bar pela Microsoft Store. É ela que avisa ao Windows que um jogo abriu.");
  if (!facts.gameMode) steps.push("Ligue Configurações > Jogos > Modo de Jogo.");
  if (!facts.vcache) steps.push("Instale o driver de chipset mais novo no site da AMD. Ele traz o serviço 3D V-Cache, que não foi encontrado.");
  else if (facts.vcache!=="Running") steps.push("O serviço 3D V-Cache da AMD está parado. Reinicie o PC. Se continuar, reinstale o driver de chipset.");
  const pending=steps.length>0;
  if (pending) steps.push("Na BIOS, deixe CPPC Dynamic Preferred Cores em Auto ou Driver.");
  return tip("x3d",pending?"warn":"ok","Ryzen X3D de dois blocos",pending
    ?"O jogo pode estar rodando no bloco sem o cache grande. Corrija os itens abaixo."
    :"Game Bar, Modo de Jogo e serviço 3D V-Cache estão ativos. Mantenha o plano de energia no Equilibrado.",steps);
}
// GPUs citadas pela Microsoft em 1/10/2026: RTX, Radeon RX 5000 ou mais nova e Arc série B.
function shaders(gpu,facts) {
  const card=/\bRTX\b/i.test(gpu) || /\bRX\s*(?:[5-7]\d{3}|90\d0)/i.test(gpu) || /\bArc\b.*\bB\d{3}/i.test(gpu);
  if (!card) return null;
  if (!(facts.build>=26100)) return tip("shaders","info","Shaders prontos da Microsoft","Sua placa é compatível, mas a novidade pede o Windows 11 24H2 ou mais novo.");
  return tip("shaders","info","Shaders prontos da Microsoft","Seu Windows e sua placa são compatíveis. A primeira abertura do jogo cai de minutos para segundos, só em jogos compatíveis do app Xbox.",
    [facts.xboxApp===false && "Instale o app Xbox pela Microsoft Store.","Atualize o driver da placa de vídeo.",
      "Ao abrir o jogo, procure a frase \"Precompiled shaders installed\"."].filter(Boolean));
}
function shaderCache(brand,facts) {
  if (brand!=="nvidia") return null;
  if (facts.freeGb<60) return tip("cache","info","Cache de shaders","O disco do Windows tem "+facts.freeGb+" GB livres. Deixe o cache no tamanho padrão até liberar espaço.");
  const size=facts.freeGb>=300?"100 GB":"10 GB";
  return tip("cache","info","Cache de shaders maior","Ajuda quem joga vários jogos e sente engasgos toda vez que volta a um deles. Há "+facts.freeGb+" GB livres no disco do Windows.",
    ["Abra o Painel de Controle da NVIDIA > Gerenciar as configurações em 3D.","Em Tamanho do cache de shader, escolha "+size+" e aplique.","O cache só ocupa o espaço que os jogos usarem."]);
}
function textures(video,facts) {
  const gb=video?.total?Math.round(video.total/1024):0;
  if (!gb) return null;
  const scale=facts.brand==="nvidia"?(/\bRTX\b/i.test(video.name)?"DLSS":"FSR ou XeSS"):facts.brand==="intel"?"XeSS":"FSR";
  if (gb<=4) return tip("vram","warn","Gráficos para "+gb+" GB de vídeo","Pouca memória de vídeo causa engasgos quando as texturas não cabem.",
    ["Use texturas no baixo.","Ligue "+scale+" no modo Desempenho, se o jogo tiver.","Deixe sombras no baixo e evite ray tracing."]);
  if (gb<=8) return tip("vram","info","Gráficos para "+gb+" GB de vídeo","Dá para subir a imagem com cuidado em jogos novos.",
    ["Use texturas no médio em jogos novos e no alto nos competitivos.","Ligue "+scale+" no modo Qualidade ou Equilibrado, se faltar FPS."]);
  return tip("vram","ok","Gráficos para "+gb+" GB de vídeo","Sobra espaço para texturas no alto. Se faltar FPS, baixe sombras primeiro, porque textura quase não pesa nesta placa.");
}
// Só o processo próprio da sobreposição prova que ela está aberta. Discord e Steam abertos não provam nada.
const OVERLAYS={"NVIDIA Overlay":["NVIDIA","app NVIDIA > Configurações > Sobreposição"],"NVIDIA Share":["GeForce Experience","GeForce Experience > Geral > Sobreposição no jogo"],
  AMDRSServ:["AMD Software","AMD Software > Preferências > Sobreposição no jogo"],RTSS:["RivaTuner","feche o RivaTuner Statistics Server"],
  Overwolf:["Overwolf","feche o Overwolf perto do relógio"],Medal:["Medal","feche o Medal perto do relógio"],MedalEncoder:["Medal","feche o Medal perto do relógio"]};
function overlays(facts) {
  const found=new Map(facts.running.filter(p=>OVERLAYS[p]).map(p=>OVERLAYS[p]));
  if (facts.capture) found.set("Gravação em segundo plano do Windows","Configurações > Jogos > Capturas");
  const check=["Discord","steam"].filter(p=>facts.running.includes(p)).map(p=>p==="steam"
    ?"Steam aberta: confira em Configurações > Em jogo se a sobreposição está ligada.":"Discord aberto: confira em Configurações > Sobreposição de jogo.");
  if (found.size<2) return tip("overlays","ok","Sobreposições e gravação",found.size?"Só "+[...found.keys()][0]+" está ativa. Uma só não costuma pesar.":"Nenhuma conhecida está aberta.",check);
  return tip("overlays","warn","Sobreposições e gravação",found.size+" ativas ao mesmo tempo: "+[...found.keys()].join(", ")+". Deixe só a que você usa.",
    [...[...found].map(([name,where])=>name+": "+where+"."),...check]);
}
function advise({cpu,video,facts}) {
  const gpu=video?.name||"";
  const all={...facts,brand:vendor(gpu)};
  const order={warn:0,info:1,ok:2};
  return [x3d(cpu,all),textures(video,all),overlays(all),shaders(gpu,all),shaderCache(all.brand,all)]
    .filter(Boolean).sort((a,b)=>order[a.level]-order[b.level]);
}

// Jogos do catálogo do painel com a opção dentro do jogo, conforme as páginas da NVIDIA e da AMD (23/12/2026).
const REFLEX=new Set(["cs2","valorant","fortnite","apex","cod","overwatch","r6","rust","gta5"]);
const ANTILAG2=new Set(["cs2"]);
function latencyTip(game,gpu) {
  const brand=vendor(gpu);
  if (brand==="nvidia") return REFLEX.has(game)
    ?"Ligue o NVIDIA Reflex nas opções de vídeo do jogo. Deixe o modo de baixa latência do driver desligado, porque o Reflex já cuida disso."
    :"Este jogo não tem Reflex. No Painel de Controle da NVIDIA > Gerenciar as configurações em 3D > Configurações do programa, use Modo de latência baixa em Ultra.";
  if (brand==="amd") return ANTILAG2.has(game)
    ?"Ligue o AMD Anti-Lag 2 nas opções de vídeo do jogo. Ele responde melhor que o Anti-Lag do driver."
    :"No AMD Software > Jogos, escolha o jogo e ligue o Radeon Anti-Lag.";
  if (brand==="intel" && /\barc\b/i.test(gpu)) return "No Intel Graphics Software, abra o perfil do jogo e ligue o Modo de baixa latência.";
  return null;
}

const RATES=[125,250,500,1000,2000,4000,8000];
// O segundo maior quarto de segundo descarta um pico isolado da fila do Windows.
function mouseRate({devices,bucketMs},threads) {
  const peak=Math.max(0,...devices.map(({buckets})=>[...buckets].sort((a,b)=>b-a)[1]||0))*1000/bucketMs;
  if (peak<60) return {ok:false,error:"Quase não houve movimento. Mexa o mouse rápido e em círculos durante o teste."};
  const hz=RATES.reduce((best,r)=>Math.abs(Math.log(peak/r))<Math.abs(Math.log(peak/best))?r:best);
  const weak=threads<=8;
  const advice=hz>1000 && weak?["warn","Seu processador tem "+threads+" threads. Baixe para 1000 Hz no programa do mouse para evitar engasgos."]
    :hz<500?["warn","Suba para 1000 Hz"+(weak?" (ou 500 Hz, se notar engasgos)":"")+" no programa do mouse. O movimento chega mais rápido ao jogo."]
    :hz>1000?["info","Seu processador aguenta. Se um jogo engasgar ao mexer o mouse, teste 1000 Hz."]
    :["ok",hz===500 && !weak?"Está bom. Se o mouse tiver 1000 Hz, seu processador aguenta.":"Está no valor certo para o seu processador."];
  return {ok:true,hz,measured:Math.round(peak),level:advice[0],advice:advice[1]};
}

function registerAdvisor(ipcMain) {
  let measuring=false;
  const script=async(name,args,timeoutMs)=>{
    const {runPowerShell}=require("./_runner.cjs");
    const res=await runPowerShell(name,args,{timeoutMs}).promise;
    let data;
    try { data=JSON.parse(res.stdout.trim().split(/\r?\n/).pop()); } catch { throw Error("O Windows não respondeu à leitura."); }
    if (!data.ok) throw Error(data.error);
    return data;
  };
  ipcMain.handle("advisor:pc",async()=>{
    try {
      const [facts,video]=await Promise.all([script("gaming-facts.ps1",[],30000),require("./fortnite.cjs").video()]);
      return {ok:true,tips:advise({cpu:os.cpus()[0]?.model,video,facts}),
        guides:advancedGuides({cpu:os.cpus()[0]?.model,gpu:video?.name,brand:vendor(video?.name),laptop:facts.laptop})};
    } catch(e) { return {ok:false,error:e.message}; }
  });
  ipcMain.handle("advisor:mouse",async()=>{
    if (measuring) return {ok:false,error:"Já existe uma medição em andamento."};
    measuring=true;
    try { return mouseRate(await script("mouse-rate.ps1",["-Seconds","5"],25000),os.cpus().length); }
    catch(e) { return {ok:false,error:e.message}; }
    finally { measuring=false; }
  });
}
module.exports={registerAdvisor,latencyTip,advise,mouseRate,vendor};
