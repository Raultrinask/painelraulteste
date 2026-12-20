const fs=require("node:fs/promises");
const path=require("node:path");
const { randomUUID, createHash }=require("node:crypto");
const SCALE="scalabilitygroups", USER="/script/fortnitegame.fortgameusersettings";
const fields={
  resolution:[SCALE,"sg.ResolutionQuality"], distance:[SCALE,"sg.ViewDistanceQuality"],
  texture:[SCALE,"sg.TextureQuality"], shadows:[SCALE,"sg.ShadowQuality"], effects:[SCALE,"sg.EffectsQuality"],
  vsync:[USER,"bUseVSync"], scaleCache:[USER,"NeverUpscaledResolutionQuality"]
};
const presets={
  extreme:{resolution:60,distance:1,texture:0,shadows:0,effects:0,vsync:false},
  competitive:{resolution:80,distance:2,texture:0,shadows:0,effects:0,vsync:false},
  balanced:{resolution:100,distance:2,texture:1,shadows:1,effects:1,vsync:null}
};
function validate(s) {
  return s && Number.isInteger(s.resolution) && s.resolution>=50 && s.resolution<=100 &&
    ["distance","texture","shadows","effects"].every(k=>Number.isInteger(s[k]) && s[k]>=0 && s[k]<=3) &&
    [true,false,null].includes(s.vsync) && Object.keys(s).length===6;
}
function parse(source) {
  const lines=source.split(/(\r\n|\n)/);
  const slots={},values={};
  let section="";
  for(let i=0;i<lines.length;i+=2) {
    const head=lines[i].trim().match(/^\[([^\]]+)\]$/);
    if (head) {section=head[1].toLowerCase();continue;}
    const match=lines[i].match(/^(\s*([^=;\s]+)\s*=\s*)(\S+?)(\s*)$/);
    if (!match) continue;
    const key=Object.keys(fields).find(k=>fields[k][0]===section && fields[k][1].toLowerCase()===match[2].toLowerCase());
    if (!key) continue;
    const value=match[3];
    if (slots[key] || !(key==="vsync" ? /^(true|false)$/i : /^\d{1,3}(\.\d+)?$/).test(value)) {
      throw Error("Valores gráficos ambíguos. Salve as opções de vídeo pelo jogo antes de continuar.");
    }
    slots[key]={index:i,prefix:match[1],tail:match[4]};
    values[key]=value;
  }
  if (Object.keys(fields).some(k=>k!=="scaleCache" && !slots[k])) throw Error("Abra o Fortnite, salve as opções gráficas e feche o jogo antes de aplicar.");
  return {values, render(next) {
    const result=lines.slice();
    for (const [key,value] of Object.entries(next)) {
      const slot=slots[key];
      if (!slot || typeof value!=="string" || !(key==="vsync"?/^(true|false)$/i:/^\d{1,3}(\.\d+)?$/).test(value))
        throw Error("Configuração ou backup incompatível.");
      result[slot.index]=slot.prefix+value+slot.tail;
    }
    return result.join("");
  }};
}
function same(k,a,b){
  if (a==null||b==null)return false;
  return k==="vsync" ? a.toLowerCase()===b.toLowerCase() : Number(a)===Number(b);
}
function propose(values,settings) {
  if (!validate(settings)) throw Error("Configuração de vídeo inválida.");
  const next={};
  for (const k of Object.keys(values)) {
    const n=k==="scaleCache"?settings.resolution:settings[k];
    if (n===null) continue;
    if (k==="vsync" ? (values[k].toLowerCase()==="true")!==n : Number(values[k])!==n)
      next[k]=k==="vsync" ? (n?"True":"False") : String(n);
  }
  return next;
}
const digest=b=>createHash("sha256").update(b).digest("hex");
async function readConfig(file) {
  const stat=await fs.lstat(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size>4*1024*1024) throw Error("Arquivo de configuração incompatível.");
  const data=await fs.readFile(file);
  const text=data.toString("utf8");
  if (text.includes("\u0000") || !Buffer.from(text).equals(data)) throw Error("Codificação de arquivo incompatível.");
  return {text,hash:digest(data),...parse(text)};
}
async function atomic(file,body,preflight) {
  await fs.mkdir(path.dirname(file),{recursive:true});
  const tmp=file+"."+randomUUID()+".tmp";
  try {
    await fs.writeFile(tmp,body,{encoding:"utf8",flag:"wx"});
    if (preflight) await preflight();
    await fs.rename(tmp,file);
  } finally {await fs.unlink(tmp).catch(()=>{});}
}
function createConfig({file,dir,running}) {
  const backup=path.join(dir,"fortnite-graphics.json");
  let busy=false;
  async function saved() {
    try {
      const b=JSON.parse(await fs.readFile(backup,"utf8"));
      if (!b?.before || !b?.applied || !Object.keys(b.before).length ||
          Object.keys(b.before).some(k=>!Object.hasOwn(fields,k) || !Object.hasOwn(b.applied,k))) throw Error();
      return b;
    } catch(e) {if(e.code==="ENOENT") return null; throw Error("Backup gráfico inválido. Arquivo preservado.");}
  }
  async function inspect() {
    const c=await readConfig(file);
    const b=await saved();
    return {hash:c.hash,values:c.values,backup:b?.at||null,
      conflicts:b?Object.keys(b.before).filter(k=>!same(k,c.values[k],b.applied[k]) && !same(k,c.values[k],b.before[k])):[]};
  }
  async function change(req) {
    if(busy)throw Error("Aguarde a operação em andamento.");
    busy=true;
    try {
      if (!["apply","restore"].includes(req?.action)) throw Error("Ação inválida.");
      if (await running()) throw Error("Feche o Fortnite para mudar o perfil.");
      const c=await readConfig(file);
      if(c.hash!==req.hash)throw Error("O jogo alterou o arquivo. Atualize os valores antes de continuar.");
      const b=await saved();
      const restore=req.action==="restore";
      if(restore&&!b)throw Error("Não há backup de vídeo.");
      if (b && Object.keys(b.before).some(k=>!same(k,c.values[k],b.applied[k]) && !same(k,c.values[k],b.before[k]))) {
        throw Error("Uma preferência foi alterada fora do painel. O backup e suas escolhas foram preservados.");
      }
      const values=restore?b.before:propose(c.values,req.settings);
      const body=c.render(values);
      if (!restore) {
        if (body===c.text) throw Error("O perfil selecionado já corresponde às configurações.");
        const before={...b?.before};
        for(const k of Object.keys(values)) if(!Object.hasOwn(before,k))before[k]=c.values[k];
        const applied={...b?.applied,...values};
        const next={at:b?.at||Date.now(),before,applied};
        await atomic(backup,JSON.stringify(next));
        await saved();
      }
      let written=false;
      try {
        if(body!==c.text){
          await atomic(file,body,async()=>{
            if(await running() || (await readConfig(file)).hash!==c.hash) throw Error("O Fortnite ou a configuração mudou durante o teste.");
          });
          written=true;
          if((await readConfig(file)).hash!==digest(body))throw Error("O jogo alterou as preferências. Confirme os valores novamente.");
        }
      } catch (e) {
        if (!written && !restore) {
          if(b) await atomic(backup,JSON.stringify(b));
          else await fs.unlink(backup);
        }
        throw e;
      }
      if (restore) await fs.unlink(backup);
      return inspect();
    } finally {busy=false;}
  }
  return {inspect,change};
}
module.exports={validate,parse,propose,presets,atomic,createConfig};
