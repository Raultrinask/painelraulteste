const test=require("node:test");
const assert=require("node:assert/strict");
const os=require("node:os"),path=require("node:path"),fs=require("node:fs/promises");
const {createDiscovery,resolveInstall}=require("../src/electron/handlers/gameDiscovery.cjs");
async function fixture(t){
  // Canonicalize only the trusted test fixture root (Windows TEMP may use 8.3 aliases).
  const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),"discovery-")));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const drives=["diskA","diskB"].map(d=>path.join(root,d));
  const add=async(...parts)=>{
    const file=path.join(...parts);
    await fs.mkdir(path.dirname(file),{recursive:true});
    const header=Buffer.alloc(128);
    header.writeUInt16LE(0x5a4d);header.writeUInt32LE(64,60);header.writeUInt32LE(0x4550,64);header.writeUInt16LE(2,86);
    await fs.writeFile(file,header);
    return file;
  };
  const options={folder:path.join(root,"cache"),env:{APPDATA:path.join(root,"roaming")},inventory:async()=>({drives,hints:[]})};
  return {drives,add,options};
}
test("busca normal, cache e atualização em segundo disco sem arquivos falsos",async t=>{
  const {drives:[a,b],options,add}=await fixture(t);
  const exe=await add(b,"Riot Games","VALORANT","live","VALORANT-Win64-Shipping.exe");
  await fs.writeFile(await add(a,"Fortnite","FortniteClient-Win64-Shipping.exe"),"fake");
  const discovery=createDiscovery(options);
  const first=await discovery.run(null);
  assert.equal(first.ok,true);
  assert.deepEqual(first.installations.map(i=>i.gameId),["valorant"]);
  const id=first.installations[0].installId;
  assert.equal(resolveInstall("valorant",id),exe);
  assert.equal(resolveInstall("cs2",id),null);
  await fs.unlink(exe);
  assert.equal(resolveInstall("valorant",id),null);
  assert.deepEqual((await discovery.run(null)).installations,[]);
});
test("busca profunda cancelável, seleção manual e Java compartilhado",async t=>{
  const {drives:[a,b],options,add}=await fixture(t);
  const custom=await add(a,"pessoal","Outro.exe");
  await add(b,"local","jogos","cs2.exe");
  await add(b,"local","javaw.exe");
  const service=createDiscovery({...options,pick:async()=>custom});
  const sender={send:()=>service.cancel(sender)};
  assert.ok((await service.run(sender,{deep:true})).cancelled);
  const result=await service.run(null,{deep:true});
  assert.deepEqual(result.installations.map(g=>g.gameId),["cs2"]);
  const manual=await service.run(null,{},true);
  assert.equal(manual.installations.length,2);
  const row=manual.installations.find(i=>i.source==="Manual");
  assert.ok(row.gameId.startsWith("custom-"));
  assert.equal(resolveInstall(row.gameId,row.installId),null);
});

test("busca rejeita executável através de junction ou symlink",async t=>{
  const {drives:[a,b],options,add}=await fixture(t);
  await add(b,"Riot Games","VALORANT","live","VALORANT-Win64-Shipping.exe");
  await fs.mkdir(a,{recursive:true});
  await fs.symlink(path.join(b,"Riot Games"),path.join(a,"Riot Games"),process.platform==="win32"?"junction":"dir");
  const service=createDiscovery({...options,inventory:async()=>({drives:[a],hints:[]})});
  const result=await service.run(null,{deep:true});
  assert.equal(result.ok,true);
  assert.deepEqual(result.installations,[]);
});
