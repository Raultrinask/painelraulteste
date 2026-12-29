// Controle remoto do próprio OBS (obs-websocket), ligado só nas provas que rodam no GitHub.
const fs=require("node:fs");
const path=require("node:path");

const PORT=4466;
function enableRemote(root) {
  const dir=path.join(root,"config/obs-studio/plugin_config/obs-websocket");
  fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(path.join(dir,"config.json"),JSON.stringify({first_load:false,server_enabled:true,server_port:PORT,alerts_enabled:false,auth_required:false}));
}
const connect=()=>new Promise((resolve,reject)=>{
  const ws=new WebSocket(`ws://127.0.0.1:${PORT}`),pending=new Map();
  ws.onerror=()=>reject(new Error("obs-websocket não respondeu"));
  ws.onmessage=({data})=>{
    const {op,d}=JSON.parse(data);
    if (op===0) ws.send(JSON.stringify({op:1,d:{rpcVersion:1,eventSubscriptions:0}}));
    if (op===2) resolve({
      call:(requestType,requestData={})=>new Promise((ok,no)=>{
        const requestId=String(pending.size);
        pending.set(requestId,{ok,no});
        ws.send(JSON.stringify({op:6,d:{requestType,requestId,requestData}}));
      }),
      close:()=>ws.close(),
    });
    if (op===7) d.requestStatus.result?pending.get(d.requestId).ok(d.responseData):pending.get(d.requestId).no(new Error(`${d.requestType}: ${d.requestStatus.comment}`));
  };
});
module.exports={enableRemote,connect};
