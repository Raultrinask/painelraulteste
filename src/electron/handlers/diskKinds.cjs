const {execFile}=require("node:child_process");
const {getPowerShellPath}=require("./_powershell.cjs");

// Códigos STORAGE_BUS_TYPE do Windows. O 0 (desconhecido) fica de fora de propósito.
const BUS={1:"SCSI",2:"ATAPI",3:"ATA",4:"FireWire",6:"Fibre Channel",7:"USB",8:"RAID",9:"iSCSI",10:"SAS",11:"SATA",17:"NVMe",18:"SCM",19:"UFS"};
const WHOLE={12:"Cartão SD",13:"eMMC",14:"Disco virtual",15:"Disco virtual",16:"Espaços de Armazenamento"};
const NO_MEDIA="O Windows não informa se é HDD ou SSD.";

function mediaOf({bus,seek,trim,media}) {
  if (media===3) return "HDD";
  if (media===4 || seek===false || bus===17) return "SSD";
  // Em USB, e em disco que aceita TRIM, "tem tempo de busca" também é a resposta de quem não informou o giro.
  if (seek===true && bus!==7 && !trim) return "HDD";
  return "";
}

// Só afirma o que o Windows confirmou.
function describeDisk(raw) {
  const done=(label,note="")=>({...raw,label,note});
  if (WHOLE[raw.bus]) return done(WHOLE[raw.bus]);
  if (raw.bus===7 && raw.removable) return done("USB removível");
  if (!raw.bus) return done("Não identificado","O Windows não informou o tipo desta unidade.");
  const media=mediaOf(raw);
  return done([media,BUS[raw.bus]].filter(Boolean).join(" ") || "Não identificado",media ? "" : NO_MEDIA);
}

function parseDisks(stdout) {
  for (const line of String(stdout||"").trim().split(/\r?\n/).reverse()) {
    try {
      const result=JSON.parse(line);
      if (result?.ok && Array.isArray(result.drives)) return result.drives;
    } catch { /* linha cortada pelo limite de tempo */ }
  }
  return null;
}

function readKinds() {
  const {getScriptPath}=require("./_runner.cjs");
  return new Promise(resolve=>{
    execFile(getPowerShellPath(),["-NoProfile","-NonInteractive","-ExecutionPolicy","Bypass","-File",getScriptPath("disk-kinds.ps1")],
      {windowsHide:true,timeout:12000,encoding:"utf8"},(_error,stdout)=>resolve(stdout));
  });
}

function registerDiskKinds(ipcMain,read=readKinds) {
  ipcMain.handle("disk:kinds",async()=>{
    const drives=parseDisks(await read());
    return drives ? {ok:true,drives:drives.map(describeDisk)} : {ok:false,error:"O Windows não informou o tipo dos discos."};
  });
}

module.exports={describeDisk,parseDisks,registerDiskKinds};
