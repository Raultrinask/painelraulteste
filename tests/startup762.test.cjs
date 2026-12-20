const {test}=require("node:test");
const assert=require("node:assert/strict");
const {EventEmitter}=require("node:events");
const fs=require("node:fs"), path=require("node:path"), os=require("node:os");
const {pathToFileURL}=require("node:url");
const {loadInterface,serveUi,allowedPage,registerScheme,ENTRY}=require("../src/electron/interfaceLoader.cjs");

function fixture(t) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"ação # - "));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  fs.writeFileSync(path.join(root,"index.html"),"index");
  const calls=[],events=[];
  const wc=Object.assign(new EventEmitter(),{
    session:{protocol:{handle(name){calls.push("register:"+name);}}},
    executeJavaScript:async()=>({preload:true,ui:true})
  });
  const win={webContents:wc,isDestroyed:()=>false,loadFile:async()=>calls.push("file"),
    loadURL:async url=>calls.push(url)};
  return {root,win,calls,events,timeoutMs:500,report:(...args)=>events.push(args)};
}
function fail(code){return async()=>{throw Object.assign(Error(code),{code});};}

test("inicialização normal usa o arquivo original sem mudar a origem",async t=>{
  const fx=fixture(t);
  await loadInterface(fx);
  assert.deepEqual(fx.calls,["file"]);
  assert(allowedPage(pathToFileURL(path.join(fx.root,"index.html")).href+"#/inicio",fx.root));
  assert(allowedPage(ENTRY+"#/conta",fx.root));
  assert(!allowedPage("https://exemplo.com/index.html",fx.root));
  assert(!allowedPage(pathToFileURL(path.join(fx.root,"..","index.html")).href,fx.root));
});
test("ERR_FAILED dispara uma segunda tentativa local, com o preload verificado",async t=>{
  const fx=fixture(t);
  fx.win.loadFile=fail("ERR_FAILED");
  await loadInterface(fx);
  assert.deepEqual(fx.calls,["register:raul-ui",ENTRY]);
  assert.equal(fx.events[0][1],"ERR_FAILED");
  assert.equal(fx.events.at(-1)[2],"ok");
  assert.equal(fx.win.webContents.listenerCount("render-process-gone"),1);
});
test("não repete indefinidamente quando o carregamento falha pelos dois caminhos",async t=>{
  const fx=fixture(t);
  fx.win.loadFile=fail("ERR_FAILED");
  fx.win.loadURL=fail("ERR_FILE_NOT_FOUND");
  await assert.rejects(loadInterface(fx),{code:"ERR_FAILED / ERR_FILE_NOT_FOUND"});
  assert.equal(fx.events.length,2);
});
test("arquivo ausente, bloqueio explícito ou preload ausente produzem diagnóstico próprio",async t=>{
  for(const code of ["ERR_BLOCKED_BY_ADMINISTRATOR","ERR_ACCESS_DENIED","PRELOAD_INDISPONIVEL","INDEX_AUSENTE"]){
    const fx=fixture(t);
    if(code==="INDEX_AUSENTE") fs.unlinkSync(path.join(fx.root,"index.html"));
    else if(code==="PRELOAD_INDISPONIVEL")fx.win.webContents.executeJavaScript=async()=>({preload:false,ui:true});
    else fx.win.loadFile=fail(code);
    await assert.rejects(loadInterface(fx),{code});
    assert(!fx.calls.includes(ENTRY));
  }
});
test("protocolo serve apenas a interface do próprio pacote e preserva a CSP",async t=>{
  const fx=fixture(t);
  let scheme;
  registerScheme({registerSchemesAsPrivileged:([value])=>{scheme=value;}});
  assert.equal(scheme.privileges.bypassCSP,undefined);
  const serve=serveUi(fx.root,fx.report);
  fs.mkdirSync(path.join(fx.root,"assets"));
  fs.writeFileSync(path.join(fx.root,"assets","app-123.js"),"ok");
  const get=(url,method="GET")=>serve({url,method});
  assert.equal(await (await get(ENTRY)).text(),"index");
  const js=await get("raul-ui://painel/assets/app-123.js");
  assert.equal(js.status,200);
  assert.match(js.headers.get("content-type"),/javascript/);
  assert.equal((await get(ENTRY,"POST")).status,405);
  for(const url of ["raul-ui://externo/index.html","raul-ui://painel/src/electron/main.cjs","raul-ui://painel/assets/%2f..%2fpackage.json","raul-ui://painel/assets/a.js/secret.js","file:///index.html","raul-ui://painel/assets/ausente.js"]){
    assert.equal((await get(url)).status,404);
  }
});
test("interface sem inicialização e janela sem resposta acionam uma recuperação",async t=>{
  const fx=fixture(t);
  let count=0;
  fx.win.webContents.executeJavaScript=async()=>({preload:true,ui:++count>1});
  await loadInterface(fx);
  assert.equal(fx.events[0][1],"INTERFACE_NAO_INICIOU");
  const timeout=fixture(t);
  timeout.timeoutMs=40;
  timeout.win.loadFile=()=>new Promise(()=>{});
  await loadInterface(timeout);
  assert.equal(timeout.events[0][1],"TEMPO_ESGOTADO");
});
