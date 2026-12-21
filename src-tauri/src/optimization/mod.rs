// O React fornece identificadores. Só o catálogo compilado determina os destinos.
use serde::Deserialize;
use serde_json::{json, Value};
use std::{path::Path, sync::LazyLock};
#[cfg(any(windows, test))]
mod compatibility;
#[cfg(windows)]
mod power;
#[cfg(test)]
mod tests;
#[cfg(windows)]
mod windows;
type Reply = Result<Value, String>;
#[derive(Deserialize)]
struct Rule {
    path: String,
    name: String,
    value: Value,
    default: Value,
}
#[derive(Deserialize)]
struct Tweak {
    id: String,
    rules: Vec<Rule>,
    #[serde(flatten)]
    meta: serde_json::Map<String, Value>,
}
static ITEMS: LazyLock<Vec<Tweak>> = LazyLock::new(|| {
    let items: Vec<Tweak> =
        serde_json::from_str(include_str!("catalog.json")).expect("catálogo de otimizações");
    for t in &items {
        assert!(t
            .id
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b == b'_' || b.is_ascii_digit()));
        for rule in &t.rules {
            assert!(rule.path.starts_with(r"HKCU:\") || rule.path.starts_with(r"HKLM:\"));
            assert!(!rule.name.contains('\0'));
            assert!(rule.value.is_string() || rule.value.is_u64());
            assert!(rule.default.is_null() || rule.default.is_string() == rule.value.is_string());
        }
    }
    items
});
static BATCH: LazyLock<Vec<String>> = LazyLock::new(|| {
    serde_json::from_str(include_str!(
        "../../../src/electron/handlers/batchTweaks.json"
    ))
    .expect("lote de otimização")
});
fn find(id: &str) -> Result<&'static Tweak, String> {
    ITEMS
        .iter()
        .find(|t| t.id == id)
        .ok_or_else(|| "Ajuste desconhecido.".into())
}
fn supported(t: &Tweak, build: u32) -> bool {
    if t.meta.get("requiresWin11Taskbar") == Some(&Value::Bool(true)) {
        build >= 23466
    } else {
        t.meta.get("requiresWin11") != Some(&Value::Bool(true)) || build >= 22000
    }
}
fn catalog(build: u32, cpu: &str) -> Value {
    let dual = cpu.to_ascii_uppercase();
    let warn = dual.contains("RYZEN")
        && ["7900X3D", "7950X3D", "9900X3D", "9950X3D"]
            .iter()
            .any(|n| dual.contains(n));
    let tweaks = ITEMS.iter().map(|t| {
        let mut item=Value::Object(t.meta.clone());
        item["id"]=json!(t.id);
        item["manualOnly"]=json!(!BATCH.contains(&t.id));
        item["compatible"]=json!(supported(t,build));
        if !supported(t,build){
            let reason = if t.id=="enable_taskbar_end_task" {
                "Requer Windows 11 build 23466 ou superior."
            } else {"Requer Windows 11."};
            item["compatibilityReason"]=json!(reason);
        }
        if t.id=="disable_gamebar" && warn {
            item["warning"]=json!("Neste Ryzen X3D de dois CCDs, mantenha a Xbox Game Bar ativa para auxiliar o agendamento de jogos.");
        }
        item
    }).collect::<Vec<_>>();
    json!({"tweaks":tweaks})
}
fn operation(
    channel: &str,
    p: &Value,
    build: u32,
) -> Result<(&'static Tweak, &'static str), String> {
    let ids = p["ids"]
        .as_array()
        .filter(|a| a.len() == 1)
        .ok_or("Escolha um ajuste por vez.")?;
    let t = find(ids[0].as_str().unwrap_or_default())?;
    let action = match channel {
        "opt:apply" => "apply",
        "opt:revert" if t.id != "disable_hpet" => "revert",
        "opt:resetDefault" if t.id != "disable_hpet" => "resetDefault",
        "opt:enableShortcut" if t.id == "disable_gamebar" => "enableShortcut",
        _ => return Err("Ação inválida para este ajuste.".into()),
    };
    if p["batch"] == true && (!BATCH.contains(&t.id) || action == "enableShortcut") {
        return Err("Ajuste exclusivamente individual.".into());
    }
    if !supported(t, build) && action != "revert" {
        return Err("Versão do Windows incompatível.".into());
    }
    Ok((t, action))
}
pub fn request(auth: &crate::auth::Auth, dir: &Path, channel: &str, p: Value) -> Reply {
    let permission = if p["batch"] == true {
        "tweaks.batch_apply"
    } else if matches!(channel, "opt:list" | "opt:status") {
        "tweaks.compatibility_diag"
    } else {
        "tweaks.basic_safe"
    };
    auth.check(permission)?;
    #[cfg(windows)]
    {
        windows::request(&dir.join("optimization"), channel, &p)
    }
    #[cfg(not(windows))]
    {
        let _ = dir;
        match channel {
            "opt:list" => Ok(catalog(0, "")),
            "opt:status" => Ok(
                json!({"ok":true,"checks":ITEMS.iter().map(|t|json!({"id":t.id,"status":"unsupported","message":"Requer Windows."})).collect::<Vec<_>>()}),
            ),
            _ => {
                if channel.starts_with("opt:") {
                    operation(channel, &p, 0)?;
                }
                Err("Este ajuste requer Windows.".into())
            }
        }
    }
}
#[cfg(any(test, windows))]
fn setting<'a>(s: &'a str, key: &str) -> Option<&'a str> {
    s.split(';')
        .filter_map(|part| part.trim().split_once('='))
        .find(|(k, _)| k.eq_ignore_ascii_case(key))
        .map(|(_, v)| v)
}
#[cfg(any(test, windows))]
fn merge(s: &str, key: &str, new: Option<&str>) -> Value {
    let mut out = String::new();
    for part in s.split(';').filter(|v| !v.is_empty()) {
        if !part
            .trim()
            .split_once('=')
            .is_some_and(|(k, _)| k.eq_ignore_ascii_case(key))
        {
            out.push_str(part);
            out.push(';')
        }
    }
    if let Some(v) = new {
        out.push_str(key);
        out.push('=');
        out.push_str(v);
        out.push(';')
    }
    if out.is_empty() {
        Value::Null
    } else {
        Value::String(out)
    }
}
#[cfg(any(test, windows))]
fn valid(t: &Tweak, s: &Value) -> bool {
    if t.rules.is_empty()
        || s["tweak"] != t.id
        || (s["manualGameBar"] == true && t.id != "disable_gamebar")
    {
        return false;
    }
    let Some(entries) = s["registry"]
        .as_array()
        .filter(|a| a.len() == t.rules.len())
    else {
        return false;
    };
    t.rules.iter().zip(entries).all(|(r, e)| {
        e["path"] == r.path
            && e["name"] == r.name
            && match e["exists"].as_bool() {
                Some(false) => e["value"].is_null(),
                Some(true) if r.value.is_string() => {
                    e["kind"] == "String"
                        && e["value"]
                            .as_str()
                            .is_some_and(|s| s.len() <= 16384 && !s.contains('\0'))
                }
                Some(true) => {
                    e["kind"] == "DWord"
                        && e["value"].as_u64().is_some_and(|v| v <= u32::MAX.into())
                }
                None => false,
            }
    })
}
#[cfg(any(test, windows))]
fn capture(t: &Tweak, values: &[Value], shortcut: bool) -> Value {
    let entries=t.rules.iter().zip(values).map(|(r,v)|json!({"path":r.path,"name":r.name,"exists":!v.is_null(),"kind":if r.value.is_string(){"String"}else{"DWord"},"value":v})).collect::<Vec<_>>();
    json!({"tweak":t.id,"manualGameBar":shortcut,"registry":entries})
}
#[cfg(any(test, windows))]
fn targets(
    t: &Tweak,
    action: &str,
    current: &[Value],
    backup: Option<&Value>,
) -> Result<Vec<Value>, String> {
    if current.len() != t.rules.len() || t.rules.is_empty() || backup.is_some_and(|s| !valid(t, s))
    {
        return Err("Cópia ou leitura incompatível.".into());
    }
    let mut values = match action {
        "revert" => backup.ok_or("Sem backup para reverter.")?["registry"]
            .as_array()
            .unwrap()
            .iter()
            .map(|e| e["value"].clone())
            .collect(),
        "resetDefault" if backup.is_none() => t.rules.iter().map(|r| r.default.clone()).collect(),
        "enableShortcut" if t.id == "disable_gamebar" && current[0] == 0 && backup.is_none() => {
            vec![json!(1)]
        }
        "apply" if backup.is_none() => t.rules.iter().map(|r| r.value.clone()).collect(),
        _ => return Err("O estado mudou. Atualize a lista e confira o backup.".into()),
    };
    if t.id == "dxgi_flip_model" {
        let key = "SwapEffectUpgradeEnable";
        let v = setting(values[0].as_str().unwrap_or_default(), key)
            .filter(|v| matches!(*v, "0" | "1"));
        values[0] = merge(current[0].as_str().unwrap_or_default(), key, v);
    }
    Ok(values)
}
#[cfg(any(test, windows))]
trait Registry {
    fn read(&self, r: &Rule) -> Reply;
    fn write(&mut self, r: &Rule, v: &Value) -> Result<(), String>;
}
#[cfg(any(test, windows))]
fn update(
    reg: &mut impl Registry,
    t: &Tweak,
    before: &[Value],
    after: &[Value],
) -> Result<(), String> {
    for (i, r) in t.rules.iter().enumerate() {
        let mut written = false;
        let result = (|| {
            if reg.read(r)? != before[i] {
                return Err("O Windows alterou o valor durante a operação.".to_owned());
            }
            if before[i] != after[i] {
                reg.write(r, &after[i])?;
                written = true;
            }
            if reg.read(r)? != after[i] {
                return Err("O Windows não confirmou o valor.".into());
            }
            Ok(())
        })();
        if let Err(e) = result {
            let mut failed = false;
            for j in (0..i + usize::from(written)).rev() {
                let key = &t.rules[j];
                if before[j] == after[j] {
                    continue;
                }
                if reg.read(key).ok().as_ref() == Some(&after[j]) {
                    let _ = reg.write(key, &before[j]);
                }
                failed |= reg.read(key).ok().as_ref() != Some(&before[j]);
            }
            return Err(if failed {
                format!("{e} Reversão incompleta. Confira o backup.")
            } else {
                e
            });
        }
    }
    Ok(())
}

#[cfg(any(windows, test))]
fn backup(dir: &Path, t: &Tweak) -> Result<Option<Value>, String> {
    use std::{fs, io::ErrorKind};
    let path = dir.join(format!("{}.snapshot.json", t.id));
    match fs::symlink_metadata(&path) {
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
        Ok(m) if m.is_file() && m.len() <= 1024 * 1024 => {}
        _ => return Err("Backup ilegível ou incompatível.".into()),
    }
    let data = fs::read_to_string(path).map_err(|e| e.to_string())?;
    let v: Value = serde_json::from_str(data.trim_start_matches('\u{feff}'))
        .map_err(|_| "Backup corrompido.")?;
    let compatible = if t.rules.is_empty() {
        compatibility::valid(&t.id, &v)
    } else {
        valid(t, &v)
    };
    if compatible {
        Ok(Some(v))
    } else {
        Err("Backup inválido. Configuração preservada.".into())
    }
}
