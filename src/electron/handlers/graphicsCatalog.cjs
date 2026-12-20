// Campos de vídeo permitidos por formato. Cada linha contém os três perfis.
const levels=["Baixo","Médio","Alto","Muito alto","Ultra"];
const quality=(key,title,values="001")=>[key,title,[...values],levels];
const flag=(key,title,values="001",type="bool")=>{
  const raw=type==="bool"?["False","True"]:type==="lower"?["false","true"]:["0","1"];
  return [key,title,[...values].map(i=>raw[i]),{[raw[0]]:"Desligado",[raw[1]]:"Ligado"}];
};
const guide=(menu,rows)=>({menu,rows:Object.entries(rows).map(([title,values])=>[null,title,values.split("|")])});
const unreal=[
  quality("sg.TextureQuality","Texturas","012"),quality("sg.ShadowQuality","Sombras"),
  quality("sg.EffectsQuality","Efeitos"),quality("sg.PostProcessQuality","Pós-processamento"),
  quality("sg.AntiAliasingQuality","Suavização","011")
];
const definitions={
  cs2:{menu:"Configurações → Vídeo → Vídeo avançado",format:"kv",section:"video.cfg",rows:[
    quality("setting.videocfg_texture_detail","Modelos e texturas","012"),
    quality("setting.videocfg_particle_detail","Partículas"),quality("setting.shaderquality","Shaders"),
    ["setting.msaa_samples","Multiamostragem",["0","0","2"],{0:"Sem MSAA",2:"2×",4:"4×",8:"8×"}]
  ]},
  valorant:{menu:"Configurações → Vídeo → Qualidade gráfica",section:"ScalabilityGroups",rows:unreal.slice(0,4)},
  pubg:{menu:"Configurações → Gráficos → Avançado",section:"ScalabilityGroups",rows:unreal.map(([k,n,v])=>[k,n,v,["Muito baixo",...levels]])},
  rocketleague:{menu:"Configurações → Vídeo → Configurações avançadas",section:"SystemSettings",rows:[
    flag("DynamicShadows","Sombras dinâmicas"),flag("MotionBlur","Desfoque de movimento","000"),
    flag("DepthOfField","Profundidade de campo"),flag("Bloom","Brilho","011"),flag("LensFlares","Reflexos de lente")
  ]},
  minecraft:{menu:"Java → Opções → Configurações de vídeo",format:"options",rows:[
    ["renderDistance","Distância de renderização",["6","10","16"]],
    ["particles","Partículas",["2","1","0"],["Todas","Reduzidas","Mínimas"]],
    flag("entityShadows","Sombras de entidades","001","lower"),flag("ao","Iluminação suave","011","lower")
  ]},
  bedrock:guide("Bedrock → Configurações → Vídeo",{"Distância em chunks":"6|10|16","Nuvens":"Não|Não|Sim","Iluminação suave":"Não|Sim|Sim"}),
  apex:{menu:"Configurações → Vídeo → Avançado",format:"kv",section:"VideoConfig",rows:[
    flag("setting.mat_depthfeather_enable","Suavização de efeitos","001","int"),
    flag("setting.shadow_enable","Sombras","001","int"),["setting.r_lod_switch_scale","Detalhe de modelos",["0.600000","0.800000","1.000000"],{"0.600000":"Baixo","0.800000":"Médio","1.000000":"Alto"}]
  ]},
  lol:{menu:"Dentro da partida → Esc → Vídeo",section:"Performance",rows:[
    quality("CharacterQuality","Personagens","123"),quality("EffectsQuality","Efeitos","012"),
    quality("EnvironmentQuality","Cenário","012"),quality("ShadowQuality","Sombras","001")
  ]},
  gta5:{menu:"Configurações → Gráficos",format:"xml",section:"graphics",rows:[
    quality("TextureQuality","Texturas","011"),quality("ShaderQuality","Shaders","012"),
    quality("GrassQuality","Grama"),quality("ShadowQuality","Sombras")
  ].map(([k,t,v])=>[k,t,v,["Normal","Alto","Muito alto","Ultra"]])},
  fivem:guide("FiveM → Esc → Configurações → Gráficos",{"Texturas":"Normal|Alto|Alto","Grama":"Normal|Normal|Alto","MSAA":"Desligado|Desligado|2×"}),
  r6:{menu:"Opções → Gráficos",section:"QUALITY",rows:[
    quality("TextureQuality","Texturas","012"),quality("ShadowQuality","Sombras","011"),quality("ReflectionQuality","Reflexos")
  ]},
  overwatch:{menu:"Opções → Vídeo → Qualidade gráfica",section:"Render.13",rows:[
    quality("TextureQuality","Texturas","012"),quality("EffectsQuality","Efeitos","001"),
    quality("LocalFogDetail","Névoa local"),quality("ShadowDetail","Sombras","011")
  ]},
  cod:guide("Configurações → Gráficos → Qualidade",{"Resolução de renderização":"75%|90%|100%","Texturas":"Muito baixa|Baixa|Normal","Sombras":"Muito baixa|Baixa|Normal","Desfoque de mundo":"Não|Não|Não"}),
  rust:guide("Opções → Gráficos",{"Qualidade da água":"0|0|1","Sombras":"Mínimas|Baixas|Médias","Qualidade dos objetos":"Baixa|Média|Alta","Desfoque":"Não|Não|Não"}),
  roblox:guide("Esc → Configurações → Modo gráfico → Manual",{"Qualidade gráfica":"1 de 10|3 de 10|6 de 10"})
};
module.exports={definitions};
