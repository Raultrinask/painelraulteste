const fs=require("node:fs");
const path=require("node:path");
const GUID=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;

// Troca o plano de energia só durante a partida. O plano de antes fica gravado para voltar mesmo se o painel cair.
function createPowerSession({file,manager,onBattery,dualCcd=()=>false}) {
  let notes=[];
  const pending=()=>fs.existsSync(file);
  async function restore() {
    if (!pending()) return;
    let data=null;
    try { data=JSON.parse(fs.readFileSync(file,"utf8")); } catch { /* tratado abaixo */ }
    if (GUID.test(data?.before)) {
      const plans=await manager.getPlans();
      const active=plans.find(p=>p.active);
      // Se a pessoa escolheu outro plano durante a partida, ou apagou o anterior, a escolha dela é mantida.
      if (active.raul && plans.some(p=>p.guid===data.before)) {
        const result=await manager.setPlan(data.before);
        if (!result.ok) throw Error(result.error);
      }
    }
    fs.rmSync(file,{force:true});
    notes=[];
  }
  async function start({power=false}) {
    notes=[];
    if (!power) return;
    if (dualCcd()) { notes=["Plano de energia mantido: este Ryzen X3D funciona melhor no Equilibrado"]; return; }
    if (onBattery()) { notes=["Plano de energia mantido: notebook na bateria"]; return; }
    if (pending()) await restore();
    const current=(await manager.getPlans()).find(p=>p.active);
    if (current.raul) return;
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file+".tmp",JSON.stringify({before:current.guid}));
    fs.renameSync(file+".tmp",file);
    const result=await manager.activateRaul();
    if (!result.ok) { await restore(); throw Error(result.error); }
    notes=["Plano de desempenho ligado"];
  }
  // Tirou da tomada no meio do jogo: volta ao plano normal para não gastar a bateria.
  async function check() {
    if (!pending() || !onBattery()) return;
    await restore();
    notes=["Plano de energia normal: notebook na bateria"];
  }
  return {start,restore,check,pending,notes:()=>notes};
}

// Junta as partes do Modo Partida. Uma falha não impede as outras.
function combine(parts) {
  const all=async(method,...args)=>{
    const errors=[];
    for (const part of parts) if (part[method]) await part[method](...args).catch(e=>errors.push(e.message));
    if (errors.length) throw Error(errors.join(" "));
  };
  return {
    start:options=>all("start",options), check:()=>all("check"),
    restore:async()=>{
      const errors=[];
      for (const part of parts) if (part.pending()) await part.restore().catch(e=>errors.push(e.message));
      if (errors.length) throw Error(errors.join(" "));
    },
    pending:()=>parts.some(p=>p.pending()),
    notes:()=>parts.flatMap(p=>p.notes())
  };
}
module.exports={createPowerSession,combine};
