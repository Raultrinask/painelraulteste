const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const postcss=require("postcss");
const mono=require("../postcss.monochrome.cjs");
const convert=css=>postcss([mono]).process(css,{from:undefined}).css;

test("barras usam verde, amarelo e vermelho conforme o uso",async()=>{
  const {usageLevel}=await import("../src/lib/usageLevel.mjs");
  assert.deepEqual([0,69,70,84,85,100,null].map(usageLevel),["ok","ok","warn","warn","full","full","ok"]);
});
test("o build mantém cores de estado e neutraliza as decorativas",()=>{
  assert.match(convert(".text-emerald-400{color:rgb(52 211 153 / 1)}"),/52 211 153/);
  assert.match(convert(".bg-rose-500\\/10{background-color:rgb(244 63 94 / .1)}"),/244 63 94/);
  assert.match(convert(fs.readFileSync(path.resolve(__dirname,"../src/mono.css"),"utf8")),/--sem-full:#ef4444/);
  assert.doesNotMatch(convert(".text-violet-400{color:rgb(167 139 250 / 1)}"),/167 139 250/);
  assert.doesNotMatch(convert(".from-amber-500{--tw-gradient-from:#f59e0b}"),/f59e0b/);
});
test("o borrão dos IPs sobrevive ao build e os demais continuam removidos",()=>{
  assert.match(convert("html .ip-mask{filter:blur(5px)!important}"),/blur\(5px\)/);
  assert.doesNotMatch(convert(".glow{filter:blur(5px)}"),/blur/);
  const css=fs.readFileSync(path.resolve(__dirname,"../src/mono.css"),"utf8");
  assert.match(css,/\.ip-mask\{filter:blur/);
});
test("IP oculto não chega ao HTML e começa borrado",()=>{
  const src=fs.readFileSync(path.resolve(__dirname,"../src/features/network/constants.jsx"),"utf8");
  assert.match(src,/isBlurred \? IP_MASK : ip/);
  assert.match(src,/hideAll = true/);
  const page=fs.readFileSync(path.resolve(__dirname,"../src/pages/NetworkCleanup.jsx"),"utf8");
  assert.match(page,/\[hideIp, setHideIp\] = useState\(true\)/);
  assert.match(page,/hideAll=\{hideIp && !dnsConfirmed\}/);
});
test("diálogos das páginas são montados fora da área que rola",()=>{
  const root=path.resolve(__dirname,"../src");
  const files=fs.readdirSync(path.join(root,"pages")).filter(f=>f.endsWith(".jsx")).map(f=>path.join(root,"pages",f));
  files.push(path.join(root,"components/ProgressModal.jsx"),path.join(root,"components/ConfirmDialog.jsx"));
  for(const file of files){
    const src=fs.readFileSync(file,"utf8");
    if(/fixed inset-0/.test(src))assert.match(src,/<ModalPortal|createPortal\(/,path.basename(file)+" abre um diálogo preso à rolagem da página");
  }
});
