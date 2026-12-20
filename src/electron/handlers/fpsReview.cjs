const fs=require("node:fs");
const path=require("node:path");
const { runPowerShell }=require("./_runner.cjs");
const { getSnapshotDir, TWEAKS }=require("./optimization.cjs");
const { GAMES }=require("./gameProfiles.cjs");
const packageVersion=require("../../../package.json").version;
const names=GAMES.flatMap(g=>g.executables).filter(name=>name!=="javaw.exe");
const fields=["screen","cpu","io","page","gpu"];
function backups(dir) {
  const entries=[];
  for (const t of TWEAKS) {
    const file=path.join(dir,t.id+".snapshot.json");
    if (!fs.existsSync(file)) continue;
    let valid=false;
    try {
      const b=JSON.parse(fs.readFileSync(file,"utf8").replace(/^\uFEFF/,""));
      valid=b.tweak===t.id && (!b.registry || (Array.isArray(b.registry) && b.registry.length>0 &&
        b.registry.every(x=>/^HK(CU|LM):\\.+/i.test(x.path) && typeof x.name==="string" &&
          x.name.length && typeof x.exists==="boolean" && (!x.exists || (x.kind && x.value!=null)))));
    } catch {}
    entries.push({id:t.id,title:t.title,valid:!!valid});
  }
  return entries;
}
function validate({exe,field,action}={}) {
  return names.includes(exe) && fields.includes(field) && ["pause","restore"].includes(action);
}
function registerFpsReview(ipcMain) {
  let locked=false;
  async function exec(mode,dir,exe,field) {
    const result=await runPowerShell("fps-profile.ps1",["-Mode",mode,"-Folder",dir,"-Executables",exe,"-Field",field],
      {timeoutMs:15000}).promise;
    if (!result.ok) throw Error("Leitura de perfis indisponível.");
    return JSON.parse(result.stdout.trim());
  }
  ipcMain.handle("fps:review", async()=>{
    try {
      const dir=getSnapshotDir();
      const data=await exec("read",dir,names.join(","),"screen");
      if(!data.ok) return data;
      const rows=data.rows.map(r=>({...r,game:GAMES.find(g=>g.executables.includes(r.exe))?.name,
        currentGpu:r.field==="gpu" && !r.bare && fs.existsSync(path.join(dir,"gpu-"+GAMES.find(g=>g.executables.includes(r.exe))?.id+".json"))}));
      return {ok:true,rows,version:packageVersion,backups:backups(dir)};
    } catch {return {ok:false,error:"Falha ao ler os perfis. Confira as permissões do painel."};}
  });
  ipcMain.handle("fps:test-change", async(_,input)=>{
    if (locked || !input || !validate(input)) return {ok:false,error:"Seleção inválida ou teste em andamento."};
    locked=true;
    try {
      const dir=getSnapshotDir();
      if (input.action==="pause" && fs.readdirSync(dir).some(n=>/^fps-.+\.exe-(screen|cpu|io|page|gpu)\.json$/i.test(n))) {
        return {ok:false,error:"Reponha o valor do teste anterior antes de iniciar outro."};
      }
      const target=GAMES.find(g=>g.executables.includes(input.exe));
      if (input.action==="pause" && input.field==="gpu" && fs.existsSync(path.join(dir,"gpu-"+target.id+".json"))) {
        return {ok:false,error:"Use Restaurar GPU na aba Jogos."};
      }
      return await exec(input.action,dir,input.exe,input.field);
    } catch { return {ok:false,error:"Alteração não confirmada. Atualize a lista antes de repetir."}; }
    finally {locked=false;}
  });
}
module.exports={registerFpsReview,backups,validate};
