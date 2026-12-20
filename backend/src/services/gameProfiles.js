const {randomUUID}=require("node:crypto");
function profileSettings(s) {
  return s && Number.isInteger(s.resolution) && s.resolution>=50 && s.resolution<=100 &&
    ["distance","texture","shadows","effects"].every(k=>Number.isInteger(s[k])&&s[k]>=0&&s[k]<=3) &&
    [true,false,null].includes(s.vsync) && Object.keys(s).length===6;
}
function manageProfiles(db,userId,input) {
  const table=db.data.game_profiles;
  const current=table[userId] || [];
  const list=()=>({ok:true,profiles:(table[userId]||[]).slice().sort((a,b)=>b.at-a.at)});
  if(input?.action==="list")return list();
  const name=typeof input?.name==="string"?input.name.trim():"";
  if(input?.action==="save" && /^[\p{L}\p{N} _.-]{1,40}$/u.test(name) && profileSettings(input.settings)) {
    if(current.some(p=>p.name.toLowerCase()===name.toLowerCase()))return {ok:false,error:"Escolha um nome diferente para este perfil."};
    table[userId]=[...current,{id:randomUUID(),at:Date.now(),name,settings:input.settings}];
  } else if(input?.action==="delete" && current.some(p=>p.id===input.id)){
    table[userId]=current.filter(p=>p.id!==input.id);
  } else return {ok:false,error:"Perfil inválido ou indisponível."};
  try {db.save(true);} catch {table[userId]=current;return {ok:false,error:"Falha ao salvar o perfil na conta."};}
  return list();
}
module.exports={manageProfiles};
