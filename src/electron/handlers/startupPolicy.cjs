const array=v=>Array.isArray(v)?v:v?[v]:[];
const match=(def,k)=>def.startupPatterns?.some(re=>re.test(k));
const valid=t=>["REG_SZ","REG_EXPAND_SZ"].includes(t);
// Entradas do app que abrem alguma coisa. Vazias ou de outro tipo não iniciam nada e ficam como estão.
const active=(def,entries)=>Object.entries(entries).filter(([k,e])=>match(def,k)&&valid(e.type)&&e.value)
  .map(([keyName,e])=>({keyName,value:e.value,type:e.type}));
const saved=(def,state)=>array(state.backups?.[def.id]?.startup)
  .filter(i=>i?.value&&match(def,i.keyName)&&valid(i.type||"REG_SZ"));
function list(definitions,state,entries) {
  return definitions.flatMap(def=>{
    const enabled=active(def,entries).length>0;
    const backup=saved(def,state).length>0;
    return enabled||backup?[{id:def.id,name:def.name,enabled,backup}]:[];
  });
}
async function update(def,state,disable,io) {
  const holder=state.backups[def.id] ||= {};
  const existing=saved(def,state);
  const entries=await io.read();
  if (disable) {
    const items=active(def,entries);
    if (!items.length) return false;
    // O app pode ter se atualizado e regravado a entrada: a cópia mais nova é a que vale.
    holder.startup=[...new Map([...existing,...items].map(i=>[i.keyName,i])).values()];
    await io.save(state);
    for(const i of items)
      if(!await io.remove(i.keyName))throw Error("O Windows não deixou pausar a inicialização. A cópia foi preservada.");
    const after=await io.read();
    if(items.some(i=>after[i.keyName]))throw Error(`O ${def.name} recriou a entrada de inicialização. Feche o programa e tente de novo.`);
  } else {
    if (!existing.length) return false;
    // Se o app já recriou a entrada, ela é mais atual que a cópia e fica como está.
    const missing=existing.filter(i=>!entries[i.keyName]);
    for(const i of missing)
      if(!await io.restore(i.keyName,i.value,i.type||"REG_SZ"))throw Error("Falha ao restaurar a inicialização. A cópia foi preservada.");
    const after=missing.length?await io.read():entries;
    if(missing.some(i=>after[i.keyName]?.value!==i.value))throw Error("O Windows não confirmou a restauração. A cópia foi preservada.");
    delete holder.startup;
  }
  return true;
}
module.exports={list,update,active,saved};
