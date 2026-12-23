// Contrato fechado. Um arquivo adulterado não pode escolher novas chaves, tipos ou categorias.
const user="HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\";
const policies="\\Software\\Policies\\Microsoft\\Windows\\Explorer";
const mmcss="HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile";
const pairs = (root,...names)=>names.map(name=>[root.toLowerCase(),name.replace(/^:/,""),name.startsWith(":")?"String":"DWord"]);
const expected={
  disable_gamebar:pairs("HKCU:\\Software\\Microsoft\\GameBar","UseNexusForGameBarEnabled"),
  disable_gamebar_recording:pairs(user+"GameDVR","AppCaptureEnabled"),
  disable_fse:pairs("HKCU:\\System\\GameConfigStore","GameDVR_FSEBehaviorMode","GameDVR_HonorUserFSEBehaviorMode","GameDVR_EFSEFeatureFlags"),
  disable_mpo:pairs("HKLM:\\SOFTWARE\\Microsoft\\Windows\\Dwm","OverlayTestMode"),
  dxgi_flip_model:pairs("HKCU:\\SOFTWARE\\Microsoft\\DirectX\\UserGpuPreferences",":DirectXUserGlobalSettings"),
  system_profile_games:pairs(mmcss+"\\Tasks\\Games","GPU Priority","Priority",":Scheduling Category",":SFIO Priority"),
  system_profile_responsiveness:pairs(mmcss,"SystemResponsiveness"),
  disable_animations:[...pairs("HKCU:\\Control Panel\\Desktop\\WindowMetrics",":MinAnimate"),...pairs(user+"Explorer\\Advanced","TaskbarAnimations")],
  disable_transparency:pairs(user+"Themes\\Personalize","EnableTransparency"),
  visualfx_performance:pairs(user+"Explorer\\VisualEffects","VisualFXSetting"),
  enable_taskbar_end_task:pairs(user+"Explorer\\Advanced\\TaskbarDeveloperSettings","TaskbarEndTask"),
  disable_telemetry:["Policies\\Microsoft\\Windows\\DataCollection","Microsoft\\Windows\\CurrentVersion\\Policies\\DataCollection"].flatMap(k=>pairs("HKLM:\\SOFTWARE\\"+k,"AllowTelemetry")),
  disable_advertising_id:pairs(user+"AdvertisingInfo","Enabled"),
  disable_suggested_content:pairs(user+"ContentDeliveryManager","SystemPaneSuggestionsEnabled","SilentInstalledAppsEnabled"),
  disable_bing_websearch:pairs("HKCU:"+policies,"DisableSearchBoxSuggestions"),
  disable_lockscreen_ads:pairs(user+"ContentDeliveryManager","RotatingLockScreenEnabled","RotatingLockScreenOverlayEnabled"),
  disable_office_telemetry:[...pairs("HKCU:\\Software\\Microsoft\\Office\\16.0\\Common\\Telemetry","EnableLogging"), ...pairs("HKCU:\\Software\\Microsoft\\Office\\16.0\\Common\\Feedback","Enabled")],
  disable_start_recommendations:["HKCU:","HKLM:"].flatMap(h=>pairs(h+policies,"HideRecommendedSection")),
  optimize_keyboard_response:pairs("HKCU:\\Control Panel\\Keyboard",":KeyboardDelay",":KeyboardSpeed"),
  disable_mouse_acceleration:pairs("HKCU:\\Control Panel\\Mouse",":MouseSpeed",":MouseThreshold1",":MouseThreshold2"),
  disable_sticky_keys:["StickyKeys","ToggleKeys","Keyboard Response"].flatMap(k=>pairs("HKCU:\\Control Panel\\Accessibility\\"+k,":Flags")),
  disable_wu_p2p:pairs("HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\DeliveryOptimization","DODownloadMode"),
  classic_context_menu:pairs("HKCU:\\Software\\Classes\\CLSID\\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}\\InprocServer32",":"),
  disable_windows_ai:[
    ...["HKCU:","HKLM:"].flatMap(h=>pairs(h+"\\Software\\Policies\\Microsoft\\Windows\\WindowsCopilot","TurnOffWindowsCopilot")),
    ...pairs("HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsAI","DisableAIDataAnalysis"),
    ...pairs(user+"Policies\\Paint","DisableCocreator")],
  disable_wpbt:pairs("HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager","DisableWpbtExecution"),
  detailed_bsod:pairs("HKLM:\\SYSTEM\\CurrentControlSet\\Control\\CrashControl","DisplayParameters"),
  powershell_telemetry_optout:pairs("HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment",":POWERSHELL_TELEMETRY_OPTOUT"),
  disable_cross_device_sync:pairs("HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\System","EnableCdp","AllowCrossDeviceClipboard"),
};
function validSnapshot(id,snap) {
  const schema=Object.hasOwn(expected,id) && expected[id];
  if (!schema || snap?.tweak!==id || !Array.isArray(snap.registry) || snap.registry.length!==schema.length) return false;
  return schema.every(([key,name,kind])=>snap.registry.some(r=>{
    if (typeof r?.path!=="string" || r.path.toLowerCase()!==key || r.name!==name || typeof r.exists!=="boolean") return false;
    if (!r.exists) return true;
    if (r.kind!==kind) return false;
    return kind==="String" ? typeof r.value==="string" && r.value.length<=4096 && !r.value.includes("\0")
      : Number.isInteger(r.value) && r.value>=-2147483648 && r.value<=4294967295;
  }));
}

const fs = require("node:fs");
const path = require("node:path");
function supported(id, snap) {
  if (snap?.tweak !== id) return false;
  if (Object.hasOwn(expected,id)) return validSnapshot(id,snap);
  if (["disable_sysmain","disable_wsearch"].includes(id))
    return ["Manual","Disabled","Auto"].includes(snap.serviceStartMode) && ["Stopped","Running"].includes(snap.serviceState);
  if (["disable_nic_interrupt_moderation","disable_nic_eee"].includes(id))
    return Array.isArray(snap.adapters) && snap.adapters.length>0 && snap.adapters.every(a=>
      typeof a?.name==="string" && a.name && Array.isArray(a.value) && a.value.length>0 && a.value.every(v=>/^\d+$/.test(v)));
  if (id==="disable_telemetry_tasks")
    return Array.isArray(snap.tasks) && snap.tasks.length>0 && snap.tasks.every(t=>
      typeof t?.path==="string" && typeof t.name==="string" && ["Disabled","Ready","Running","Queued"].includes(t.state));
  if (id==="disable_usb_selective_suspend")
    return /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(snap.plan) &&
      [0,1].includes(snap.ac) && [0,1].includes(snap.dc);
  if (id==="disable_nagle")
    return Array.isArray(snap.registry) && snap.registry.length>0 && snap.registry.every(e=>
      /^HKLM:\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters\\Interfaces\\(?:\{[a-f0-9-]{36}\}|[\w-]+)$/i.test(e?.path) &&
      ["TcpAckFrequency","TCPNoDelay","TcpDelAckTicks"].includes(e.name) && typeof e.exists==="boolean" &&
      (!e.exists || (e.kind==="DWord" && Number.isInteger(e.value))));
  return false;
}
function inspectBackup(dir,id) {
  if (id==="disable_reserved_storage" || id==="disable_hpet") return {backup:"manual"};
  if (!/^[a-z_0-9]+$/.test(id)) return {backup:"invalid"};
  const file=path.join(dir,id+".snapshot.json");
  try {
    const stat=fs.lstatSync(file);
    if (!stat.isFile() || stat.size>1024*1024) return {backup:"invalid"};
    const snap=JSON.parse(fs.readFileSync(file,"utf8").replace(/^\uFEFF/,""));
    if (!supported(id,snap)) return {backup:"invalid"};
    return {backup:"valid", manualGameBar:id==="disable_gamebar" && snap.manualGameBar===true};
  } catch(err) {return {backup:err.code==="ENOENT"?"missing":"invalid"};}
}
function withBackup(dir,check) {
  const saved=inspectBackup(dir,check.id);
  return {...check,...saved,canRestore:saved.backup==="valid" ||
    (check.id==="disable_reserved_storage" && check.status==="applied")};
}
module.exports={expected,validSnapshot,inspectBackup,withBackup};
