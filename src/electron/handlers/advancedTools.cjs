const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");

// Nomes que ajudam a achar o driver certo. Os demais aparecem pelo arquivo.
const DRIVERS=[[/^nvlddmkm/,"Placa de vídeo NVIDIA","Atualize o driver da placa de vídeo ou volte para a versão anterior."],
  [/^(amdkmd|atikm)/,"Placa de vídeo AMD","Atualize o driver da placa de vídeo ou volte para a versão anterior."],
  [/^(igdkmd|igfx)/,"Vídeo Intel","Atualize o driver de vídeo da Intel."],
  [/^nvhda/,"Áudio HDMI da NVIDIA","Se não usa o som do monitor, desative esse áudio no Gerenciador de Dispositivos."],
  [/^(rtkvhd|hdaudbus|portcls)/,"Áudio da placa-mãe","Atualize o driver de áudio no site da fabricante da placa-mãe."],
  [/^(rt\d|rtwlan|e1|e2|netw|bcm|killer|mtkwl|qca|athw)/,"Placa de rede ou Wi-Fi","Atualize o driver de rede no site da fabricante."],
  [/^(ndis|tcpip|netio|afd|fwpk)/,"Rede do Windows","Atualize o driver da placa de rede e pare downloads durante o jogo."],
  [/^(storport|stornvme|storahci|iastor|disk)/,"Disco","Atualize o driver de armazenamento e confira a saúde do disco."],
  [/^(usbxhci|usbhub|usbport)/,"Portas USB","Teste sem hubs e troque o mouse ou o headset de porta."],
  [/^acpi/,"Energia da placa-mãe","Atualize a BIOS e o driver de chipset."],
  [/^dxgkrnl/,"Gráficos do Windows","Atualize o driver da placa de vídeo."],
  [/^wdf01000/,"Base de drivers do Windows","Algum dispositivo USB, de áudio ou RGB usa essa base. Teste desconectar os que não usa."],
  [/^(ntoskrnl|hal|intelppm|amdppm|processr)/,"Núcleo do Windows",""]];
function driverReport({drivers,seconds}) {
  if (!drivers.length) throw Error("O Windows não registrou nada. Tente de novo.");
  const rows=[...drivers].sort((a,b)=>b.maxUs-a.maxUs).map(d=>{
    const known=DRIVERS.find(([rule])=>rule.test(d.driver));
    return {...d,name:known?.[1]||d.driver,fix:known?known[2]:"Procure o programa ou aparelho dono deste arquivo e atualize."};
  });
  // Uma espera isolada acontece em todo PC. Repetida e acima de 1 ms, já pode virar engasgo.
  const guilty=rows.filter(d=>d.over1000>=2 && d.fix);
  return {ok:true,seconds,rows:rows.slice(0,6),guilty:guilty.slice(0,3),level:guilty.length?"warn":"ok"};
}

const eligible=d=>d.active==="line" && (d.support&6)!==0 && d.value!==1;
function createMsi({file,script,restorePoint,isAdmin}) {
  const saved=()=>{
    if (!fs.existsSync(file)) return {};
    const data=JSON.parse(fs.readFileSync(file,"utf8"));
    if (!data || Array.isArray(data) || Object.values(data).some(v=>v!==null && !Number.isInteger(v))) throw Error("Cópia do modo MSI inválida. Nada foi alterado.");
    return data;
  };
  const save=data=>{
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file+".tmp",JSON.stringify(data));
    fs.renameSync(file+".tmp",file);
  };
  async function list() {
    const old=saved();
    const {devices}=await script("msi-mode.ps1",["-Mode","inspect"],60000);
    return {ok:true,devices:devices.map(d=>({...d,eligible:eligible(d) && !(d.id in old),changed:d.id in old}))};
  }
  async function change({id,action,confirmed}) {
    if (confirmed!==true || !["on","restore"].includes(action)) throw Error("Confirme a mudança antes de continuar.");
    if (!(await isAdmin())) throw Error("Abra o painel como administrador.");
    const old=saved();
    if (action==="restore") {
      if (!(id in old)) throw Error("Não há cópia deste dispositivo.");
      await script("msi-mode.ps1",["-Mode","restore","-Id",id,...(old[id]===null?[]:["-Previous",String(old[id])])],30000);
      delete old[id];
      save(old);
      return {ok:true};
    }
    const device=(await list()).devices.find(d=>d.id===id);
    if (!device?.eligible) throw Error("Este dispositivo não precisa ou não aceita a mudança.");
    const point=await restorePoint("Antes do modo MSI");
    if (!point?.available) throw Error("O ponto de restauração não foi criado e nada mudou. "+(point?.message||""));
    save({...old,[id]:device.value??null});
    await script("msi-mode.ps1",["-Mode","on","-Id",id],30000);
    return {ok:true};
  }
  return {list,change};
}

// Guarda a preferência anterior uma única vez, para voltar mesmo depois de reiniciar.
function createHags({file,script,isAdmin}) {
  const read=()=>script("gpu-scheduling.ps1",[],20000);
  async function set(action) {
    if (action==="keep") { fs.rmSync(file,{force:true}); return {ok:true}; }
    if (!["apply","revert"].includes(action)) throw Error("Ação inválida.");
    if (!(await isAdmin())) throw Error("Abra o painel como administrador.");
    if (action==="revert") {
      if (!fs.existsSync(file)) throw Error("Não há teste do HAGS para desfazer.");
      const {value}=JSON.parse(fs.readFileSync(file,"utf8"));
      if (![null,1,2].includes(value)) throw Error("Cópia do HAGS inválida. Use os ajustes gráficos do Windows.");
      const res=await script("gpu-scheduling.ps1",["-Mode","set",...(value?["-Value",String(value)]:[])],20000);
      fs.rmSync(file,{force:true});
      return res;
    }
    const now=await read();
    if (!now.supported) throw Error("O driver da sua placa não aceita HAGS.");
    if (!fs.existsSync(file)) {
      fs.mkdirSync(path.dirname(file),{recursive:true});
      fs.writeFileSync(file,JSON.stringify({value:now.preference??null}));
    }
    return script("gpu-scheduling.ps1",["-Mode","set","-Value",now.enabled?"1":"2"],20000);
  }
  return {read,set};
}

function registerAdvancedTools(ipcMain) {
  const script=async(name,args,timeoutMs)=>{
    const {runPowerShell}=require("./_runner.cjs");
    const res=await runPowerShell(name,args,{timeoutMs}).promise;
    let data;
    try { data=JSON.parse(res.stdout.trim().split(/\r?\n/).pop()); } catch { throw Error("O Windows não respondeu à leitura."); }
    if (!data.ok) throw Error(data.error);
    return data;
  };
  let tools;
  const get=()=>{
    if (tools) return tools;
    const {checkIsAdmin}=require("./_runner.cjs");
    const dir=require("electron").app.getPath("userData");
    tools={isAdmin:checkIsAdmin,
      msi:createMsi({file:path.join(dir,"msi-original.json"),script,isAdmin:checkIsAdmin,restorePoint:require("./backupManager.cjs").createSystemRestorePoint}),
      hags:createHags({file:path.join(dir,"hags-original.json"),script,isAdmin:checkIsAdmin})};
    return tools;
  };
  let busy=false;
  const handle=(channel,task,exclusive=false)=>ipcMain.handle(channel,async(_e,data)=>{
    if (exclusive && busy) return {ok:false,error:"Aguarde a operação atual terminar."};
    if (exclusive) busy=true;
    try { return await task(data||{}); }
    catch(e) { return {ok:false,error:e.message}; }
    finally { if (exclusive) busy=false; }
  });
  handle("advanced:driver-latency",async()=>{
    if (!(await get().isAdmin())) throw Error("Abra o painel como administrador para medir os drivers.");
    return driverReport(await script("driver-latency.ps1",["-Seconds","15"],90000));
  },true);
  handle("advanced:msi-list",()=>get().msi.list());
  handle("advanced:msi-change",data=>get().msi.change(data),true);
  // bootAt muda só quando o Windows reinicia de verdade.
  const stamp=res=>({...res,bootAt:Math.round(Date.now()/1000-os.uptime())});
  handle("advanced:hags-status",async()=>stamp(await get().hags.read()));
  handle("advanced:hags-set",async({action})=>stamp(await get().hags.set(action)),true);
}
module.exports={registerAdvancedTools,driverReport,createMsi,createHags,eligible};
