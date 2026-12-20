// Converte também as utilidades de cores das telas antigas durante o build.
// Nenhum filtro é aplicado à janela inteira em tempo de execução.
function shade(r,g,b,property) {
  const min=Math.min(r,g,b), max=Math.max(r,g,b);
  if (max===min) return r;
  const y=Math.round(.2126*r+.7152*g+.0722*b);
  if (max-min<=30) return y<48 ? Math.max(7,y) : y;
  if (property==="color" || property==="stroke" || property==="fill")
    return y<55 ? y : Math.min(245,Math.round(123+y*.53));
  if (property.includes("border")) return Math.max(48,y);
  if (y<65) return y;
  return Math.min(235,Math.round(y*.85+15));
}
// Cores que informam estado (verde, amarelo e vermelho) sobrevivem à conversão.
// Degradês from-/to-/via- continuam neutros.
const STATUS=/\b(?:text|bg|border|ring|accent)-(?:emerald|green|amber|yellow|rose|red)-\d{2,3}\b/;
function neutral(value,property) {
  return value
    .replace(/#([\da-f]{3,8})(?![\da-f])/gi,(raw,digits)=>{
      if(![3,4,6,8].includes(digits.length))return raw;
      if(digits.length<5)digits=digits.split("").map(c=>c+c).join("");
      const [r,g,b]=[0,2,4].map(i=>parseInt(digits.slice(i,i+2),16));
      return "#"+shade(r,g,b,property).toString(16).padStart(2,"0").repeat(3)+digits.slice(6);
    })
    .replace(/\b(rgba?)\(\s*(\d+)([ ,]+)(\d+)([ ,]+)(\d+)(?=[\s,/)])/gi,(_,fn,r,s1,g,s2,b)=>{
      const v=shade(+r,+g,+b,property);
      return fn+"("+v+s1+v+s2+v;
    });
}
module.exports = {
  postcssPlugin:"raul-monochrome",
  OnceExit(root) {
    root.walkDecls(decl=>{
      const {prop,value}=decl;
      const selector=decl.parent?.selector||"";
      if (prop.startsWith("--sem-") || /\.sem-|\.opt-on\b|\.opt-warn\b|\.opt-alert\b/.test(selector) || (STATUS.test(selector) && !/\[class/.test(selector))) {
        return;
      }
      if (/^(box-shadow|text-shadow|--tw-shadow|--tw-shadow-colored|--tw-drop-shadow)$/.test(prop)) {
        decl.remove();
        return;
      }
      if(prop==="filter" && !selector.includes(".ip-mask") && /blur\(|drop-shadow\(/.test(value)) {decl.remove();return;}
      if (prop==="background" && value.includes("gradient(")) {
        decl.value = selector.includes("run-button") || selector.includes("check-on") ? "#494949"
          : selector.includes("active") || selector.includes("selected") ? "#2a2a2a":"var(--card-background)";
      } else if(value.includes("#")||value.includes("rgb")) {
        decl.value=neutral(value,prop);
      }
    });
  }
};
