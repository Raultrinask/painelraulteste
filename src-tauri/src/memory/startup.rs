// Altera só o estado de aprovação do usuário. A linha de comando Run fica intacta.
use super::{
    native::{load, save, ResultV},
    *,
};
use std::ptr::{null, null_mut};
use windows_sys::{
    core::w,
    Win32::{Foundation::*, System::Registry::*},
};

struct Key(HKEY);
impl Drop for Key {
    fn drop(&mut self) {
        unsafe {
            RegCloseKey(self.0);
        }
    }
}
fn names() -> Result<Vec<String>, String> {
    let mut h = null_mut();
    let rc = unsafe {
        RegOpenKeyExW(
            HKEY_CURRENT_USER,
            w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run"),
            0,
            KEY_QUERY_VALUE,
            &mut h,
        )
    };
    if rc == ERROR_FILE_NOT_FOUND {
        return Ok(vec![]);
    }
    if rc != 0 {
        return Err("Inicialização indisponível.".into());
    }
    let run = Key(h);
    let mut names = vec![];
    let mut buf = [0u16; 16384];
    for i in 0.. {
        let mut len = buf.len() as u32;
        let mut kind = 0;
        let rc = unsafe {
            RegEnumValueW(
                run.0,
                i,
                buf.as_mut_ptr(),
                &mut len,
                null(),
                &mut kind,
                null_mut(),
                null_mut(),
            )
        };
        if rc == ERROR_NO_MORE_ITEMS {
            break;
        }
        if rc != 0 {
            return Err("Falha ao consultar inicialização.".into());
        }
        if matches!(kind, REG_SZ | REG_EXPAND_SZ) {
            if let Ok(name) = String::from_utf16(&buf[..len as usize]) {
                if startup_name(&name).is_some() {
                    names.push(name)
                }
            }
        }
    }
    Ok(names)
}
fn read(key: &Key, name: &[u16]) -> Result<Option<[u8; 12]>, String> {
    let mut data = [0; 12];
    let mut len = 12;
    let mut kind = 0;
    let rc = unsafe {
        RegQueryValueExW(
            key.0,
            name.as_ptr(),
            null(),
            &mut kind,
            data.as_mut_ptr(),
            &mut len,
        )
    };
    if rc == ERROR_FILE_NOT_FOUND {
        return Ok(None);
    }
    if rc != 0 || len != 12 || kind != REG_BINARY {
        return Err("Estado desconhecido. Revise no Windows.".into());
    }
    Ok(Some(data))
}
pub(super) fn handle(dir: &Path, channel: &str, p: &Value) -> ResultV {
    let change = channel == "apps:toggleTweak";
    let mut h = null_mut();
    let access = if change {
        KEY_QUERY_VALUE | KEY_SET_VALUE
    } else {
        KEY_QUERY_VALUE
    };
    let rc = unsafe {
        RegOpenKeyExW(
            HKEY_CURRENT_USER,
            w!("Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run"),
            0,
            access,
            &mut h,
        )
    };
    if rc != 0 {
        return Err("Confira a inicialização nas Configurações do Windows.".into());
    }
    let key = Key(h);
    let file = dir.join("startup-approval.json");
    let mut saved: BTreeMap<String, Option<[u8; 12]>> = load(&file)?;
    let mut apps = vec![];
    let all = names()?;
    for name in &all {
        let label = startup_name(name).unwrap();
        let wide: Vec<u16> = name.encode_utf16().chain([0]).collect();
        let state = read(&key, &wide);
        let backup = saved.contains_key(name);
        let conflict = match &state {
            Ok(v) if backup => *v != Some(DISABLED) && Some(v) != saved.get(name),
            Ok(v) => !enabled(v),
            Err(_) => true,
        };
        if !change {
            apps.push(json!({"id":name,"name":label,"backup":backup,"conflict":conflict}));
            continue;
        }
        if p["appId"] != *name {
            continue;
        }
        if conflict || p["tweakId"] != "startup" || p["enable"].as_bool() != Some(!backup) {
            return Err("A inicialização mudou. Atualize a lista.".into());
        }
        let before = state?;
        let next = if backup {
            let old = saved[name];
            if !enabled(&old) {
                return Err("Backup de inicialização inválido.".into());
            }
            old
        } else {
            saved.insert(name.clone(), before);
            save(&file, &saved)?;
            Some(DISABLED)
        };
        if read(&key, &wide)? != before || !names()?.contains(name) {
            return Err("Entrada alterada. Backup preservado.".into());
        }
        if next != before {
            let rc = unsafe {
                match next {
                    Some(bytes) => {
                        RegSetValueExW(key.0, wide.as_ptr(), 0, REG_BINARY, bytes.as_ptr(), 12)
                    }
                    None => RegDeleteValueW(key.0, wide.as_ptr()),
                }
            };
            if rc != 0 || read(&key, &wide)? != next {
                return Err("Alteração não confirmada. Backup preservado.".into());
            }
        }
        if backup {
            saved.remove(name);
            save(&file, &saved)?
        }
        return Ok(json!({"ok":true}));
    }
    if change {
        return Err("Entrada indisponível.".into());
    }
    Ok(json!({"ok":true,"apps":apps}))
}
