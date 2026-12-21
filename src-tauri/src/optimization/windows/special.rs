use super::*;
use ::windows::{
    core::BSTR,
    Win32::{
        Foundation::{VARIANT_FALSE, VARIANT_TRUE},
        System::{
            Com::{CoCreateInstance, CLSCTX_INPROC_SERVER},
            TaskScheduler::{IRegisteredTask, ITaskService, TaskScheduler},
            Variant::VARIANT,
        },
    },
};
use compatibility::{Target::*, *};
use uuid::Uuid;
use wmi::{COMLibrary, Variant, WMIConnection};

thread_local! {static COM:Option<COMLibrary>=COMLibrary::new().ok();}
fn com() -> Result<COMLibrary, String> {
    COM.with(|c| *c).ok_or("COM indisponível.".into())
}
fn err(e: impl ToString) -> String {
    e.to_string()
}

// Só a entrada de inicialização atual e o elemento useplatformclock.
fn hpet(remove: bool) -> Result<bool, String> {
    const CLOCK: u32 = 0x260000a2;
    let db = WMIConnection::with_namespace_path(r"ROOT\WMI", com()?).map_err(err)?;
    let call = |path: &str, method: &str, input: Option<&wmi::IWbemClassWrapper>| {
        let out = db
            .exec_method(path, method, input)
            .map_err(err)?
            .ok_or("BCD indisponível.")?;
        match out.get_property("ReturnValue").map_err(err)? {
            Variant::Bool(true) => Ok(out),
            _ => Err(format!("O BCD recusou {method}.")),
        }
    };
    let input = |class: &str, method: &str| {
        db.get_object(class)
            .map_err(err)?
            .get_method(method)
            .map_err(err)?
            .ok_or("Método BCD indisponível.".to_string())?
            .spawn_instance()
            .map_err(err)
    };
    let args = input("BcdStore", "OpenObject")?;
    args.put_property(
        "Id",
        Variant::String("{fa926493-6f1c-4193-a414-58f0b2456d1e}".into()),
    )
    .map_err(err)?;
    let out = call(r#"BcdStore.FilePath="""#, "OpenObject", Some(&args))?;
    let Variant::Object(obj) = out.get_property("Object").map_err(err)? else {
        return Err("Entrada BCD ausente.".into());
    };
    let Variant::String(id) = obj.get_property("Id").map_err(err)? else {
        return Err("Entrada BCD inválida.".into());
    };
    let guid = Uuid::parse_str(&id).map_err(err)?;
    let path = format!(r#"BcdObject.Id="{}",StoreFilePath="""#, guid.braced());
    let types = call(&path, "EnumerateElementTypes", None)?
        .get_property("Types")
        .map_err(err)?;
    let Variant::Array(types) = types else {
        return Err("Tipos BCD indisponíveis.".into());
    };
    if types.is_empty() {
        return Err("Entrada BCD vazia.".into());
    }
    let mut present = false;
    for value in types {
        present |= match value {
            Variant::UI4(n) => n == CLOCK,
            Variant::I4(n) => n as u32 == CLOCK,
            _ => return Err("Tipo BCD inválido.".into()),
        }
    }
    if remove && present {
        let args = input("BcdObject", "DeleteElement")?;
        args.put_property("Type", Variant::I4(CLOCK as i32))
            .map_err(err)?;
        call(&path, "DeleteElement", Some(&args))?;
        return hpet(false);
    }
    Ok(!present)
}

enum Endpoint {
    Tcp(RegKey, usize),
    Usb(Uuid, bool),
    Task(IRegisteredTask),
    Nic {
        key: RegKey,
        guid: Uuid,
        keyword: &'static str,
        db: WMIConnection,
        path: String,
    },
}
type Devices = std::collections::BTreeMap<Target, Endpoint>;
fn adapter_id(key: &RegKey) -> Result<Uuid, String> {
    let s: String = key.get_value("NetCfgInstanceId").map_err(error)?;
    Uuid::parse_str(&s).map_err(err)
}
impl Device for Devices {
    fn read(&self, k: Target) -> Result<Option<u32>, String> {
        Ok(Some(match &self[&k] {
            Endpoint::Tcp(key, i) => match key.get_raw_value(NAMES[*i]) {
                Ok(v) if v.vtype == REG_DWORD && v.bytes.len() == 4 => {
                    u32::from_le_bytes(v.bytes.as_ref().try_into().unwrap())
                }
                Ok(_) => return Err("Valor TCP incompatível.".into()),
                Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
                Err(e) => return Err(error(e)),
            },
            Endpoint::Usb(g, dc) => power::usb(*g, *dc, None)?,
            Endpoint::Task(t) => u32::from(unsafe { t.Enabled() }.map_err(err)? != VARIANT_FALSE),
            Endpoint::Nic {
                key, guid, keyword, ..
            } => {
                if adapter_id(key)? != *guid {
                    return Err("Adaptador alterado.".into());
                }
                let raw = key.get_raw_value(keyword).map_err(error)?;
                if raw.vtype != REG_SZ {
                    return Err("Tipo de propriedade incompatível.".into());
                }
                key.get_value::<String, _>(keyword)
                    .map_err(error)?
                    .parse()
                    .map_err(err)?
            }
        }))
    }
    fn write(&self, k: Target, v: Option<u32>) -> Result<(), String> {
        let value = || v.ok_or("Valor ausente.".to_string());
        match &self[&k] {
            Endpoint::Tcp(key, i) => match v {
                Some(n) => key.set_value(NAMES[*i], &n),
                None => key.delete_value(NAMES[*i]),
            }
            .map_err(error),
            Endpoint::Usb(g, dc) => power::usb(*g, *dc, Some(value()?)).map(|_| ()),
            Endpoint::Task(t) => unsafe {
                t.SetEnabled(if value()? == 0 {
                    VARIANT_FALSE
                } else {
                    VARIANT_TRUE
                })
            }
            .map_err(err),
            Endpoint::Nic {
                key,
                keyword,
                guid,
                db,
                path,
            } => {
                if adapter_id(key)? != *guid {
                    return Err("Adaptador alterado.".into());
                }
                key.set_value(keyword, &value()?.to_string())
                    .map_err(error)?;
                let out = db
                    .exec_method(path, "Restart", None)
                    .map_err(err)?
                    .ok_or("Reinicialização não confirmada.")?;
                match out.get_property("ReturnValue").map_err(err)? {
                    Variant::UI4(0) | Variant::I4(0) => Ok(()),
                    _ => Err("O driver recusou a reinicialização.".into()),
                }
            }
        }
    }
}
fn devices(id: &str, saved: Option<&State>, write: bool) -> Result<Devices, String> {
    let mut d = Devices::new();
    let wanted = |k: &Target| saved.is_none_or(|s| s.contains_key(k));
    let access = KEY_READ | if write { KEY_SET_VALUE } else { 0 };
    let root = RegKey::predef(HKEY_LOCAL_MACHINE);
    match id {
        "disable_usb_selective_suspend" => {
            let g = match saved.and_then(|s| s.keys().next()) {
                Some(Usb(g, _)) => *g,
                _ => power::active()?,
            };
            for dc in [false, true] {
                d.insert(Usb(g, dc), Endpoint::Usb(g, dc));
            }
        }
        "disable_nagle" => {
            let base = root
                .open_subkey(TCP.trim_start_matches(r"HKLM:\").trim_end_matches('\\'))
                .map_err(error)?;
            for name in base.enum_keys() {
                let name = name.map_err(error)?;
                let Ok(g) = Uuid::parse_str(&name) else {
                    continue;
                };
                if !wanted(&Tcp(g, 0)) {
                    continue;
                }
                for i in 0..3 {
                    d.insert(
                        Tcp(g, i),
                        Endpoint::Tcp(
                            base.open_subkey_with_flags(&name, access).map_err(error)?,
                            i,
                        ),
                    );
                }
            }
        }
        "disable_telemetry_tasks" => {
            let _com = com()?;
            unsafe {
                let service: ITaskService =
                    CoCreateInstance(&TaskScheduler, None, CLSCTX_INPROC_SERVER).map_err(err)?;
                let empty = VARIANT::default();
                service
                    .Connect(&empty, &empty, &empty, &empty)
                    .map_err(err)?;
                for (i, path) in TASKS.iter().enumerate() {
                    if !wanted(&Task(i)) {
                        continue;
                    }
                    let (folder, name) = path.rsplit_once('\\').unwrap();
                    match service
                        .GetFolder(&BSTR::from(folder))
                        .and_then(|f| f.GetTask(&BSTR::from(name)))
                    {
                        Ok(t) => {
                            d.insert(Task(i), Endpoint::Task(t));
                        }
                        Err(e) if matches!(e.code().0 as u32, 0x80070002 | 0x80070003) => continue,
                        Err(e) => return Err(err(e)),
                    }
                }
            }
        }
        "disable_nic_eee" | "disable_nic_interrupt_moderation" => {
            let keyword = if id == "disable_nic_eee" {
                "*EEE"
            } else {
                "*InterruptModeration"
            };
            let db =
                WMIConnection::with_namespace_path(r"ROOT\StandardCimv2", com()?).map_err(err)?;
            let base=root.open_subkey(r"SYSTEM\CurrentControlSet\Control\Class\{4d36e972-e325-11ce-bfc1-08002be10318}").map_err(error)?;
            let mut keys = std::collections::HashMap::new();
            for name in base.enum_keys() {
                let name = name.map_err(error)?;
                if name.len() != 4 || !name.bytes().all(|c| c.is_ascii_digit()) {
                    continue;
                }
                let key = base.open_subkey(&name).map_err(error)?;
                if let Ok(g) = adapter_id(&key) {
                    if keys.insert(g, name).is_some() {
                        return Err("Identificador de rede duplicado.".into());
                    }
                }
            }
            let query = if saved.is_some() {
                "SELECT * FROM MSFT_NetAdapter"
            } else {
                "SELECT * FROM MSFT_NetAdapter WHERE InterfaceOperationalStatus = 1 AND Hidden = FALSE"
            };
            for a in db.exec_query(query).map_err(err)? {
                let a = a.map_err(err)?;
                let Variant::String(s) = a.get_property("InterfaceGuid").map_err(err)? else {
                    continue;
                };
                let g = Uuid::parse_str(&s).map_err(err)?;
                if !wanted(&Nic(g)) {
                    continue;
                }
                let Some(name) = keys.get(&g) else { continue };
                let key = base.open_subkey(name).map_err(error)?;
                match key.get_raw_value(keyword) {
                    Ok(_) => {}
                    Err(e) if e.kind() == ErrorKind::NotFound => continue,
                    Err(e) => return Err(error(e)),
                }
                let key = base.open_subkey_with_flags(name, access).map_err(error)?;
                d.insert(
                    Nic(g),
                    Endpoint::Nic {
                        key,
                        guid: g,
                        keyword,
                        db: db.clone(),
                        path: a.path().map_err(err)?,
                    },
                );
            }
        }
        _ => return Err("Ajuste inválido.".into()),
    }
    if saved.is_some_and(|s| s.keys().ne(d.keys())) {
        return Err("Destino original indisponível. Backup mantido.".into());
    }
    Ok(d)
}
fn capture(d: &Devices) -> Result<State, String> {
    d.keys().map(|&k| Ok((k, d.read(k)?))).collect()
}
fn inspect(id: &str) -> Result<&'static str, String> {
    let on = if id == "disable_hpet" {
        hpet(false)?
    } else {
        let d = devices(id, None, false)?;
        if d.is_empty() {
            return Ok("unsupported");
        }
        let state = capture(&d)?;
        if id == "disable_nagle" {
            // Como no Electron, interfaces sem IP só contam se já estiverem configuradas.
            let mut configured = false;
            for (&k, endpoint) in &d {
                if let (Tcp(g, 0), Endpoint::Tcp(key, _)) = (k, endpoint) {
                    let active = (0..3).all(|i| state[&Tcp(g, i)] == desired(Tcp(g, i), false));
                    if !active
                        && (key
                            .get_value::<String, _>("DhcpIPAddress")
                            .is_ok_and(|s| !s.is_empty())
                            || key.get_raw_value("IPAddress").is_ok())
                    {
                        return Ok("not-applied");
                    }
                    configured |= active;
                }
            }
            configured
        } else {
            state.iter().all(|(&k, &v)| v == desired(k, false))
        }
    };
    Ok(if on { "applied" } else { "not-applied" })
}
pub(super) fn status(id: Option<&str>) -> Vec<Value> {
    ITEMS
        .iter()
        .filter(|t| t.rules.is_empty() && id.is_none_or(|v| v == t.id))
        .map(|t| match inspect(&t.id) {
            Ok(s) => json!({"id":t.id,"status":s}),
            Err(e) => json!({"id":t.id,"status":"unknown","message":e}),
        })
        .collect()
}
pub(super) fn change(
    dir: &Path,
    t: &Tweak,
    action: &str,
    old: Option<&Value>,
) -> Result<(), String> {
    let id = t.id.as_str();
    if id == "disable_hpet" {
        return if action == "apply" && hpet(true)? {
            Ok(())
        } else {
            Err("Remoção de useplatformclock não confirmada.".into())
        };
    }
    let saved = old
        .map(|s| decode(id, s).ok_or("Cópia inválida."))
        .transpose()?;
    let d = devices(id, saved.as_ref(), true)?;
    let before = capture(&d)?;
    if before.is_empty() {
        return Err("Nenhum destino compatível.".into());
    }
    let after = saved.unwrap_or_else(|| {
        before
            .keys()
            .map(|&k| (k, desired(k, action == "resetDefault")))
            .collect()
    });
    let path = dir.join(format!("{id}.snapshot.json"));
    if action == "apply" {
        let snap = encode(id, &before);
        if decode(id, &snap).as_ref() != Some(&before) {
            return Err("Cópia incompleta.".into());
        }
        save(&path, &snap)?;
        if backup(dir, t)?.as_ref() != Some(&snap) {
            return Err("Backup não confirmado.".into());
        }
    }
    if let Err(e) = apply(&d, &before, &after) {
        // Uma leitura do Registro não confirma o reinício de um driver.
        if action == "apply"
            && !id.starts_with("disable_nic_")
            && capture(&d).as_ref() == Ok(&before)
        {
            fs::remove_file(path).map_err(error)?;
        }
        return Err(e);
    }
    if capture(&d)? != after {
        return Err("Estado final não confirmado.".into());
    }
    if action == "revert" {
        fs::remove_file(path).map_err(error)?;
    }
    Ok(())
}

#[test]
#[ignore = "Leitura dos provedores em Windows com privilégios administrativos"]
fn windows_special_read_only() {
    let checks = status(None);
    assert_eq!(checks.len(), 6);
    for c in checks {
        println!("{c}");
        assert_ne!(c["status"], "unknown", "{c}");
    }
}
