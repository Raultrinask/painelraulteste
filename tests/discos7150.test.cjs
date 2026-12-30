const {test}=require("node:test");
const assert=require("node:assert/strict");
const {execFileSync}=require("node:child_process");
const fs=require("node:fs"),path=require("node:path");
const {describeDisk,parseDisks,registerDiskKinds}=require("../src/electron/handlers/diskKinds.cjs");
const windows={skip:process.platform!=="win32"};
const label=d=>describeDisk({DeviceID:"X:",...d}).label;

test("tipo e conexão saem como no Gerenciador de Tarefas",()=>{
  assert.equal(label({bus:17,seek:false}),"SSD NVMe");
  assert.equal(label({bus:11,seek:false}),"SSD SATA");
  assert.equal(label({bus:11,seek:true,trim:false}),"HDD SATA");
  assert.equal(label({bus:8,seek:false}),"SSD RAID");
  assert.equal(label({bus:13,seek:false}),"eMMC");
  assert.equal(label({bus:12,removable:true}),"Cartão SD");
  assert.equal(label({bus:15,seek:false}),"Disco virtual");
});
test("USB aparece sempre, e HDD ou SSD só quando o Windows confirma",()=>{
  assert.equal(label({bus:7,seek:null}),"USB");
  assert.equal(label({bus:7,seek:true}),"USB");
  assert.equal(label({bus:7,seek:true,media:3}),"HDD USB");
  assert.equal(label({bus:7,seek:false}),"SSD USB");
  assert.equal(label({bus:7,removable:true,seek:false}),"USB removível");
  assert.match(describeDisk({bus:7,seek:true}).note,/não informa/);
  assert.equal(describeDisk({bus:7,removable:true}).note,"");
});
test("resposta em dúvida não vira HDD nem SSD",()=>{
  assert.equal(label({bus:11,seek:true,trim:true}),"SATA");
  assert.equal(label({bus:11,seek:true,trim:true,media:3}),"HDD SATA");
  assert.equal(label({bus:11,seek:true,trim:true,media:4}),"SSD SATA");
  assert.equal(label({bus:11,seek:null}),"SATA");
  assert.equal(label({bus:17,seek:null}),"SSD NVMe");
  assert.equal(label({bus:null,seek:null}),"Não identificado");
  assert.equal(label({bus:0,seek:true}),"Não identificado");
  assert.equal(label({bus:99,seek:false}),"SSD");
});
test("se a segunda leitura travar, vale a primeira linha já recebida",()=>{
  const first='{"ok":true,"drives":[{"DeviceID":"C:","bus":17,"seek":false}]}';
  assert.equal(parseDisks(first+"\r\n{\"ok\":tr").length,1);
  assert.equal(parseDisks(first+'\n{"ok":true,"drives":[]}').length,0);
  assert.equal(parseDisks("erro qualquer"),null);
});
test("falha na leitura não inventa tipo",async()=>{
  const handlers=new Map();
  registerDiskKinds({handle:(c,f)=>handlers.set(c,f)},async()=>"");
  assert.equal((await handlers.get("disk:kinds")()).ok,false);
});
test("os tipos batem com os do Windows",windows,async()=>{
  const handlers=new Map();
  registerDiskKinds({handle:(c,f)=>handlers.set(c,f)});
  const t=Date.now();
  const res=await handlers.get("disk:kinds")();
  console.log("discos:",JSON.stringify(res),Date.now()-t,"ms");
  assert.equal(res.ok,true);
  const ps=require("../src/electron/handlers/_powershell.cjs").getPowerShellPath();
  const real=JSON.parse(execFileSync(ps,["-NoProfile","-Command",
    "ConvertTo-Json -Compress -InputObject @(Get-Partition | Where-Object DriveLetter | ForEach-Object { $d=Get-Disk -Number $_.DiskNumber; [pscustomobject]@{id=\"$($_.DriveLetter):\";n=$_.DiskNumber;bus=[int]$d.CimInstanceProperties['BusType'].Value;bn=\"$($d.BusType)\"} })"],{encoding:"utf8"}));
  console.log("windows:",JSON.stringify(real));
  assert.ok(real.some(r=>r.id==="C:"));
  for(const r of real){
    const mine=res.drives.find(d=>d.DeviceID===r.id);
    if(!mine)continue;
    assert.equal(mine.disk,r.n);
    assert.equal(mine.bus,r.bus);
  }
  assert.ok(res.drives.find(d=>d.DeviceID==="C:").label!=="Não identificado");
});
test("a aba de discos lê os tipos por um canal próprio",()=>{
  const read=f=>fs.readFileSync(path.resolve(__dirname,"..",f),"utf8");
  assert.match(read("src/electron/preload.cjs"),/"disk:kinds"/);
  assert.match(read("src/electron/handlers/disk.cjs"),/registerDiskKinds\(ipcMain\)/);
  assert.match(read("src/pages/DiskManagement.jsx"),/panelRead\("disk:kinds"/);
});
test("pen drive entra na lista da aba e sem tipo o disco continua aparecendo",async()=>{
  const {withKinds}=await import("../src/lib/diskKinds.mjs");
  const list=[{DeviceID:"C:",SizeGB:10}];
  const kinds=[{DeviceID:"C:",label:"SSD NVMe",removable:false},{DeviceID:"H:",label:"USB removível",removable:true,SizeGB:28.9},{DeviceID:"Z:",label:"SSD",removable:false}];
  assert.deepEqual(withKinds(list,kinds).map(d=>[d.DeviceID,d.kind?.label,d.SizeGB]),[["C:","SSD NVMe",10],["H:","USB removível",28.9]]);
  assert.deepEqual(withKinds(list,null),[{DeviceID:"C:",SizeGB:10,kind:null}]);
});
