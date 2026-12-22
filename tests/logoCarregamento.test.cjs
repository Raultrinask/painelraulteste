const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const postcss=require("postcss");
const mono=require("../postcss.monochrome.cjs");
const read=f=>fs.readFileSync(path.resolve(__dirname,"..",f),"utf8");

test("o vermelho da logo sobrevive ao build em preto e branco",()=>{
  const css=postcss([mono]).process(read("src/mono.css"),{from:undefined}).css;
  assert.match(css,/--sem-brand:#ff2d3d/);
  assert.match(css,/--sem-brand:#ee1c2e/);
});
test("abertura e abas usam as mesmas letras da logo",async()=>{
  const {MARK_HTML,BAR_HTML}=await import("../src/components/raulMark.mjs");
  assert.equal(MARK_HTML.match(/rl-half/g).length,8);
  assert.equal(MARK_HTML.match(/rl-tri/g).length,1);
  assert.equal(BAR_HTML.match(/<i /g).length,12);
  assert.match(read("index.html"),/<!--raul-mark-->/);
  assert.match(read("vite.config.mjs"),/replace\('<!--raul-mark-->'/);
  assert.match(read("src/components/TabLoading.jsx"),/MARK_HTML/);
});
test("o movimento usa só transform e opacity e respeita a opção do painel",()=>{
  const html=read("index.html");
  const frames=[...html.matchAll(/@keyframes rl\w+ \{([\s\S]*?)\n      \}|@keyframes rl\w+ \{(.*)\}\n/g)].map(m=>m[1]||m[2]).join("\n");
  assert.ok(frames.length>200);
  for(const [,prop] of frames.matchAll(/([a-z-]+):/g))assert.ok(["transform","opacity"].includes(prop),prop);
  assert.match(html,/html\.reduce-motion \.rl-live \* \{ animation: none/);
  assert.match(read("src/components/TabIntro.jsx"),/reduce-motion.*data-economy/);
});
test("toda aba tem título para a tela de carregamento",()=>{
  const src=read("src/lib/routeLoaders.js");
  const [loaders,meta]=src.split("export const ROUTE_META");
  const paths=[...loaders.matchAll(/^ {2}"(\/[^"]*)":/gm)].map(m=>m[1]);
  assert.ok(paths.length>=19);
  for(const p of paths)assert.ok(meta.includes(`"${p}": {`),p);
  assert.match(read("src/App.jsx"),/<TabIntro path=\{location\.pathname\}/);
});
