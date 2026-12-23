const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const read=p=>fs.readFileSync(path.resolve(__dirname,"..",p),"utf8");
const load=()=>import("../src/features/dashboard/dashboard.mjs");
const area=([a,b,c])=>Math.abs((b[0]-a[0])*(c[1]-a[1])-(c[0]-a[0])*(b[1]-a[1]))/2;

test("o triângulo tem uma peça por ajuste e fica inteiro em qualquer quantidade",async()=>{
  const {triangleCells}=await load();
  assert.deepEqual(triangleCells(0),[]);
  for(let n=1;n<=150;n++){
    const cells=triangleCells(n);
    assert.equal(cells.length,n,`${n} ajustes`);
    assert.ok(cells.every(c=>area(c)>1e-6),`peça vazia com ${n}`);
    assert.ok(Math.abs(cells.reduce((sum,c)=>sum+area(c),0)-0.5)<1e-9,`buraco ou sobra com ${n}`);
    assert.ok(cells.flat().every(([x,y])=>x>=-1e-9&&x<=1+1e-9&&y>=0&&y<=1));
  }
});
test("ajustes de diagnóstico ou que o PC não oferece não contam",async()=>{
  const {countableTweaks}=await load();
  const list=countableTweaks([{id:"a"},{id:"b",troubleshooting:true},{id:"c",compatible:false},{id:"d"},{id:"e"}],
    {a:{status:"applied"},d:{status:"unsupported"},e:{status:"not-applied"}});
  assert.deepEqual(list.map(t=>[t.id,t.applied]),[["a",true],["e",false]]);
});
test("o lote só leva ajuste básico desligado e sem cópia pendente",async()=>{
  const {pendingBasics}=await load();
  const s={a:{status:"not-applied"},b:{status:"not-applied",canRestore:true},c:{status:"not-applied",backup:"invalid"},d:{status:"unknown"},e:{status:"not-applied"}};
  assert.deepEqual(pendingBasics("abcde".split("").map(id=>({id})),s,["a","b","c","d"]),["a"]);
});
test("a frase só afirma o que foi lido",async()=>{
  const {headline,firstName}=await load();
  assert.equal(headline({ready:false}),"Estou lendo o seu PC.");
  assert.equal(headline({name:"Raul",ready:true,disk:89,memory:50}),"Raul, seu PC está pronto para jogar. Só o disco C: está quase cheio.");
  assert.doesNotMatch(headline({ready:true,disk:50,memory:95}),/pronto/);
  assert.match(headline({ready:true,disk:50,memory:50,offline:true}),/sem internet/);
  assert.equal(firstName({name:"Convidado Local",provider:"guest"}),"");
  assert.equal(firstName({name:"Raul Borges",provider:"discord"}),"Raul");
});
test("as tarefas seguem a urgência e nunca passam de três",async()=>{
  const {buildTasks}=await load();
  const ids=x=>buildTasks(x).map(t=>t.id);
  assert.deepEqual(ids({disk:89,diskFree:53.4,diskTotal:475.8,memory:76,pending:3}),["disk","tweaks","game"]);
  assert.deepEqual(ids({disk:95,diskFree:1,diskTotal:100,memory:95,offline:true,pending:9,basics:4}),["network","disk","memory"]);
  assert.deepEqual(ids({disk:40,memory:40,tempMb:2048}),["game","temp"]);
  assert.match(buildTasks({disk:89,diskFree:53.4,diskTotal:475.8})[0].detail,/53,4 GB de 475,8 GB.*sem você confirmar/);
});
test("toda página do menu está no topo e as Configurações continuam acessíveis",async()=>{
  const {menu,normalizeMenu,visibleMenu}=await import("../src/config/menu.mjs");
  const nav=read("src/components/TopNav.jsx");
  for(const group of menu) assert.match(nav,new RegExp(`${group.id}: "`));
  for(const item of menu.flatMap(g=>g.items).filter(i=>i.path!=="/")) assert.match(nav,new RegExp(`\\b${item.icon}\\b`));
  assert.equal(visibleMenu(normalizeMenu()).flatMap(g=>g.items).length,menu.flatMap(g=>g.items).length);
  assert.match(read("src/components/Topbar.jsx"),/raul:open-settings/);
  assert.match(read("src/App.jsx"),/addEventListener\("raul:open-settings"/);
});
