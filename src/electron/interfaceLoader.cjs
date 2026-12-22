const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const SCHEME = "raul-ui";
const ENTRY = "raul-ui://painel/index.html";
const formats = new Map([
  [".html","text/html; charset=utf-8"], [".js","text/javascript; charset=utf-8"],
  [".css","text/css; charset=utf-8"], [".webp","image/webp"], [".png","image/png"],
]);
const registered = new WeakSet();

function registerScheme(protocol) {
  protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: {
    standard: true, secure: true, supportFetchAPI: true,
  }}]);
}

function allowedPage(url, root) {
  try {
    const parsed = new URL(url);
    parsed.hash = "";
    return parsed.href === ENTRY || parsed.href === pathToFileURL(path.join(root,"index.html")).href;
  } catch { return false; }
}

function trustedSender(event, contents, root, dev = false) {
  try {
    const frame = event.senderFrame;
    if (!contents || contents.isDestroyed() || event.sender !== contents ||
        !frame || frame !== contents.mainFrame) return false;
    return dev ? new URL(frame.url).origin === "http://localhost:5173" : allowedPage(frame.url, root);
  } catch { return false; }
}

function assetName(url) {
  let parsed;
  try { parsed = new URL(url); } catch { return null; }
  if (parsed.protocol !== SCHEME+":" || parsed.host !== "painel" || parsed.username || parsed.password) return null;
  const key = parsed.pathname.slice(1);
  if (["index.html","theme-init.js","logo-raul.png"].includes(key)) return key;
  return /^assets\/[A-Za-z0-9_-][A-Za-z0-9_.-]*\.(js|css|png|webp)$/.test(key) ? key : null;
}

function serveUi(root, report) {
  return async request => {
    if (request.method !== "GET") return new Response(null, {status:405});
    const name = assetName(request.url);
    if (!name) return new Response(null, {status:404});
    try {
      const bytes = await fs.promises.readFile(path.join(root,name));
      return new Response(bytes, {headers:{
        "Content-Type": formats.get(path.extname(name)), "Cache-Control":"no-store",
        "X-Content-Type-Options":"nosniff",
      }});
    } catch (error) {
      report("recurso", name, error.code);
      return new Response(null,{status:error.code==="ENOENT"?404:500});
    }
  };
}

function startupLog(app) {
  const file = path.join(app.getPath("userData"), "inicializacao.log");
  const report = (...fields) => {
    try {
      const line = fields.map(v=>String(v).replace(/[^\w./:+ -]/g,"_").slice(0,96)).join(" ");
      if (fs.existsSync(file) && fs.statSync(file).size > 65536) fs.truncateSync(file,0);
      fs.appendFileSync(file,new Date().toISOString()+" "+line+"\n");
    } catch { /* A falha do log não deve bloquear a janela. */ }
  };
  report("inicio",app.getVersion(),process.arch,require("node:os").release(),"electron",process.versions.electron);
  return {file,report};
}

function bootError(code) {
  return Object.assign(new Error(code),{code});
}

async function tryPage(win, navigate, timeoutMs) {
  const contents = win.webContents;
  let timer, onGone;
  const failed = new Promise((_, reject) => {
    timer = setTimeout(()=>reject(bootError("TEMPO_ESGOTADO")), timeoutMs);
    onGone = (_, details)=>reject(rendererFailure(details));
    contents.once("render-process-gone",onGone);
  });
  try {
    await Promise.race([failed,(async()=>{
      await navigate();
      if (win.isDestroyed()) return;
      // O login pode levar tempo. Só verificamos se o pacote JS e o preload iniciaram.
      const state = await contents.executeJavaScript(
        '({preload:typeof window.api?.invoke==="function",ui:document.documentElement.dataset.raulBoot==="ready"})'
      );
      if (!state?.preload) throw bootError("PRELOAD_INDISPONIVEL");
      if (!state.ui) throw bootError("INTERFACE_NAO_INICIOU");
    })()]);
  } finally {
    clearTimeout(timer);
    contents.removeListener("render-process-gone", onGone);
  }
}

async function loadInterface({win, root, report, timeoutMs=15000}) {
  const wc = win.webContents;
  wc.on("did-fail-load",(_,n,code,_url,main)=>report("navegacao",main?"principal":"frame",n,code));
  wc.on("preload-error",(_e,_file,error)=>report("preload",error.code || error.name));
  let stopped;
  wc.on("render-process-gone",(_,d)=>{
    stopped=rendererFailure(d);
    report("processo",d.reason,d.exitCode);
  });
  const index = path.join(root,"index.html");
  if (!fs.existsSync(index)) throw bootError("INDEX_AUSENTE");
  let first;
  try {
    await tryPage(win,()=>win.loadFile(index),timeoutMs);
    if (!win.isDestroyed()) report("interface","file","ok");
    return;
  } catch (error) {
    if (win.isDestroyed()) return;
    if (error.reason) throw error;
    first = error.code || error.errno || "ERR_FAILED";
    report("file",first,error.errno || 0);
    if (/BLOCKED|ACCESS_DENIED|PRELOAD_INDISPONIVEL/.test(String(first))) throw error;
    // Uma falha de navegação pode chegar antes do aviso de que o processo morreu.
    if (first==="ERR_FAILED" || first===-2) await new Promise(resolve=>setTimeout(resolve,250));
    if (win.isDestroyed()) return;
    if (stopped) throw stopped;
  }
  // Segunda tentativa única: lê os mesmos arquivos do ASAR, sem servidor ou porta local.
  try {
    const protocol = wc.session.protocol;
    if (!registered.has(protocol)) {
      protocol.handle(SCHEME,serveUi(root,report));
      registered.add(protocol);
    }
    await tryPage(win,()=>win.loadURL(ENTRY),timeoutMs);
    if (!win.isDestroyed()) report("interface",SCHEME,"ok");
  } catch (error) {
    if (win.isDestroyed()) return;
    if (error.reason) throw error;
    const next = error.code || error.errno || "ERRO_LOCAL";
    if (next==="ERR_FAILED" || next===-2) await new Promise(resolve=>setTimeout(resolve,250));
    if (stopped) throw stopped;
    report(SCHEME,next,error.errno || 0);
    throw bootError(String(first)+" / "+String(next));
  }
}

function rendererFailure(details) {
  const code = Number.isInteger(details.exitCode) ? details.exitCode : null;
  return Object.assign(bootError("RENDER_"+details.reason),{reason:details.reason, exitCode:code});
}

function explainStartupFailure(error) {
  const code=error?.code || error?.errno || "ERRO_DESCONHECIDO";
  if (error?.reason==="launch-failed") {
    const number=error.exitCode ?? "indisponível";
    return {
      title:"O Windows não conseguiu iniciar a janela",
      detail:"Falha ao criar o processo da interface (código "+number+").\n"+
        "Feche o painel e abra pelo atalho normal do Windows. Se o problema continuar, envie o diagnóstico ao suporte."
    };
  }
  if (error?.reason) {
    return {title:"O processo da interface foi interrompido",
      detail:"Motivo "+error.reason+" (código "+(error.exitCode ?? "indisponível")+")."+
        (error.reason==="oom" ? " Feche programas que consomem muita memória e tente novamente." : " Consulte o registro de inicialização.")};
  }
  const help = code==="INDEX_AUSENTE" ? "O arquivo da interface não foi encontrado. Reinstale o painel."
    :code==="PRELOAD_INDISPONIVEL" ? "O componente que conecta a janela ao painel não iniciou. Verifique a instalação."
    :/BLOCKED|ACCESS_DENIED/.test(String(code)) ? "O Windows ou uma política de acesso impediu o carregamento. Consulte o administrador deste PC."
    : "Não foi possível iniciar a interface do painel.";
  return {title:help,detail:"Código "+code};
}

// Uma janela com falha na criação do processo não pode ser recuperada trocando a URL.
async function startInterface({win,replaceWindow,report,root,timeoutMs,retryMs=1400}) {
  try {
    await loadInterface({win,root,report,timeoutMs});
    return win;
  } catch (error) {
    if (win.isDestroyed()) return null;
    if (!["launch-failed","crashed","abnormal-exit"].includes(error.reason)) throw error;
    report("nova-janela",error.reason,error.exitCode);
    await new Promise(resolve=>setTimeout(resolve,retryMs));
    if (win.isDestroyed()) return null;
    const replacement=replaceWindow();
    if (!replacement || replacement===win) throw error;
    // Criar antes de remover a antiga evita disparar window-all-closed.
    if (!win.isDestroyed()) win.destroy();
    await loadInterface({win:replacement,root,report,timeoutMs});
    return replacement;
  }
}

module.exports = {trustedSender,startInterface,explainStartupFailure,registerScheme,allowedPage,serveUi,startupLog,loadInterface,ENTRY};
