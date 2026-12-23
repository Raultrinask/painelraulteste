const fs = require("node:fs");
const path = require("node:path");
const {randomUUID} = require("node:crypto");

const round = v => Math.round(v * 100) / 100;

// Quem segurou o FPS na cena medida. busy é o tempo ocupado da GPU em cada quadro.
function bottleneck(ms,busy) {
  let frames=0,total=0,gpu=0;
  ms.forEach((v,i)=>{
    if (!(v>0) || !(busy[i]>=0)) return;
    frames++; total+=v; gpu+=Math.min(v,busy[i]);
  });
  if (frames<100 || gpu===0) return {gpuBusy:null,limit:"unknown"};
  const share=Math.round(100*gpu/total);
  return {gpuBusy:share,limit:share>=95?"gpu":share<=80?"cpu":"balanced"};
}

function metrics(ms) {
  const times = ms.filter(v => Number.isFinite(v) && v > 0).sort((a,b)=>b-a);
  if (times.length < 100) throw Error("Poucos quadros para uma leitura confiável. Repita a captura.");
  const elapsed = times.reduce((sum,v)=>sum+v,0);
  const slowFps = pct => {
    const n = Math.ceil(times.length * pct / 100);
    return round(1000 * n / times.slice(0,n).reduce((sum,v)=>sum+v,0));
  };
  return {
    avgFps:round(1000 * times.length / elapsed),
    p1Low:slowFps(1),
    p01Low:times.length >= 1000 ? slowFps(0.1) : null,
    frameMs:round(elapsed/times.length),
    slowMs:round(times[Math.max(0,Math.ceil(times.length/100)-1)]),
    samples:times.length,
    measuredSeconds:round(elapsed/1000)
  };
}

// PresentMon v1, CSV padrão. Ignora texto de diagnóstico e não presume índice de coluna.
function createFrames(exe) {
  let columns=null, count=0, overflow=false;
  const chains=new Map();
  const field=s=>s.trim().replace(/^"|"$/g,"");
  function push(line) {
    if (!line || overflow) return;
    const values=line.split(",");
    if (!columns) {
      const headers=values.map(s=>field(s).toLowerCase());
      const time=headers.indexOf("msbetweenpresents");
      if (time<0) return;
      columns={time,gpu:headers.indexOf("msgpuactive"),name:headers.indexOf("application"),pid:headers.indexOf("processid"),chain:headers.indexOf("swapchainaddress")};
      return;
    }
    if (columns.name>=0 && field(values[columns.name]||"").toLowerCase()!==exe.toLowerCase()) return;
    const ms=Number(field(values[columns.time]||""));
    if (!Number.isFinite(ms) || ms<=0) return;
    const id=(values[columns.pid]||"")+":"+(values[columns.chain]||"");
    if (++count>500000 || (!chains.has(id) && chains.size>128)) { overflow=true;return; }
    if (!chains.has(id)) chains.set(id,{ms:[],gpu:[]});
    const chain=chains.get(id);
    chain.ms.push(ms);
    const raw=columns.gpu<0?"":field(values[columns.gpu]||"");
    chain.gpu.push(raw===""?NaN:Number(raw));
  }
  const primary=()=>Array.from(chains.values()).reduce((a,b)=>a.ms.length>=b.ms.length?a:b,{ms:[],gpu:[]});
  function finish(duration) {
    if (overflow) throw Error("Captura grande demais. Repita o teste com a janela do jogo ativa.");
    if (!columns) throw Error("Sem dados compatíveis do PresentMon. Confira se o jogo está ativo e repita.");
    const main=primary();
    const data={...metrics(main.ms),...bottleneck(main.ms,main.gpu)};
    if (data.measuredSeconds < duration*0.85 || data.measuredSeconds > duration*1.15) {
      throw Error("Captura incompleta ou interrompida. Mantenha o jogo ativo durante todo o teste.");
    }
    return data;
  }
  function live() {
    const values=primary().ms;
    if (!values.length) return {samples:0,liveFps:null};
    const slice=values.slice(-120);
    return {samples:values.length,liveFps:round(1000*slice.length/slice.reduce((a,b)=>a+b,0))};
  }
  return {push,finish,live};
}

function createStore(dir,allowed) {
  const file=path.join(dir,"benchmarks-v2.json");
  function read() {
    if (!fs.existsSync(file)) return {pairs:{},history:[]};
    const raw=JSON.parse(fs.readFileSync(file,"utf8"));
    if (!raw.pairs || typeof raw.pairs!=="object" || !Array.isArray(raw.history)) throw Error("Histórico inválido.");
    const pairs={};
    for (const exe of allowed) {
      const pair=raw.pairs[exe];
      if (pair?.before?.exe!==exe) continue;
      const after=pair.after?.exe===exe && pair.after?.baselineId===pair.before.id && pair.after.duration===pair.before.duration ? pair.after : null;
      pairs[exe]={before:pair.before,after};
    }
    return {pairs,history:raw.history.filter(x=>allowed.has(x?.exe)).slice(0,100)};
  }
  function write(state) {
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(file+".tmp",JSON.stringify(state));
    fs.renameSync(file+".tmp",file);
  }
  function add(payload,values,advanced) {
    const {exe,slot,duration}=payload;
    const state=read();
    if (!allowed.has(exe)) throw Error("Jogo inválido.");
    const before=state.pairs[exe]?.before;
    if (slot==="depois" && (!before || before.duration!==duration)) throw Error("Faça uma base com o mesmo jogo e duração.");
    const entry={...values,id:randomUUID(),exe,slot,duration,at:Date.now(),baselineId:slot==="depois"?before.id:null};
    state.pairs[exe]=slot==="antes"?{before:entry,after:null}:{before,after:entry};
    if (advanced) state.history=[entry,...state.history].slice(0,100);
    write(state);
    return entry;
  }
  function clear(exe) {
    if (!allowed.has(exe)) throw Error("Jogo inválido.");
    const state=read();
    delete state.pairs[exe];
    write(state);
  }
  return {add,read,clear};
}

module.exports={createFrames,createStore,metrics,bottleneck};
