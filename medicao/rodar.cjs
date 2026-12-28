const os=require("os"),fs=require("fs"),path=require("path");
const root=path.resolve(process.argv[2]);
process.env.APPDATA=fs.mkdtempSync(path.join(os.tmpdir(),"m-"));
(async()=>{
  const s=require(path.join(root,"src/electron/handlers/systemSecurity.cjs"));
  let t=Date.now(); const d=await s.getFullDiagnostic(true);
  console.log("DIAG",Date.now()-t,"ms",JSON.stringify(d,null,1));
  const b=require(path.join(root,"src/electron/handlers/backupManager.cjs"));
  for (const createRestorePoint of [false,true]) {
    t=Date.now(); const r=await b.createFullBackup({createRestorePoint});
    console.log("BACKUP rp="+createRestorePoint,Date.now()-t,"ms ok="+r.ok,r.error||"",JSON.stringify(r.manifest));
    for (const f of ["services-snapshot.json","network-snapshot.json"]) try{console.log(f,fs.readFileSync(path.join(r.folder,f),"utf8").replace(/\s+/g," "))}catch(e){console.log(f,"ausente")}
  }
  process.exit(0);
})();
