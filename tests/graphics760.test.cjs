const test=require("node:test");
const assert=require("node:assert/strict");
const os=require("node:os"),path=require("node:path"),fs=require("node:fs/promises");
const {editor,parseGraphics,preview}=require("../src/electron/handlers/graphicsEditor.cjs");
const {definitions}=require("../src/electron/handlers/graphicsCatalog.cjs");
const {processorProfile}=require("../src/electron/handlers/processorProfile.cjs");
const {GAMES}=require("../src/electron/handlers/gameProfiles.cjs");

function specimen(def){
  const rows=def.rows.map(([key,,choices])=>{
    const val=choices[1];
    if(def.format==="kv")return '  "'+key+'"   "'+val+'"';
    if(def.format==="xml")return '  <'+key+' value="'+val+'" />';
    return key+(def.format==="options"?":":"=")+val;
  });
  if(def.format==="xml")return ["<graphics>",...rows,"</graphics>"].join("\n");
  if(def.format==="kv")return ['"'+def.section+'"',"{",...rows,"}"].join("\r\n");
  return "\uFEFF"+[...(def.section?["["+def.section+"]"]:[]),...rows,"sensitivity=123","[Other]","DynamicShadows=False",""].join("\r\n");
}
test("todos os jogos dispõem de três presets locais ou guiados",()=>{
  for(const g of GAMES.filter(g=>g.id!=="fortnite")){
    const def=definitions[g.id];
    assert.ok(def?.menu&&def.rows.length,g.id);
    for(const item of preview(def))assert.equal(item.choices.length,3);
    if(def.rows[0][0]){
      const original=specimen(def);
      const read=parseGraphics(original,def);
      assert.equal(read.render(read.values),original);
    }
  }
});
for(const id of ["cs2","valorant","rocketleague","minecraft"]){
  test(id+" mantém arquivo e primeiro backup, detecta conflitos e jogo aberto",async t=>{
    // Keep the test's trusted root canonical without relaxing the production path checks.
    const dir=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),"graphics-")));
    t.after(()=>fs.rm(dir,{recursive:true,force:true}));
    const file=path.join(dir,"game.txt"),def=definitions[id];
    const source=specimen(def);
    await fs.writeFile(file,source);
    let running=true;
    const cfg=editor({dir,file,id,def,running:async()=>running});
    const req={action:"apply",confirmed:true,hash:(await cfg.inspect()).hash,preset:"balanced"};
    await assert.rejects(cfg.change(req),/Feche/);
    running=false;
    await assert.rejects(cfg.change({...req,confirmed:false}));
    let info=await cfg.change(req);
    assert.ok(info.backup);
    await assert.rejects(cfg.change(req),/alterada/);
    if(id==="rocketleague")assert.match(await fs.readFile(file,"utf8"),/\[Other\]\r\nDynamicShadows=False/);
    info=await cfg.change({...req,hash:info.hash,preset:"extreme"});
    const newContent=await fs.readFile(file,"utf8");
    await fs.writeFile(file,newContent+"\r\n");
    await assert.rejects(cfg.change({...req,action:"restore",hash:info.hash}));
    await fs.writeFile(file,newContent);
    const restored=await cfg.change({...req,action:"restore",hash:info.hash});
    assert.equal(restored.backup,false);
    assert.equal(await fs.readFile(file,"utf8"),source);
    assert.throws(()=>parseGraphics(source+"\n"+source,def));
  });
}
test("avisos de Game Bar somente para Ryzen de dois CCDs identificados",()=>{
  for(const cpu of ["","Intel i7","AMD Ryzen 7 5700X3D","AMD Ryzen 7 7800X3D","AMD Ryzen 9 9950X"])assert.equal(processorProfile(cpu).gameBarWarning,null);
  for(const sku of [7900,7950,9900,9950])assert.ok(processorProfile("AMD Ryzen 9 "+sku+"X3D").gameBarWarning);
});

test("editor rejects configuration through a junction or symlink",async t=>{
  const dir=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),"graphics-link-")));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const target=path.join(dir,"target");
  await fs.mkdir(target);
  const def=definitions.cs2;
  const file=path.join(target,"game.txt"),source=specimen(def);
  await fs.writeFile(file,source);
  const link=path.join(dir,"alias");
  await fs.symlink(target,link,process.platform==="win32"?"junction":"dir");
  const cfg=editor({dir,file:path.join(link,"game.txt"),id:"cs2",def,running:async()=>false});
  await assert.rejects(cfg.inspect(),/Formato não reconhecido/);
  assert.equal(await fs.readFile(file,"utf8"),source);
});
