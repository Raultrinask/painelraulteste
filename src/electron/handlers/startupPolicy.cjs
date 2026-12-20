const array=v=>Array.isArray(v)?v:v?[v]:[];
const match=(def,k)=>def.startupPatterns?.some(re=>re.test(k));
function list(definitions,state,entries) {
  return definitions.flatMap(def=>{
    const keys=Object.keys(entries).filter(key=>match(def,key));
    const backup=array(state.backups?.[def.id]?.startup);
    if (!keys.length&&!backup.length) return [];
    const conflict=backup.some(b=>!match(def,b.keyName) || (entries[b.keyName] && entries[b.keyName].value!==b.value));
    return [{id:def.id,name:def.name,enabled:!!keys.length,backup:!!backup.length,conflict}];
  });
}
async function update(def,state,disable,io) {
  const holder=state.backups[def.id] ||= {};
  const existing=array(holder.startup);
  const entries=await io.read();
  const valid=t=>["REG_SZ","REG_EXPAND_SZ"].includes(t);
  const items=Object.entries(entries).filter(([k])=>match(def,k))
    .map(([keyName,e])=>({keyName,value:e.value,type:e.type}));
  if (disable && !items.length) return false;
  if (!disable && !existing.length) return false;
  if(existing.some(i=>!i?.value||!match(def,i.keyName)||!valid(i.type||"REG_SZ")||
    (entries[i.keyName] && entries[i.keyName].value!==i.value))) throw Error("O app mudou a entrada. Revise a inicialização no Windows.");
  if (disable) {
    if(items.some(i=>!valid(i.type)||!i.value))throw Error("Entrada incompatível.");
    holder.startup=[...new Map([...existing,...items].map(i=>[i.keyName,i])).values()];
    await io.save(state);
    for(const i of items) {
      const current=(await io.read())[i.keyName];
      if(!current||current.value!==i.value||!await io.remove(i.keyName))throw Error("Falha ao pausar a inicialização. Backup preservado.");
    }
    const after=await io.read();
    if(items.some(i=>after[i.keyName]))throw Error("O aplicativo recriou a entrada. Confira no Windows.");
  } else {
    for(const i of existing) {
      const current=(await io.read())[i.keyName];
      if(current && current.value!==i.value) throw Error("A inicialização mudou. Backup preservado.");
      if(!current&&!await io.restore(i.keyName,i.value,i.type||"REG_SZ"))throw Error("Falha ao restaurar a inicialização.");
    }
    const after=await io.read();
    if(existing.some(i=>after[i.keyName]?.value!==i.value))throw Error("Restauração não confirmada.");
    delete holder.startup;
  }
  return true;
}
module.exports={list,update};
