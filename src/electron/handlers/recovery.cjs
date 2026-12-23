const fs = require("node:fs/promises");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { TWEAKS, executeTweaks } = require("./optimization.cjs");
const { runPowerShell } = require("./_runner.cjs");
const { listBackups } = require("./backupManager.cjs");
const { version } = require("../../../package.json");

const catalog = new Map(TWEAKS.map(t=>[t.id,t]));
const groups = {
  fps: ["disable_gamebar","disable_gamebar_recording","disable_fse","disable_mpo","dxgi_flip_model","system_profile_games","system_profile_responsiveness"],
  visual: ["disable_animations","disable_transparency","visualfx_performance","enable_taskbar_end_task"],
  privacidade: ["disable_telemetry","disable_advertising_id","disable_suggested_content","disable_bing_websearch","disable_lockscreen_ads","disable_office_telemetry","disable_start_recommendations"],
  entrada: ["optimize_keyboard_response","disable_mouse_acceleration","disable_sticky_keys"],
  rede: ["disable_nagle","disable_nic_interrupt_moderation","disable_nic_eee","disable_wu_p2p"],
};
const groupOf = id => Object.keys(groups).find(group=>groups[group].includes(id)) || "sistema";

const { expected, validSnapshot } = require("./tweakSnapshots.cjs");
function stamp(raw) {return createHash("sha256").update(raw).digest("hex");}
function date(value) {
  if (typeof value!=="string") return null;
  const when=Date.parse(value);
  return Number.isFinite(when)?new Date(when).toISOString():null;
}
async function rawFile(file,limit) {
  const info=await fs.lstat(file);
  if (!info.isFile() || info.isSymbolicLink() || info.size>limit) throw Error("Arquivo fora do formato esperado.");
  return (await fs.readFile(file,"utf8")).replace(/^\uFEFF/,"");
}
async function snapshot(dir,id) {
  try {
    const raw=await rawFile(path.join(dir,id+".snapshot.json"),65536);
    const snap=JSON.parse(raw);
    return {backup: validSnapshot(id,snap)?"valid":"invalid",at:date(snap.capturedAt),digest:stamp(raw)};
  } catch(e) {return {backup:e.code==="ENOENT"?"missing":"invalid",at:null};}
}
const events={BACKUP_CREATE:"Criação de backup",BACKUP_DELETE:"Exclusão de backup",BACKUP_RESTORE_ITEM:"Restauração de item",BACKUP_RESTORE_FULL:"Restauração completa"};
function sanitizeLog(source,entry) {
  const at=date(entry?.timestamp || entry?.date);
  if(!at) return null;
  const ok=entry.status===1 || entry.status==="1" || entry.status===true;
  const action=entry.action==="revert"?"Reversão":"Aplicação";
  if (source==="dns") return {at,title:"Configuração de DNS",action:"Rede",group:"rede",ok};
  if (source==="system") return Object.hasOwn(events,entry.type)?{at,title:events[entry.type],action:"Backup",group:"backup",ok}:null;
  if(source==="changes" && ["app_optimization","game_optimization"].includes(entry.type)) {
    return {at,action,group:entry.type==="game_optimization"?"fps":"sistema",title:entry.type==="game_optimization"?"Perfil de jogo":"Perfil de aplicativo",ok:true};
  }
  const t=catalog.get(entry.tweakId);
  return t ? {at,title:t.title,group:groupOf(t.id),action,ok:source==="changes" || ok}:null;
}
async function history(root) {
  const logs=[["tweak","optimization-backups/tweaks-audit.jsonl"],["system","optimization-backups/system-audit.jsonl"],["dns","network-backups/dns-audit.jsonl"],["changes","change-log.json"]];
  let incomplete=false;
  const result=[];
  for (const [source,name] of logs) {
    try {
      const raw=await rawFile(path.join(root,name),16*1024**2);
      const data=source==="changes"?JSON.parse(raw):raw.split(/\r?\n/).filter(Boolean);
      for(const item of data) {
        try {
          const e=sanitizeLog(source,source==="changes"?item:JSON.parse(item));
          if(e) result.push(e);
        }catch{incomplete=true;}
      }
    } catch(e) {if(e.code!=="ENOENT") incomplete=true;}
  }
  result.sort((a,b)=>b.at.localeCompare(a.at));
  return {history:result,incomplete};
}
async function status() {
  const output=await runPowerShell("optimization-status.ps1",[],{timeoutMs:45000}).promise;
  if(!output.ok || output.code!==0) return new Map();
  try {
    const parsed=JSON.parse(output.stdout.trim().split(/\r?\n/).at(-1));
    if(!parsed.ok) return new Map();
    return new Map(parsed.checks.map(row=>[row.id,row.status]));
  }catch{return new Map();}
}
function concerns(items) {
  const active=new Set(items.filter(t=>t.state==="applied").map(t=>t.id));
  const messages=[];
  if(active.has("disable_fse") && active.has("dxgi_flip_model")) messages.push("Tela cheia e jogos em janela têm ajustes simultâneos. Teste um por vez antes de atribuir a queda de FPS.");
  if(active.has("disable_nic_interrupt_moderation")) messages.push("A moderação de interrupções de rede está desativada e pode aumentar o uso de CPU. A recuperação de FPS preserva esse ajuste.");
  if(items.some(t=>t.backup==="invalid")) messages.push("Há cópias incompatíveis. A restauração desses itens foi bloqueada.");
  if(items.some(t=>t.backup==="valid" && t.state==="not-applied")) messages.push("Há ajustes que mudaram desde o backup. Os valores atuais serão preservados.");
  return messages;
}

function makeRecovery({root,readStatus=status,execute=executeTweaks,readFull=listBackups}) {
  const fullDir=path.join(root,"backups");
  const dir=path.join(fullDir,"snapshots");
  let busy=false,reading;
  async function scan() {
    const [states,audit,full]=await Promise.all([readStatus(),history(root),readFull(fullDir)]);
    const items=[];
    for(const t of catalog.values()) {
      const raw=states.get(t.id);
      const state=["applied","not-applied"].includes(raw)?raw:"unknown";
      const group=groupOf(t.id);
      const saved=Object.hasOwn(expected,t.id)?await snapshot(dir,t.id):{backup:"manual"};
      if (state!=="applied" && !["valid","invalid"].includes(saved.backup)) continue;
      items.push({id:t.id,group,title:t.title,state,...saved,canRestore:state==="applied" && saved.backup==="valid"});
    }
    return {ok:true,version,at:new Date().toISOString(),unread:!states.size,items,
      backups:full.map(b=>({at:date(b.timestamp),valid:b.integrity?.valid===true})),
      warnings:concerns(items),...audit};
  }
  async function review(){
    if(!reading) reading=scan().finally(()=>{reading=null;});
    return reading;
  }
  async function restore(input) {
    if(busy) throw Error("Já existe uma restauração em andamento.");
    const ids=input?.items;
    const group=input?.group;
    if(input?.confirmed!==true || !Object.hasOwn(groups,group) || !Array.isArray(ids) || !ids.length ||
      ids.length>groups[group].length || !ids.every(i=>i && groups[group].includes(i.id) && Object.hasOwn(expected,i.id) &&
      typeof i.digest==="string" && /^[0-9a-f]{64}$/.test(i.digest)) || new Set(ids.map(i=>i.id)).size!==ids.length) {
      throw Error("Seleção inválida.");
    }
    busy=true;
    try {
      const states=await readStatus();
      const unchanged=async item=>{
        const old=await snapshot(dir,item.id);
        return old.backup==="valid" && old.digest===item.digest && states.get(item.id)==="applied";
      };
      for (const item of ids) if(!await unchanged(item)) return {ok:false,error:"Os ajustes ou backups mudaram. Atualize antes de confirmar."};
      const done=[];
      for (const item of ids) {
        if(!await unchanged(item)) break;
        const response=await execute({ids:[item.id],action:"revert"},"revert");
        if(!response?.ok || response.results?.[0]?.ok!==true) break;
        done.push(item.id);
      }
      const current=await readStatus();
      const confirmed=done.filter(id=>current.get(id)==="not-applied");
      return {ok:confirmed.length===ids.length,confirmed,total:ids.length,
        error:confirmed.length!==ids.length?"Parte da operação não foi confirmada. Confira o histórico, as permissões e o estado dos itens.":undefined};
    } finally {busy=false;}
  }
  return {restore,review};
}
function report(data) {
  return JSON.stringify({
    version,at:data.at,warnings:data.warnings,unread:data.unread,incomplete:data.incomplete,
    backups:data.backups,items:data.items.map(({id,state,group,at,backup})=>({id,state,group,at,backup})),
    history:data.history,
  },null,2);
}
function registerRecovery(ipcMain) {
  const {app,dialog}=require("electron");
  let instance;
  const get=()=>instance || (instance=makeRecovery({root:app.getPath("userData")}));
  const handler=(key,fn)=>ipcMain.handle(key,async(_,arg)=>{
    try {return await fn(arg);}
    catch{return {ok:false,error:"Não foi possível concluir a operação. Atualize a central e verifique as permissões."};}
  });
  handler("recovery:review",()=>get().review());
  handler("recovery:restore",input=>get().restore(input));
  handler("recovery:export",async()=>{
    const data=await get().review();
    const dest=await dialog.showSaveDialog({title:"Salvar relatório de recuperação",defaultPath:"Raul-Relatorio-"+Date.now()+".json",
      filters:[{name:"Relatório JSON",extensions:["json"]}]});
    if(dest.canceled || !dest.filePath) return {ok:false,cancelled:true};
    if(path.extname(dest.filePath).toLowerCase()!==".json") return {ok:false,error:"Escolha um arquivo .json."};
    try {await fs.writeFile(dest.filePath,report(data),{flag:"wx",encoding:"utf8"});}
    catch(e){if(e.code==="EEXIST") return {ok:false,error:"Escolha um nome novo para preservar o arquivo existente."};throw e;}
    return {ok:true};
  });
}
module.exports={registerRecovery,makeRecovery,validSnapshot,concerns,sanitizeLog,report};
