const {test}=require("node:test");
const assert=require("node:assert/strict");
const {EventEmitter}=require("node:events");
const path=require("node:path"),fs=require("node:fs"),os=require("node:os");
const {startInterface,explainStartupFailure,startupLog}=require("../src/electron/interfaceLoader.cjs");

function fixture(t,...steps) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"raul-763 # ç "));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  fs.writeFileSync(path.join(root,"index.html"),"test");
  const events=[],windows=[];
  function make(){
    let dead=false;
    const wc=Object.assign(new EventEmitter(),{
      session:{protocol:{handle(){events.push(["protocol"]);}}},
      executeJavaScript:async()=>({preload:true,ui:true}),
    });
    const navigate=async()=>{
      const step=steps.shift();
      if (!step) throw Error("Tentativa excedente");
      if (step==="ok") return;
      if (step==="fail") throw Object.assign(Error(),{code:"ERR_FAILED"});
      if (step==="close") {win.destroy();return;}
      if (step==="timeout") return new Promise(()=>{});
      const gone=()=>wc.emit("render-process-gone",{}, {reason:step==="race"?"launch-failed":step,exitCode:18});
      if (step==="race") {
        setTimeout(gone,10);
        throw Object.assign(Error(),{code:"ERR_FAILED",errno:-2});
      }
      queueMicrotask(gone);
      return new Promise(()=>{});
    };
    const win={webContents:wc,loadFile:navigate,loadURL:navigate,isDestroyed:()=>dead,
      destroy(){dead=true;wc.emit("destroyed");}};
    windows.push(win);
    return win;
  }
  return {win:make(),replaceWindow:make,windows,events,root,retryMs:5,timeoutMs:60,report:(...line)=>events.push(line)};
}
for (const step of ["launch-failed","race","crashed","abnormal-exit"]) {
  test("nova janela após "+step+" sem recarregar o processo inválido",async t=>{
    const c=fixture(t,step,"ok");
    const win=await startInterface(c);
    assert.equal(c.windows.length,2);
    assert.equal(win,c.windows[1]);
    assert(c.win.isDestroyed());
    assert(!win.isDestroyed());
    assert(!c.events.some(([k])=>k==="protocol"));
    assert.equal(c.events.find(([k])=>k==="nova-janela")[2],18);
  });
}
test("falha de processo durante o protocolo alternativo usa nova janela",async t=>{
  const c=fixture(t,"fail","launch-failed","ok");
  assert.equal(await startInterface(c),c.windows[1]);
  assert.equal(c.events.filter(([k])=>k==="protocol").length,1);
});
test("bloqueio persistente termina em duas janelas e mostra o código numérico",async t=>{
  const c=fixture(t,"launch-failed","launch-failed");
  await assert.rejects(startInterface(c),error=>{
    assert.equal(error.reason,"launch-failed");
    assert.equal(error.exitCode,18);
    assert.match(explainStartupFailure(error).detail,/código 18/);
    return true;
  });
  assert.equal(c.windows.length,2);
  assert.equal(c.events.filter(([k])=>k==="processo").length,2);
});
for(const reason of ["integrity-failure","oom","killed","clean-exit"]) {
  test("não repete janela após "+reason,async t=>{
    const c=fixture(t,reason);
    await assert.rejects(startInterface(c),{reason});
    assert.equal(c.windows.length,1);
    assert.equal(c.events.filter(([k])=>k==="protocol").length,0);
  });
}
test("fechamento durante a espera cancela a recuperação",async t=>{
  const c=fixture(t,"launch-failed");
  c.retryMs=90;
  const pending=startInterface(c);
  setTimeout(()=>c.win.destroy(),10);
  assert.equal(await pending,null);
  assert.equal(c.windows.length,1);
});
test("dois carregamentos sem resposta não deixam a janela em espera infinita",async t=>{
  const c=fixture(t,"timeout","timeout");
  await assert.rejects(startInterface(c),{code:"TEMPO_ESGOTADO / TEMPO_ESGOTADO"});
  assert.equal(c.windows.length,1);
});
test("log indisponível não bloqueia a inicialização",async t=>{
  const c=fixture(t,"ok");
  const {report}=startupLog({getPath:()=>path.join(c.root,"index.html"),getVersion:()=>"7.6.3"});
  assert.equal(await startInterface({...c,report}),c.win);
});
test("início normal mantém sandbox e privilégios herdados",()=>{
  const pkg=require("../package.json");
  const main=fs.readFileSync(path.resolve(__dirname,"../src/electron/main.cjs"),"utf8");
  assert.equal(pkg.build.win.requestedExecutionLevel,"asInvoker");
  assert.match(main,/sandbox:\s*true/);
  assert.match(main,/contextIsolation:\s*true/);
  assert.match(main,/nodeIntegration:\s*false/);
  assert.doesNotMatch(main,/no-sandbox|disable-gpu-sandbox|webSecurity:\s*false/);
});
