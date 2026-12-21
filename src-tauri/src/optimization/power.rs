use super::*;
use std::{
    ptr::{null, null_mut},
    sync::Mutex,
};
use uuid::Uuid;
use windows_sys::{
    core::GUID,
    Win32::{Foundation::*, System::Power::*},
};

fn check(rc: u32) -> Result<(), String> {
    if rc == 0 {
        Ok(())
    } else {
        Err(std::io::Error::from_raw_os_error(rc as i32).to_string())
    }
}
fn id(g: GUID) -> Uuid {
    Uuid::from_fields(g.data1, g.data2, g.data3, &g.data4)
}
fn allocated(f: impl FnOnce(*mut *mut GUID) -> u32) -> Result<GUID, String> {
    let mut p = null_mut();
    check(f(&mut p))?;
    if p.is_null() {
        return Err("Plano de energia indisponível.".into());
    }
    // O Windows aloca o GUID nas consultas do plano ativo e na duplicação.
    unsafe {
        let g = *p;
        LocalFree(p.cast());
        Ok(g)
    }
}
fn plans() -> Result<Vec<Value>, String> {
    let active = id(allocated(|p| unsafe {
        PowerGetActiveScheme(null_mut(), p)
    })?);
    let mut list = vec![];
    for index in 0.. {
        let mut g = GUID::default();
        let mut len = size_of::<GUID>() as u32;
        let rc = unsafe {
            PowerEnumerate(
                null_mut(),
                null(),
                null(),
                ACCESS_SCHEME,
                index,
                (&mut g as *mut GUID).cast(),
                &mut len,
            )
        };
        if rc == ERROR_NO_MORE_ITEMS {
            break;
        }
        check(rc)?;
        let guid = id(g);
        let mut buf = [0u16; 1024];
        let mut bytes = size_of_val(&buf) as u32;
        let name = if unsafe {
            PowerReadFriendlyName(
                null_mut(),
                &g,
                null(),
                null(),
                buf.as_mut_ptr().cast(),
                &mut bytes,
            )
        } == 0
        {
            String::from_utf16_lossy(&buf[..buf.iter().position(|v| *v == 0).unwrap_or(buf.len())])
        } else {
            guid.to_string()
        };
        list.push(json!({"guid":guid.to_string(),"active":active==guid,"raul":name.to_uppercase().starts_with("RAUL OTIMIZA"),"name":name}));
    }
    if !list.iter().any(|p| p["active"] == true) {
        return Err("Plano ativo não identificado.".into());
    }
    Ok(list)
}
fn create() -> Result<GUID, String> {
    let high = GUID::from_u128(0x8c5e7fdae8bf4a969a85a6e23a8c635c);
    let g = allocated(|p| unsafe { PowerDuplicateScheme(null_mut(), &high, p) })?;
    let name: Vec<u16> = "RAUL OTIMIZAÇÃO".encode_utf16().chain([0]).collect();
    if let Err(e) = check(unsafe {
        PowerWriteFriendlyName(
            null_mut(),
            &g,
            null(),
            null(),
            name.as_ptr().cast(),
            (name.len() * 2) as u32,
        )
    }) {
        unsafe {
            PowerDeleteScheme(null_mut(), &g);
        }
        return Err(e);
    }
    Ok(g)
}
pub(super) fn request(channel: &str, p: &Value) -> Reply {
    static LOCK: Mutex<()> = Mutex::new(());
    let _lock = LOCK.lock().map_err(|_| "Energia indisponível.")?;
    let list = plans()?;
    let target = match channel {
        "power_manager:getPlans" => return Ok(json!({"ok":true,"plans":list})),
        "power_manager:createRaulPlan" => list.iter().find(|v| v["raul"] == true),
        "power_manager:setPlan" => Some(
            list.iter()
                .find(|v| v["guid"] == p["guid"])
                .ok_or("Plano indisponível.")?,
        ),
        _ => return Err("Operação inválida.".into()),
    };
    let g = match target {
        Some(row) => GUID::from_u128(
            Uuid::parse_str(row["guid"].as_str().unwrap_or_default())
                .map_err(|_| "GUID inválido.")?
                .as_u128(),
        ),
        None => create()?,
    };
    if let Err(e) = check(unsafe { PowerSetActiveScheme(null_mut(), &g) }) {
        if target.is_none() {
            unsafe {
                PowerDeleteScheme(null_mut(), &g);
            }
        }
        return Err(e);
    }
    let updated = plans()?;
    let guid = id(g).to_string();
    if !updated
        .iter()
        .any(|v| v["active"] == true && v["guid"] == guid)
    {
        return Err("O Windows não confirmou a troca de plano.".into());
    }
    Ok(json!({"ok":true,"plans":updated,"guid":guid}))
}

pub(super) fn active() -> Result<Uuid, String> {
    allocated(|p| unsafe { PowerGetActiveScheme(null_mut(), p) }).map(id)
}
pub(super) fn usb(plan: Uuid, dc: bool, write: Option<u32>) -> Result<u32, String> {
    let g = GUID::from_u128(plan.as_u128());
    let sub = GUID::from_u128(0x2a737441_1930_4402_8d77_b2bebba308a3);
    let setting = GUID::from_u128(0x48e6b7a6_50f5_4782_a5d4_53bb8f07e226);
    let mut value = 0;
    unsafe {
        if let Some(v) = write {
            let set = if dc {
                PowerWriteDCValueIndex
            } else {
                PowerWriteACValueIndex
            };
            check(set(null_mut(), &g, &sub, &setting, v))?;
            if active()? == plan {
                check(PowerSetActiveScheme(null_mut(), &g))?;
            }
        }
        let get = if dc {
            PowerReadDCValueIndex
        } else {
            PowerReadACValueIndex
        };
        check(get(null_mut(), &g, &sub, &setting, &mut value))?;
    }
    if value > 1 {
        return Err("Plano USB incompatível.".into());
    }
    Ok(value)
}
