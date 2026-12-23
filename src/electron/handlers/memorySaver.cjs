const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { getPowerShellPath } = require("./_powershell.cjs");

const catalog = new Map([
  ["widgets", "Widgets do Windows"], ["phoneexperiencehost", "Vincular ao Celular"],
  ["gamebar", "Xbox Game Bar"], ["msteams","Microsoft Teams"], ["ms-teams","Microsoft Teams"],
  ["teams","Microsoft Teams clássico"], ["msedge","Microsoft Edge"], ["chrome","Google Chrome"],
  ["firefox","Firefox"], ["brave","Brave"], ["opera","Opera"], ["discord","Discord"],
  ["spotify","Spotify"], ["steamwebhelper","Interface do Steam"], ["epicgameslauncher","Epic Games"],
  ["slack","Slack"], ["ccxprocess","Adobe Creative Cloud"], ["onedrive","OneDrive"]
]);
const {VOICE} = require("./voiceApps.cjs");
const {backgroundSets} = require("./coreSets.cjs");
const settings = new Map([
  ["startup","ms-settings:startupapps"], ["background","ms-settings:appsfeatures"],
  ["capture","ms-settings:gaming-gamedvr"], ["taskbar","ms-settings:taskbar"],
  ["signin","ms-settings:signinoptions"]
]);

// Não exibe processos de outra sessão nem envia linhas de comando à interface.
function groupsFromCsv(csv, ownPid) {
  const rows = [];
  for (const line of csv.split(/\r?\n/)) {
    const match = /^"([^"]+)","(\d+)","[^"]*","(\d+)","([^"]+)"\s*$/.exec(line);
    if (!match) continue;
    rows.push({name:match[1].replace(/\.exe$/i,""), pid:Number(match[2]),
      session:match[3], bytes:Number(match[4].replace(/\D/g,"")) * 1024});
  }
  const session = rows.find(p=>p.pid===ownPid)?.session;
  if (!session) throw Error("Sessão indisponível.");
  const groups = new Map();
  for (const p of rows) {
    if (p.session !== session || !p.bytes || p.name.toLowerCase()==="tasklist") continue;
    const key = p.name.toLowerCase();
    const item = groups.get(key) || {key, name:p.name, count:0, bytes:0, pids:[]};
    item.count++;
    item.bytes+=p.bytes;
    item.pids.push(p.pid);
    groups.set(key,item);
  }
  return [...groups.values()].sort((a,b)=>b.bytes-a.bytes);
}

async function listProcesses() {
  const exe=path.join(process.env.SystemRoot || "C:\\Windows","System32","tasklist.exe");
  const {stdout}=await promisify(execFile)(exe,["/FO","CSV","/NH"],
    {windowsHide:true,timeout:12000, maxBuffer:4*1024*1024});
  return groupsFromCsv(stdout,process.pid);
}

function nativeCall(script,mode,rows) {
  return new Promise((resolve,reject)=>{
    const child=execFile(getPowerShellPath(),["-NoProfile","-NonInteractive","-File",script,mode],
      {windowsHide:true, timeout:20000, encoding:"utf8"}, (error,stdout)=>{
        if (error) return reject(Error("O Windows não permitiu consultar ou mudar a prioridade. Confira o estado antes de repetir."));
        try {
          const items=JSON.parse(stdout.trim());
          if (!Array.isArray(items)) throw Error();
          resolve(items);
        } catch {reject(Error("Não foi possível confirmar a prioridade dos processos."));}
      });
    child.stdin.on("error",()=>{});
    child.stdin.end(JSON.stringify(rows));
  });
}

function valid(row) {
  if (row?.sets!=null && !(Array.isArray(row.sets) && row.sets.length<=1024 && row.sets.every(n=>Number.isInteger(n) && n>=0 && n<=0xffffffff))) return false;
  if (row?.eff && ![row.cls,row.ctl,row.eco].every(n=>Number.isInteger(n) && n>=0 && n<=0xffffffff)) return false;
  return catalog.has(row?.key) && Number.isSafeInteger(row.pid) && row.pid>0 &&
    typeof row.started==="string" && /^\d{15,20}$/.test(row.started) && [4,5].includes(row.original);
}
const same=(a,b)=>a.pid===b.pid && a.started===b.started && a.key===b.key;
function createSaver({list,call,file}) {
  let busy=false,sets=null;
  // Sem leitura dos núcleos, o restante do Modo Partida segue normalmente.
  const background=async()=>sets ||= backgroundSets(await call("topology",[]).catch(()=>[]));
  function read() {
    if (!fs.existsSync(file)) return [];
    const rows=JSON.parse(fs.readFileSync(file,"utf8"));
    if (!Array.isArray(rows) || !rows.every(valid)) throw Error("Cópia de prioridades inválida.");
    return rows;
  }
  function save(rows) {
    if (!rows.every(valid)) throw Error("Processos inválidos.");
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file+".tmp",JSON.stringify(rows));
    fs.renameSync(file+".tmp",file);
  }

  async function snapshot() {
    const groups=await list();
    const saved=read();
    const candidates=groups.filter(g=>catalog.has(g.key)).map(g=>({
      key:g.key, label:catalog.get(g.key), bytes:g.bytes, count:g.count,
      managed:saved.filter(s=>s.origin!=="boost" && s.key===g.key && g.pids.includes(s.pid)).length,
      boosted:saved.filter(s=>s.origin==="boost" && s.key===g.key && g.pids.includes(s.pid)).length
    }));
    return {ok:true, apps:groups.slice(0,10).map(({name,bytes,count})=>({name,bytes,count})),
      candidates, managed:candidates.reduce((n,c)=>n+c.managed,0)};
  }

  async function change(action,keys,origin="manual",snapshot=null,efficiency=false,cores=false) {
    if (busy) throw Error("Uma operação de memória está em andamento.");
    if (!["apply","undo"].includes(action) || !Array.isArray(keys) || !keys.length ||
        !keys.every(k=>catalog.has(k))) throw Error("Selecione apenas os aplicativos disponíveis.");
    busy=true;
    try {
      const groups=snapshot || await list();
      const live=row=>groups.some(g=>g.key===row.key && g.pids.includes(row.pid));
      const prior=read().filter(live);
      const auto=origin==="boost";
      const chosen=groups.filter(g=>keys.includes(g.key)).flatMap(g=>g.pids.map(pid=>({pid,key:g.key})));
      const undo=action==="undo";
      const requested=undo ? prior.filter(s=>keys.includes(s.key) && (s.origin==="boost")===auto)
        : chosen.filter(p=>!prior.some(s=>s.pid===p.pid && (s.origin==="boost")!==auto));
      if (auto && !requested.length) {
        save(prior);
        return {ok:true,changed:0,skipped:0,pending:0};
      }
      if (!requested.length) throw Error("Os processos selecionados já saíram. Atualize a lista.");
      const inspected=undo ? requested : await call("inspect",requested);
      const away=auto && !undo && cores ? await background() : [];
      const pending=inspected.filter(r=>valid(r) && requested.some(p=>p.key===r.key && p.pid===r.pid))
        .map(r=>auto && !undo ? {...r,origin:"boost",eff:efficiency && !VOICE.has(r.key),sets:VOICE.has(r.key)?[]:away} : r);
      if (!pending.length) return {ok:true, changed:0, skipped:requested.length};
      const keep=prior.filter(p=>!pending.some(r=>r.pid===p.pid));
      // Salva o valor original antes de qualquer alteração, inclusive se o painel fechar.
      if (!undo) save([...keep,...pending]);
      const results=await call(action,pending);
      let changed=0;
      const remaining=pending.filter(r=>{
        const result=results.find(a=>same(a,r));
        if (result?.state==="changed") changed++;
        if (["gone","restored"].includes(result?.state) || (!undo && result?.state==="skipped")) return false;
        return !undo || result?.state!=="changed";
      });
      save([...keep,...remaining]);
      return {ok:true, changed, skipped:requested.length-changed, pending:undo ? remaining.length : 0};
    } finally { busy=false; }
  }
  return {snapshot,change,automated:()=>read().filter(r=>r.origin==="boost")};
}

// Pede para o app fechar, como o X da janela. Nunca força: trabalho não salvo continua protegido.
async function closeApp(key,{list=listProcesses,wait=3000,ask}={}) {
  if (!catalog.has(key)) throw Error("Escolha um aplicativo da lista.");
  const find=async()=>(await list()).find(g=>g.key===key);
  const group=await find();
  if (!group) return {ok:true,closed:true,freed:0};
  const request=ask || (pids=>promisify(execFile)(
    path.join(process.env.SystemRoot || "C:\\Windows","System32","taskkill.exe"),
    pids.flatMap(pid=>["/PID",String(pid)]),{windowsHide:true,timeout:10000}));
  // O taskkill devolve erro quando parte dos processos não tem janela. O resultado vem da nova leitura.
  await request(group.pids).catch(()=>{});
  await new Promise(r=>setTimeout(r,wait));
  const left=await find();
  return {ok:true,closed:!left,freed:Math.max(0,group.bytes-(left?.bytes||0))};
}

function registerSaver(ipcMain,getScriptPath) {
  let saver, reading;
  function get() {
    if (!saver) saver=createSaver({list:listProcesses,
      file:path.join(require("electron").app.getPath("userData"),"memory-priorities.json"),
      call:(mode,rows)=>nativeCall(getScriptPath("memory-priority.ps1"),mode,rows)});
    return saver;
  }
  require("./gameBoost.cjs").register(ipcMain,get,listProcesses,catalog);
  ipcMain.handle("memory:top-apps",async()=>{
    if (!reading) reading=get().snapshot().catch(()=>({ok:false})).finally(()=>{reading=null;});
    return reading;
  });
  ipcMain.handle("memory:priorities",async(_, data)=>{
    try { return await get().change(data?.action,data?.keys); }
    catch(error) { return {ok:false,error:error.message}; }
  });
  ipcMain.handle("memory:close-app",async(_, key)=>{
    try { return await closeApp(key); }
    catch(error) { return {ok:false,error:error.message}; }
  });
  ipcMain.handle("memory:settings",async(_, id)=>{
    if (!settings.has(id)) return {ok:false};
    await require("electron").shell.openExternal(settings.get(id));
    return {ok:true};
  });
}
module.exports={registerSaver,groupsFromCsv,listProcesses,nativeCall,createSaver,closeApp};
