const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const {groupsFromCsv,createSaver}=require("../src/electron/handlers/memorySaver.cjs");

const group={key:"chrome",name:"chrome",pids:[13,14],count:2,bytes:8000};
const row={pid:13,key:"chrome",started:"133445678901234567",original:5};
function setup(t,call) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"ram-qa-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,"saved.json");
  const start=()=>createSaver({list:async()=>[group,{...group,key:"svchost",pids:[20]}],file,call});
  return {start,file};
}

test("tasklist agrupa a sessão certa e reconhece separadores locais",()=>{
  const list=groupsFromCsv([
    '"Painel.exe","1","Console","3","10.000 K"',
    '"CHROME.EXE","2","Console","3","20,000 K"',
    '"chrome.exe","3","Console","3","30 000 K"',
    '"chrome.exe","4","Console","4","40.000 K"'
  ].join("\r\n"),1);
  assert.equal(list[0].bytes,50000*1024);
  assert.deepEqual(list[0].pids,[2,3]);
  assert.throws(()=>groupsFromCsv("",1));
});

test("só o catálogo é aceito, sem processos do sistema ou PID livre",async t=>{
  const {start}=setup(t,()=>assert.fail("Ação inesperada"));
  const saver=start();
  assert.deepEqual((await saver.snapshot()).candidates.map(a=>a.key),["chrome"]);
  for (const keys of [[],[20],["svchost"],["chrome","lsass"],["explorer"],["msmpeng"]])
    await assert.rejects(saver.change("apply",keys));
  await assert.rejects(saver.change("kill",["chrome"]));
});

test("preserva prioridades prévias e desfaz após reiniciar o painel", async t=>{
  const {start,file}=setup(t,async(mode,items)=>{
    if(mode==="inspect")return [row,{...row,pid:14,original:2}];
    assert.deepEqual(items,[row]);
    assert.deepEqual(JSON.parse(fs.readFileSync(file)),items);
    return [{...row,state:"changed"}];
  });
  assert.equal((await start().change("apply",["chrome"])).changed,1);
  assert.equal((await start().snapshot()).managed,1);
  assert.equal((await start().change("undo",["chrome"])).changed,1);
  assert.equal((await start().snapshot()).managed,0);
});

test("falha parcial mantém a cópia até que a restauração seja confirmada",async t=>{
  let step="skipped";
  const {start}=setup(t,async mode=>{
    if (mode==="inspect") return [row];
    if (mode==="apply") throw Error("interrompido");
    return [{...row,state:step}];
  });
  await assert.rejects(start().change("apply",["chrome"]));
  assert.equal((await start().change("undo",["chrome"])).pending,1);
  step="gone";
  const result=await start().change("undo",["chrome"]);
  assert.equal(result.changed,0);
  assert.equal((await start().snapshot()).managed,0);
});

test("não mexe em processos já ajustados, ativos ou indisponíveis",async t=>{
  const {start}=setup(t,async mode=>{
    assert.equal(mode,"inspect");
    return [{...row,original:3},{key:"chrome",pid:14,state:"skipped",original:0}];
  });
  const saver=start();
  const p=saver.change("apply",["chrome"]);
  await assert.rejects(saver.change("apply",["chrome"]),/andamento/);
  assert.equal((await p).changed,0);
  assert.equal((await saver.snapshot()).managed,0);
});

test("PowerShell preserva a lista com vários processos", {skip:process.platform!=="win32"}, async()=>{
  const {nativeCall}=require("../src/electron/handlers/memorySaver.cjs");
  const script=path.resolve(__dirname,"../resources/scripts/memory-priority.ps1");
  const rows=await nativeCall(script,"inspect",[{key:"chrome",pid:1},{key:"widgets",pid:2}]);
  assert.deepEqual(rows.map(r=>r.pid),[1,2]);
  assert.ok(rows.every(r=>r.state==="skipped"));
});
