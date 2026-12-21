use super::*;
use crate::memory::save;
use std::{
    fs,
    io::{ErrorKind, Write},
    sync::Mutex,
    time::{Instant, SystemTime, UNIX_EPOCH},
};
use winreg::{enums::*, RegKey};
mod gpu;
static LOCK: Mutex<()> = Mutex::new(());
struct Windows;
fn key(path: &str) -> (RegKey, &str) {
    let (root, sub) = path.split_once(":\\").expect("registro do catálogo");
    (
        RegKey::predef(match root {
            "HKLM" => HKEY_LOCAL_MACHINE,
            "HKCU" => HKEY_CURRENT_USER,
            _ => unreachable!(),
        }),
        sub,
    )
}
fn error(e: std::io::Error) -> String {
    e.to_string()
}
impl Registry for Windows {
    fn read(&self, r: &Rule) -> Reply {
        let (root, path) = key(&r.path);
        let raw = match root
            .open_subkey_with_flags(path, KEY_QUERY_VALUE)
            .and_then(|k| k.get_raw_value(&r.name))
        {
            Ok(v) => v,
            Err(e) if e.kind() == ErrorKind::NotFound => return Ok(Value::Null),
            Err(e) => return Err(error(e)),
        };
        match raw.vtype {
            REG_DWORD if raw.bytes.len() == 4 && r.value.is_number() => Ok(json!(
                u32::from_le_bytes(raw.bytes.as_ref().try_into().unwrap())
            )),
            REG_SZ if r.value.is_string() && raw.bytes.len() % 2 == 0 => {
                let mut data = raw
                    .bytes
                    .chunks_exact(2)
                    .map(|b| u16::from_le_bytes([b[0], b[1]]))
                    .collect::<Vec<_>>();
                if data.last() == Some(&0) {
                    data.pop();
                }
                if data.contains(&0) {
                    return Err("Texto inválido no Registro.".into());
                }
                Ok(json!(
                    String::from_utf16(&data).map_err(|_| "Valor de texto inválido.")?
                ))
            }
            _ => Err("Tipo de Registro inesperado. Valor preservado.".into()),
        }
    }
    fn write(&mut self, r: &Rule, v: &Value) -> Result<(), String> {
        let (root, path) = key(&r.path);
        if v.is_null() {
            return root
                .open_subkey_with_flags(path, KEY_SET_VALUE)
                .and_then(|k| k.delete_value(&r.name))
                .map_err(error);
        }
        let (k, _) = root
            .create_subkey_with_flags(path, KEY_SET_VALUE)
            .map_err(error)?;
        if let Some(text) = v.as_str() {
            k.set_value(&r.name, &text).map_err(error)
        } else {
            let n = v
                .as_u64()
                .and_then(|v| u32::try_from(v).ok())
                .ok_or("DWORD inválido.")?;
            k.set_value(&r.name, &n).map_err(error)
        }
    }
}
fn build() -> u32 {
    RegKey::predef(HKEY_LOCAL_MACHINE)
        .open_subkey(r"SOFTWARE\Microsoft\Windows NT\CurrentVersion")
        .and_then(|k| k.get_value::<String, _>("CurrentBuildNumber"))
        .ok()
        .and_then(|n| n.parse().ok())
        .unwrap_or_default()
}
fn cpu() -> String {
    RegKey::predef(HKEY_LOCAL_MACHINE)
        .open_subkey(r"HARDWARE\DESCRIPTION\System\CentralProcessor\0")
        .and_then(|k| k.get_value("ProcessorNameString"))
        .unwrap_or_default()
}
fn read(t: &Tweak) -> Result<Vec<Value>, String> {
    t.rules.iter().map(|r| Windows.read(r)).collect()
}
fn backup(dir: &Path, t: &Tweak) -> Result<Option<Value>, String> {
    let path = dir.join(format!("{}.snapshot.json", t.id));
    match fs::symlink_metadata(&path) {
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
        Ok(m) if m.is_file() && m.len() <= 1024 * 1024 => {}
        _ => return Err("Backup ilegível ou incompatível.".into()),
    }
    let data = fs::read_to_string(path).map_err(error)?;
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
fn check(dir: &Path, t: &Tweak, build: u32, extra: &[Value]) -> Value {
    let mut check = if !supported(t, build) {
        json!({"status":"unsupported"})
    } else if t.rules.is_empty() {
        extra.iter().find(|v| v["id"] == t.id).cloned().unwrap_or(
            json!({"status":"unknown","message":"Verificação especializada indisponível."}),
        )
    } else {
        match read(t) {
            Ok(current) => {
                let active = if t.id == "dxgi_flip_model" {
                    setting(
                        current[0].as_str().unwrap_or_default(),
                        "SwapEffectUpgradeEnable",
                    ) == Some("1")
                } else {
                    t.rules.iter().zip(current).all(|(r, v)| r.value == v)
                };
                json!({"status":if active{"applied"}else{"not-applied"}})
            }
            Err(e) => json!({"status":"unknown","message":e}),
        }
    };
    check["id"] = json!(t.id);
    let state = match backup(dir, t) {
        Ok(Some(v)) => {
            check["manualGameBar"] = json!(v["manualGameBar"] == true);
            "valid"
        }
        Ok(None) if t.id == "disable_hpet" => "manual",
        Ok(None) => "missing",
        Err(_) => "invalid",
    };
    check["backup"] = json!(state);
    check["canRestore"] = json!(state == "valid");
    check
}
fn change(dir: &Path, t: &Tweak, action: &str) -> Result<(), String> {
    let old = backup(dir, t)?;
    if t.rules.is_empty() {
        if (action == "revert") != old.is_some() {
            return Err("Confira o backup antes de alterar este ajuste.".into());
        }
        return compatibility::change(dir, &t.id, action);
    }
    let current = read(t)?;
    let desired = targets(t, action, &current, old.as_ref())?;
    let path = dir.join(format!("{}.snapshot.json", t.id));
    if matches!(action, "apply" | "enableShortcut") {
        let snap = capture(t, &current, action == "enableShortcut");
        if !valid(t, &snap) {
            return Err("Não foi possível guardar os valores anteriores.".into());
        }
        save(&path, &snap)?;
        if backup(dir, t)?.as_ref() != Some(&snap) {
            return Err("Backup não confirmado.".into());
        }
    }
    if let Err(err) = update(&mut Windows, t, &current, &desired) {
        // Só descarte a nova cópia quando a leitura comprovar a reversão completa.
        if matches!(action, "apply" | "enableShortcut") && read(t).is_ok_and(|v| v == current) {
            fs::remove_file(&path).map_err(error)?;
        }
        return Err(err);
    }
    if read(t)? != desired {
        return Err("O Windows não confirmou o resultado.".into());
    }
    if action == "revert" {
        fs::remove_file(path).map_err(error)?
    }
    Ok(())
}
fn log(dir: &Path, row: &Value) {
    let file = dir.join("audit.jsonl");
    if file.metadata().is_ok_and(|m| m.len() > 2_000_000) {
        let _ = fs::rename(&file, dir.join("audit.previous.jsonl"));
    }
    if let Ok(mut f) = fs::OpenOptions::new().append(true).create(true).open(file) {
        let _ = writeln!(f, "{row}");
    }
}
pub(super) fn request(dir: &Path, channel: &str, p: &Value) -> Reply {
    if channel == "opt:list" {
        return Ok(catalog(build(), &cpu()));
    }
    if channel.starts_with("gpu:") {
        return gpu::request(channel, p);
    }
    if channel.starts_with("power_manager:") {
        return power::request(channel, p);
    }
    let _lock = LOCK.lock().map_err(|_| "Otimização indisponível.")?;
    let build = build();
    if channel == "opt:status" {
        let extra = compatibility::status(None).unwrap_or_default();
        let checks = ITEMS
            .iter()
            .map(|t| check(dir, t, build, &extra))
            .collect::<Vec<_>>();
        return Ok(json!({"ok":true,"checks":checks}));
    }
    let (t, action) = operation(channel, p, build)?;
    fs::create_dir_all(dir).map_err(error)?;
    let start = Instant::now();
    let result = change(dir, t, action);
    let extra = if t.rules.is_empty() {
        compatibility::status(Some(&t.id)).unwrap_or_default()
    } else {
        vec![]
    };
    let state = check(dir, t, build, &extra);
    let confirmed = match action {
        "apply" => {
            state["status"] == "applied" && (t.id == "disable_hpet" || state["backup"] == "valid")
        }
        "enableShortcut" => state["status"] == "not-applied" && state["backup"] == "valid",
        "revert" => {
            state["backup"] == "missing"
                && matches!(state["status"].as_str(), Some("applied" | "not-applied"))
        }
        _ => state["status"] == "not-applied",
    };
    let ok = result.is_ok() && confirmed;
    let message = result.err().unwrap_or_else(|| {
        if !confirmed {
            "O Windows não confirmou a alteração."
        } else if action == "revert" {
            "Configuração anterior restaurada."
        } else {
            "Alteração confirmada no Windows."
        }
        .into()
    });
    let row = json!({"id":t.id,"action":action,"ok":ok,"check":state,"message":message,"durationMs":start.elapsed().as_millis(),"timestamp":SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs()});
    log(dir, &row);
    Ok(json!({"ok":ok,"results":[row],"error":if ok{None}else{Some(message)}}))
}
