// As duas versões compartilham a lista fechada de serviços e recomendações.
#[cfg(any(test, windows))]
use serde_json::json;
use serde_json::Value;
use std::{path::Path, sync::LazyLock};
static ITEMS: LazyLock<Vec<Value>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../src/electron/handlers/services.json"))
        .expect("catálogo de serviços")
});
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Row {
    id: &'static str,
    name: &'static str,
    description: &'static str,
    recommendation: &'static str,
    startup_type: &'static str,
    status: &'static str,
    is_installed: bool,
    is_running: bool,
}
#[derive(serde::Serialize)]
#[serde(untagged)]
pub enum Response {
    List {
        ok: bool,
        services: Vec<Row>,
        #[serde(rename = "scannedAt")]
        scanned_at: u128,
    },
    Change(Value),
}
type Reply = Result<Response, String>;

fn target(p: &Value) -> Result<(&'static str, u32), String> {
    let id = p["id"].as_str().ok_or("Serviço inválido.")?;
    let item = ITEMS
        .iter()
        .find(|s| {
            s["id"]
                .as_str()
                .is_some_and(|name| name.eq_ignore_ascii_case(id))
        })
        .ok_or("Serviço fora do catálogo.")?;
    if p["batch"] == true && p["state"] != item["recommendation"] {
        return Err("Recomendação inválida.".into());
    }
    let mode = match p["state"].as_str() {
        Some("automatic") => 2,
        Some("manual") => 3,
        Some("disabled") => 4,
        _ => return Err("Modo de inicialização inválido.".into()),
    };
    Ok((item["id"].as_str().unwrap(), mode))
}
#[cfg(any(test, windows))]
fn mode(n: u32) -> &'static str {
    match n {
        2 => "automatic",
        3 => "manual",
        4 => "disabled",
        _ => "unknown",
    }
}
#[cfg(any(test, windows))]
fn list(mut query: impl FnMut(&str) -> Option<(u32, &'static str)>) -> Vec<Row> {
    ITEMS
        .iter()
        .map(|s| {
            let id = s["id"].as_str().unwrap();
            let actual = query(id);
            let (startup_type, status) = actual
                .map(|(n, status)| (mode(n), status))
                .unwrap_or(("not_installed", "NotInstalled"));
            Row {
                id,
                name: s["name"].as_str().unwrap(),
                description: s["description"].as_str().unwrap(),
                recommendation: s["recommendation"].as_str().unwrap(),
                startup_type,
                status,
                is_installed: actual.is_some(),
                is_running: status == "Running",
            }
        })
        .collect()
}
pub fn request(auth: &crate::auth::Auth, dir: &Path, channel: &str, p: Value) -> Reply {
    static LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _guard = LOCK.lock().map_err(|_| "Serviços indisponíveis.")?;
    auth.check("services.basic_view")?;
    let change = match channel {
        "services:list" => None,
        "services:set" => {
            if p["batch"] == true {
                auth.check("services.batch_management")?
            }
            Some(target(&p)?)
        }
        _ => return Err("Operação indisponível.".into()),
    };
    #[cfg(windows)]
    {
        native::run(dir, change)
    }
    #[cfg(not(windows))]
    {
        let _ = (dir, change);
        Err("Requer Windows.".into())
    }
}
#[cfg(windows)]
mod native {
    use super::*;
    use std::{
        io,
        ptr::{null, null_mut},
        time::{SystemTime, UNIX_EPOCH},
    };
    use windows_sys::Win32::{
        Foundation::ERROR_SERVICE_DOES_NOT_EXIST, System::Services::*, UI::Shell::IsUserAnAdmin,
    };
    struct Handle(SC_HANDLE);
    impl Drop for Handle {
        fn drop(&mut self) {
            unsafe {
                CloseServiceHandle(self.0);
            }
        }
    }
    fn handle(h: SC_HANDLE) -> io::Result<Handle> {
        if h.is_null() {
            Err(io::Error::last_os_error())
        } else {
            Ok(Handle(h))
        }
    }
    fn open(manager: &Handle, id: &str, access: u32) -> io::Result<Handle> {
        let name: Vec<u16> = id.encode_utf16().chain([0]).collect();
        handle(unsafe {
            OpenServiceW(
                manager.0,
                name.as_ptr(),
                access | SERVICE_QUERY_STATUS | SERVICE_QUERY_CONFIG,
            )
        })
    }
    fn query(h: &Handle) -> io::Result<(u32, &'static str)> {
        // Espaço alinhado para QUERY_SERVICE_CONFIGW e as strings retornadas pelo SCM.
        let mut buf = [0usize; 8192 / size_of::<usize>()];
        let config = buf.as_mut_ptr().cast::<QUERY_SERVICE_CONFIGW>();
        let mut needed = 0;
        let mut state = SERVICE_STATUS::default();
        unsafe {
            if QueryServiceConfigW(h.0, config, size_of_val(&buf) as u32, &mut needed) == 0
                || QueryServiceStatus(h.0, &mut state) == 0
            {
                return Err(io::Error::last_os_error());
            }
            let status = match state.dwCurrentState {
                SERVICE_RUNNING => "Running",
                SERVICE_STOPPED => "Stopped",
                SERVICE_PAUSED => "Paused",
                SERVICE_START_PENDING => "StartPending",
                SERVICE_STOP_PENDING => "StopPending",
                SERVICE_CONTINUE_PENDING => "ContinuePending",
                SERVICE_PAUSE_PENDING => "PausePending",
                _ => "unknown",
            };
            Ok(((*config).dwStartType, status))
        }
    }
    fn now() -> u128 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis()
    }
    fn error(e: io::Error) -> String {
        e.to_string()
    }
    pub(super) fn run(dir: &Path, change: Option<(&str, u32)>) -> Reply {
        let manager =
            handle(unsafe { OpenSCManagerW(null(), null(), SC_MANAGER_CONNECT) }).map_err(error)?;
        let Some((id, next)) = change else {
            let services = list(|id| match open(&manager, id, 0).and_then(|h| query(&h)) {
                Ok(state) => Some(state),
                Err(e) if e.raw_os_error() == Some(ERROR_SERVICE_DOES_NOT_EXIST as i32) => None,
                Err(_) => Some((0, "unknown")),
            });
            return Ok(Response::List {
                ok: true,
                services,
                scanned_at: now(),
            });
        };
        if unsafe { IsUserAnAdmin() } == 0 {
            return Err("Abra o painel como administrador para alterar serviços.".into());
        }
        let h = open(&manager, id, SERVICE_CHANGE_CONFIG).map_err(error)?;
        let before = query(&h).map_err(error)?;
        if mode(before.0) == "unknown" {
            return Err("Inicialização anterior desconhecida. Serviço preservado.".into());
        }
        let file = dir.join(format!("{}-{id}-{}.json", now(), uuid::Uuid::new_v4()));
        let mut record = json!({"type":"service","serviceId":id,"previousStartupType":mode(before.0),"previousStatus":before.1,"target":mode(next),"capturedAt":now(),"confirmed":false});
        crate::memory::save(&file, &record)?;
        if query(&h).map_err(error)? != before {
            return Err("Estado alterado durante a operação. Atualize a lista.".into());
        }
        if next != before.0
            && unsafe {
                ChangeServiceConfigW(
                    h.0,
                    SERVICE_NO_CHANGE,
                    next,
                    SERVICE_NO_CHANGE,
                    null(),
                    null(),
                    null_mut(),
                    null(),
                    null(),
                    null(),
                    null(),
                )
            } == 0
        {
            return Err(error(io::Error::last_os_error()));
        }
        let current = query(&h).map_err(error)?;
        if current.0 != next {
            return Err("Inicialização não confirmada. Cópia preservada.".into());
        }
        // Não interromper serviços dependentes à força. Relatar separadamente o efeito imediato.
        let action = match (next, current.1) {
            (SERVICE_DISABLED, "Running" | "Paused") => {
                open(&manager, id, SERVICE_STOP).and_then(|service| {
                    let mut status = SERVICE_STATUS::default();
                    if unsafe { ControlService(service.0, SERVICE_CONTROL_STOP, &mut status) } == 0
                    {
                        Err(io::Error::last_os_error())
                    } else {
                        Ok(())
                    }
                })
            }
            (SERVICE_AUTO_START, "Stopped") => {
                open(&manager, id, SERVICE_START).and_then(|service| {
                    if unsafe { StartServiceW(service.0, 0, null()) } == 0 {
                        Err(io::Error::last_os_error())
                    } else {
                        Ok(())
                    }
                })
            }
            _ => Ok(()),
        };
        let mut message = "Modo de inicialização confirmado.".to_string();
        if let Err(e) = action {
            message.push_str(&format!(" A mudança imediata não foi concluída. {e}"))
        }
        record["confirmed"] = json!(true);
        record["message"] = json!(message);
        if crate::memory::save(&file, &record).is_err() {
            message.push_str(" Cópia preservada sem atualização do histórico.")
        }
        Ok(Response::Change(
            json!({"ok":true,"id":id,"state":mode(next),"message":message,"code":0}),
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn catalog_and_modes() {
        assert_eq!(ITEMS.len(), 18);
        let mut names = std::collections::HashSet::new();
        for s in ITEMS.iter() {
            let id = s["id"].as_str().unwrap();
            assert!(names.insert(id.to_ascii_lowercase()));
            for n in 2..=4 {
                assert_eq!(
                    target(&json!({"id":id.to_ascii_lowercase(),"state":mode(n)})).unwrap(),
                    (id, n)
                );
            }
            assert!(target(&json!({"id":id,"state":s["recommendation"],"batch":true})).is_ok());
        }
    }
    #[test]
    fn invalid_requests() {
        for p in [
            json!({"id":"RpcSs","state":"disabled"}),
            json!({"id":"SysMain","state":"boot"}),
            json!({"id":"SysMain","state":"disabled","batch":true}),
            Value::Null,
        ] {
            assert!(target(&p).is_err())
        }
    }
    #[test]
    fn distinguish_unavailable() {
        let rows = list(|id| match id {
            "SysMain" => Some((2, "Running")),
            "WSearch" => Some((0, "unknown")),
            _ => None,
        });
        let rows = json!({"services":rows});
        let row = |id: &str| {
            rows["services"]
                .as_array()
                .unwrap()
                .iter()
                .find(|s| s["id"] == id)
                .unwrap()
        };
        assert_eq!(row("SysMain")["isRunning"], true);
        assert_eq!(row("WSearch")["startupType"], "unknown");
        assert_eq!(row("Fax")["isInstalled"], false);
    }
    #[test]
    fn guest_cannot_apply_batch() {
        let auth = crate::auth::Auth::default();
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        auth.command(&dir, "guest").unwrap();
        assert!(auth.check("services.basic_view").is_ok());
        assert!(auth.check("services.batch_management").is_err());
    }
    #[test]
    #[ignore]
    fn bench_services() {
        for serialize in [false, true] {
            let mut times = vec![];
            for b in 0..25 {
                let start = std::time::Instant::now();
                for _ in 0..1000 {
                    let rows = list(|_| Some(std::hint::black_box((3, "Stopped"))));
                    assert_eq!(std::hint::black_box(&rows).len(), 18);
                    if serialize {
                        std::hint::black_box(serde_json::to_string(&rows).unwrap());
                    }
                }
                if b >= 4 {
                    times.push(start.elapsed().as_secs_f64() * 1000.)
                }
            }
            times.sort_by(f64::total_cmp);
            println!("Rust 18 services us JSON={serialize} {}", times[10]);
        }
    }
}
