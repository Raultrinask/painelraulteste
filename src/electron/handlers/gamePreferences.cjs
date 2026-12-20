const fs = require("node:fs");
const path = require("node:path");
const { runPowerShell } = require("./_runner.cjs");
const { getSnapshotDir } = require("./optimization.cjs");

async function query(mode,file) {
  const result=await runPowerShell("gpu-settings.ps1",["-Mode",mode,"-GamePath",file],{timeoutMs:15000}).promise;
  if (!result.ok) throw Error("Falha na consulta de vídeo. Confira o jogo e tente novamente.");
  const data=JSON.parse(result.stdout.trim());
  if (!data.ok) throw Error(data.error);
  return data;
}

const belongs=(game,file)=>typeof file==="string" && path.win32.isAbsolute(file) &&
  game.executables.some(name=>name.toLowerCase()===path.win32.basename(file).toLowerCase());
function createProfiles({dir=getSnapshotDir, gpu=query, choose=async game=>{
  const res=await require("electron").dialog.showOpenDialog({title:"Selecione o executável de "+game.name,
    properties:["openFile"],filters:[{name:"Jogo",extensions:["exe"]}]});
  return res.canceled ? null : res.filePaths[0];
}}={}) {
  let busy=false;
  const filename=g=>path.join(dir(),"gpu-"+g.id+".json");
  const saved=g=>fs.existsSync(filename(g));
  async function change(game,action,detectedFile) {
    if (busy) throw Error("Aguarde o ajuste gráfico atual.");
    busy=true;
    try {
      const target=filename(game);
      if (action==="apply") {
        if (saved(game)) throw Error("Restaure o perfil existente antes de reaplicar.");
        const file=detectedFile || await choose(game);
        if (!file) return {ok:false,cancelled:true};
        if (!belongs(game,file)) throw Error("Selecione "+game.executables.join(" ou ")+".");
        if (path.win32.basename(file).toLowerCase()==="javaw.exe") throw Error("O Java é compartilhado com outros aplicativos. Use o perfil de Minecraft para Windows.");
        const previous=(await gpu("read",file)).preference;
        if (previous==="performance") throw Error("A GPU de alto desempenho já estava selecionada. Nenhuma alteração foi feita.");
        if (!["system","saving"].includes(previous)) throw Error("Não foi possível confirmar a preferência anterior.");
        fs.writeFileSync(target+".tmp",JSON.stringify({file,previous}));
        fs.renameSync(target+".tmp",target);
        const result=await gpu("performance",file);
        if (result.preference!=="performance") throw Error("Alteração não confirmada. Backup mantido.");
        return {ok:true,message:"Preferência de GPU confirmada. Reinicie o jogo para comparar o FPS."};
      }
      if (action!=="revert" || !saved(game)) throw Error("Não existe backup de GPU para este jogo. Nenhuma preferência foi apagada.");
      const {file,previous}=JSON.parse(fs.readFileSync(target,"utf8"));
      if (!belongs(game,file) || !["system","saving"].includes(previous)) throw Error("Backup de GPU inválido.");
      const current=(await gpu("read",file)).preference;
      if (current!==previous && current!=="performance") throw Error("A preferência foi alterada fora do painel. Backup preservado.");
      if (current!==previous && (await gpu(previous,file)).preference!==previous) throw Error("Reversão não confirmada. Backup mantido.");
      fs.unlinkSync(target);
      return {ok:true,message:"Preferência de GPU anterior confirmada. Reinicie o jogo."};
    } finally { busy=false; }
  }
  return {saved,change};
}
module.exports={createProfiles};
