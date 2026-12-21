// Formatos de cópia da versão anterior do Tauri. Nunca use caminhos do JSON para escrever.
use super::*;
use uuid::Uuid;
pub(super) const TCP: &str =
    r"HKLM:\SYSTEM\CurrentControlSet\Services\Tcpip\Parameters\Interfaces\";
pub(super) const NAMES: [&str; 3] = ["TcpAckFrequency", "TCPNoDelay", "TcpDelAckTicks"];
pub(super) const TASKS: [&str; 5] = [
    r"\Microsoft\Windows\Power Efficiency Diagnostics\AnalyzeSystem",
    r"\Microsoft\Windows\DiskDiagnostic\Microsoft-Windows-DiskDiagnosticDataCollector",
    r"\Microsoft\Windows\NetTrace\GatherNetworkInfo",
    r"\Microsoft\Windows\Device Information\Device",
    r"\Microsoft\Windows\Maps\MapsUpdateTask",
];
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub(super) enum Target {
    Tcp(Uuid, usize),
    Usb(Uuid, bool),
    Nic(Uuid),
    Task(usize),
}
use Target::*;
pub(super) type State = std::collections::BTreeMap<Target, Option<u32>>;
pub(super) fn decode(id: &str, s: &Value) -> Option<State> {
    if s["tweak"] != id {
        return None;
    }
    let mut out = State::new();
    let guid = |v: &Value| Uuid::parse_str(v.as_str()?).ok();
    match id {
        "disable_nagle" => {
            for r in s["registry"].as_array()? {
                let g = Uuid::parse_str(r["path"].as_str()?.strip_prefix(TCP)?).ok()?;
                let i = NAMES.iter().position(|n| r["name"] == *n)?;
                let value = if r["exists"].as_bool()? {
                    if r["kind"] != "DWord" {
                        return None;
                    }
                    let n = r["value"].as_i64()?;
                    if !(i32::MIN as i64..=u32::MAX as i64).contains(&n) {
                        return None;
                    }
                    Some(n as u32)
                } else {
                    None
                };
                if out.insert(Tcp(g, i), value).is_some() {
                    return None;
                }
            }
            for k in out.keys() {
                if let Tcp(g, _) = k {
                    if !(0..3).all(|i| out.contains_key(&Tcp(*g, i))) {
                        return None;
                    }
                }
            }
        }
        "disable_usb_selective_suspend" => {
            for (dc, key) in [(false, "ac"), (true, "dc")] {
                let v = s[key].as_u64()?;
                if v > 1 {
                    return None;
                }
                out.insert(Usb(guid(&s["plan"])?, dc), Some(v as u32));
            }
        }
        "disable_nic_interrupt_moderation" | "disable_nic_eee" => {
            for a in s["adapters"].as_array()? {
                let [v] = a["value"].as_array()?.as_slice() else {
                    return None;
                };
                let n = if let Some(s) = v.as_str() {
                    s.parse::<u32>().ok()?
                } else {
                    v.as_u64()?.try_into().ok()?
                };
                if out.insert(Nic(guid(&a["guid"])?), Some(n)).is_some() {
                    return None;
                }
            }
        }
        "disable_telemetry_tasks" => {
            for t in s["tasks"].as_array()? {
                let name = format!("{}{}", t["path"].as_str()?, t["name"].as_str()?);
                let i = TASKS.iter().position(|n| *n == name)?;
                let v = match t["state"].as_str()? {
                    "Disabled" => 0,
                    "Ready" | "Running" | "Queued" => 1,
                    _ => return None,
                };
                if out.insert(Task(i), Some(v)).is_some() {
                    return None;
                }
            }
        }
        _ => return None,
    }
    (!out.is_empty()).then_some(out)
}
pub(super) fn valid(id: &str, s: &Value) -> bool {
    decode(id, s).is_some()
}
pub(super) fn encode(id: &str, state: &State) -> Value {
    let mut s = json!({"tweak":id,"registry":[],"tasks":[],"adapters":[]});
    for (&key, &v) in state {
        match key {
 Tcp(g,i)=>s["registry"].as_array_mut().unwrap().push(json!({"path":format!("{TCP}{}",g.braced()),"name":NAMES[i],"exists":v.is_some(),"kind":"DWord","value":v})),
 Usb(g,dc)=>{s["plan"]=json!(g.to_string());s[if dc{"dc"}else{"ac"}]=json!(v)},
 Nic(g)=>s["adapters"].as_array_mut().unwrap().push(json!({"guid":g.to_string(),"name":g.to_string(),"value":[v]})),
 Task(i)=>{let (path,name)=TASKS[i].rsplit_once('\\').unwrap();s["tasks"].as_array_mut().unwrap().push(json!({"path":format!("{path}\\"),"name":name,"state":if v==Some(0){"Disabled"}else{"Ready"}}))}
 }
    }
    s
}
pub(super) fn desired(key: Target, reset: bool) -> Option<u32> {
    match key {
        Tcp(_, i) => (!reset).then_some(u32::from(i != 2)),
        _ => Some(u32::from(reset)),
    }
}
pub(super) trait Device {
    fn read(&self, key: Target) -> Result<Option<u32>, String>;
    fn write(&self, key: Target, value: Option<u32>) -> Result<(), String>;
}
pub(super) fn apply(device: &impl Device, before: &State, after: &State) -> Result<(), String> {
    if before.is_empty() || before.keys().ne(after.keys()) {
        return Err("Destino original indisponível.".into());
    }
    let mut attempted = Vec::new();
    for (&key, &v) in after {
        let result = (|| {
            if device.read(key)? != before[&key] {
                return Err("Configuração alterada durante a operação.".to_string());
            }
            if v != before[&key] {
                attempted.push(key);
                device.write(key, v)?;
                if device.read(key)? != v {
                    return Err("O Windows não confirmou a gravação.".into());
                }
            }
            Ok(())
        })();
        if let Err(e) = result {
            let mut restored = true;
            for k in attempted.into_iter().rev() {
                if device.read(k) == Ok(after[&k]) {
                    let _ = device.write(k, before[&k]);
                }
                restored &= device.read(k) == Ok(before[&k]);
            }
            return Err(if restored {
                e
            } else {
                format!("{e} Reversão incompleta. Confira o estado antes de repetir.")
            });
        }
    }
    Ok(())
}
