const fs=require("node:fs/promises");
const path=require("node:path");
const {createHash}=require("node:crypto");
const {atomic}=require("./fortniteSettings.cjs");
const modes=["extreme","competitive","balanced"];
const hash=text=>createHash("sha256").update(text).digest("hex");
const unsupported=()=>Error("Formato não reconhecido. Use as instruções do jogo.");
const same=(a,b)=>String(a).toLowerCase()===String(b).toLowerCase();
function parseGraphics(text,def){
  if(!def || !def.rows[0][0] || /[\0\uFFFD]/.test(text))throw unsupported();
  const lines=text.split(/(\r?\n)/), values={}, indexes={};
  let active=!def.section,sections=0;
  const keys=new Set(def.rows.map(r=>r[0]));
  for(let i=0;i<lines.length;i+=2){
    const line=lines[i],clean=line.replace(/^\uFEFF/,"").trim();
    let hit;
    if(def.format==="kv"){
      if(clean.toLowerCase()==='"'+def.section.toLowerCase()+'"'){sections++;active=true;continue;}
      if(clean==="}")active=false;
      hit=line.match(/^(\s*"([^"]+)"\s+")([^"]+)("\s*)$/);
    }else if(def.format==="xml"){
      if(clean==="<graphics>"){sections++;active=true;continue;}
      if(clean==="</graphics>")active=false;
      hit=line.match(/^(\s*<(\w+)\s+value=")(\d+)("\s*\/>\s*)$/);
    }else if(def.format==="options"){
      hit=line.match(/^(\s*(\w+):)(\S+)(\s*)$/);
    }else{
      if(clean.startsWith("[")){
        active=clean==="["+def.section+"]";
        if(active)sections++;
        continue;
      }
      hit=line.match(/^(\s*([\w.]+)\s*=\s*)(\S+)(\s*)$/);
    }
    if(!active||!hit||!keys.has(hit[2]))continue;
    const [,prefix,key,value,suffix]=hit;
    if(Object.hasOwn(values,key)||! /^(?:true|false|\d{1,3}(?:\.\d{1,8})?)$/i.test(value))throw unsupported();
    values[key]=value;
    indexes[key]={i,prefix,suffix};
  }
  if((def.section&&sections!==1)||Object.keys(values).length!==keys.size)throw unsupported();
  for(const [key,,choices,labels] of def.rows){
    const val=values[key];
    if(key==="renderDistance"){
      if(!Number.isInteger(Number(val))||+val<2||+val>128)throw unsupported();
    }else if(labels && !Object.keys(labels).some(x=>same(x,val)))throw unsupported();
  }
  return {values,render(next){
    const copy=lines.slice();
    for(const [key,value] of Object.entries(next)){
      const {i,prefix,suffix}=indexes[key];
      copy[i]=prefix+value+suffix;
    }
    return copy.join("");
  }};
}
function preview(def,values={}){
  return def.rows.map(([key,title,choices,labels])=>{
    const show=v=>labels?.[Object.keys(labels||{}).find(k=>same(k,v))]??v;
    return {title,now:values[key]!=null?show(values[key]):null,choices:choices.map(show)};
  });
}
async function read(file,def){
  const stat=await fs.lstat(file);
  if(!stat.isFile()||stat.size>2097152||stat.nlink>1||
    path.resolve(await fs.realpath(file)).toLowerCase()!==path.resolve(file).toLowerCase())throw unsupported();
  const text=await fs.readFile(file,"utf8");
  return {hash:hash(text),...parseGraphics(text,def)};
}
function editor({dir,file,def,id,running}){
  const token=hash(id+"|"+path.resolve(file).toLowerCase());
  const bak=path.join(dir,token+".json");
  async function state(){
    const c=await read(file,def);
    const raw=await fs.readFile(bak,"utf8").catch(e=>{if(e.code!=="ENOENT")throw e;});
    const b=raw?JSON.parse(raw):null;
    if(b){
      if(b.token!==token || !b.before || !b.applied || Object.keys(b.before).length!==Object.keys(c.values).length ||
         !def.rows.every(([k,,choices])=>Object.hasOwn(b.before,k)&&typeof b.before[k]==="string" &&
           /^(?:true|false|\d{1,3}(?:\.\d{1,8})?)$/i.test(b.before[k]) && choices.includes(b.applied[k])))throw Error("Backup inválido. Arquivo preservado.");
      parseGraphics(c.render(b.before),def);
    }
    const conflict=!!b&&Object.keys(c.values).some(k=>!same(c.values[k],b.applied[k])&&!same(c.values[k],b.before[k]));
    return {c,b,conflict};
  }
  async function inspect(){
    const {c,b,conflict}=await state();
    return {hash:c.hash,backup:!!b,conflict,rows:preview(def,c.values)};
  }
  async function change(req){
    const index=modes.indexOf(req.preset),restore=req.action==="restore";
    if(req.confirmed!==true||(!restore&&(req.action!=="apply"||index<0)))throw Error("Confirme a operação.");
    const {c,b,conflict}=await state();
    if(conflict||req.hash!==c.hash)throw Error("Configuração alterada fora do painel. Confira os valores novamente.");
    if(restore&&!b)throw Error("Backup indisponível.");
    const next=restore?b.before:Object.fromEntries(def.rows.map(([k,,choices])=>[k,choices[index]]));
    const body=c.render(next);
    parseGraphics(body,def);
    if(!restore && hash(body)===c.hash)throw Error("O perfil já corresponde aos valores atuais.");
    async function verify(){
      if(await running())throw Error("Feche o jogo antes de continuar.");
      if((await read(file,def)).hash!==c.hash)throw Error("Arquivo alterado. Atualize a leitura.");
    }
    await verify();
    if(!restore){
      await atomic(bak,JSON.stringify({token,before:b?.before||c.values,applied:next}));
    }
    let written=false;
    try{
      if(!restore)await state();
      await atomic(file,body,verify);
      written=true;
      if((await read(file,def)).hash!==hash(body))throw Error("Confira os valores. O arquivo mudou após a gravação.");
    }catch(e){
      if(!written&&!restore){
        if(b)await atomic(bak,JSON.stringify(b));else await fs.unlink(bak);
      }
      throw e;
    }
    if(restore)await fs.unlink(bak);
    return inspect();
  }
  return {inspect,change};
}
module.exports={editor,parseGraphics,preview,hash};
