#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use raul_dashboard::{Monitor, Ping, Sample};
use std::sync::{Arc, Mutex};

type Shared = Arc<Mutex<Monitor>>;

#[tauri::command]
async fn system_info(state: tauri::State<'_, Shared>) -> Result<Sample, String> {
    let monitor = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        monitor
            .lock()
            .map_err(|_| "Monitor indisponível".to_string())?
            .sample()
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn system_ping() -> Result<Ping, String> {
    tauri::async_runtime::spawn_blocking(raul_dashboard::ping)
        .await
        .map_err(|e| e.to_string())
}

use raul_dashboard::dashboard::{self, Activity, Hardware, Report};

#[tauri::command]
async fn hardware_info() -> Result<Hardware, String> {
    tauri::async_runtime::spawn_blocking(dashboard::hardware)
        .await
        .map_err(|e| e.to_string())
}
#[tauri::command]
async fn system_activity() -> Result<Activity, String> {
    tauri::async_runtime::spawn_blocking(dashboard::activity)
        .await
        .map_err(|e| e.to_string())
}
#[tauri::command]
async fn diagnostic_run() -> Result<Report, String> {
    static RUNNING: Mutex<()> = Mutex::new(());
    tauri::async_runtime::spawn_blocking(|| {
        let _guard = RUNNING
            .try_lock()
            .map_err(|_| "Já existe um diagnóstico em andamento.".to_owned())?;
        dashboard::diagnose()
    })
    .await
    .map_err(|e| e.to_string())?
}

use raul_dashboard::network::{self, Network};
use tauri::Manager;
type SharedNetwork = Arc<Mutex<Network>>;

fn history_dir(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|p| p.join("network-monitor"))
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn network_history(
    app: tauri::AppHandle,
    game_id: String,
) -> Result<Vec<network::Entry>, String> {
    let dir = history_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || network::history(&dir, &game_id))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn network_sample(
    app: tauri::AppHandle,
    state: tauri::State<'_, SharedNetwork>,
    game_id: String,
    region_id: String,
    session_id: String,
) -> Result<Option<network::Report>, String> {
    let dir = history_dir(&app)?;
    let state = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let mut monitor = match state.try_lock() {
            Ok(m) => m,
            Err(std::sync::TryLockError::WouldBlock) => return Ok(None),
            Err(_) => return Err("Monitor indisponível.".to_owned()),
        };
        monitor.sample(&dir, &game_id, &region_id, &session_id)
    })
    .await
    .map_err(|e| e.to_string())?
}

use raul_dashboard::auth::Auth;
type Session = Arc<Auth>;
use raul_dashboard::cleanup::{catalog, Cleaner};
use serde_json::Value;
type SharedCleaner = Arc<Cleaner>;
#[tauri::command]
fn cleanup_list() -> Value {
    catalog()
}
#[tauri::command]
fn cleanup_cancel(state: tauri::State<'_, SharedCleaner>) {
    state.cancel();
}
#[tauri::command]
async fn cleanup_scan(
    auth: tauri::State<'_, Session>,
    state: tauri::State<'_, SharedCleaner>,
) -> Result<Value, String> {
    let cleaner = Arc::clone(state.inner());
    auth.check("cleanup.basic_scan")?;
    let advanced = auth.check("cleanup.advanced_clean").is_ok();
    tauri::async_runtime::spawn_blocking(move || cleaner.scan(advanced))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn cleanup_run(
    auth: tauri::State<'_, Session>,
    state: tauri::State<'_, SharedCleaner>,
    scan_id: String,
    selected: Vec<String>,
    progress: tauri::ipc::Channel<Value>,
) -> Result<Value, String> {
    let cleaner = Arc::clone(state.inner());
    let auth = auth.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        auth.check("cleanup.basic_clean")?;
        for id in &selected {
            auth.check(raul_dashboard::cleanup::permission(id))?;
        }
        cleaner.run(&scan_id, &selected, |event| {
            if progress.send(event).is_err() {
                cleaner.cancel();
            }
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn auth_request(
    app: tauri::AppHandle,
    auth: tauri::State<'_, Session>,
    action: String,
) -> Result<Value, String> {
    use tauri::Manager;
    let dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    let auth = auth.inner().clone();
    tauri::async_runtime::spawn_blocking(move || auth.command(&dir, &action))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn memory_request(
    auth: tauri::State<'_, Session>,
    app: tauri::AppHandle,
    channel: String,
    payload: Value,
) -> Result<Value, String> {
    use tauri::Manager;
    let dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    let auth = auth.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        if channel == "memory:standbylist" && payload == "automatic" {
            return auth.automatic(&dir, || {
                raul_dashboard::memory::request(&dir, &channel, Value::from("run"))
            });
        }
        let key = match channel.as_str() {
            "apps:toggleTweak" if payload["enable"] != false => "apps.advanced_management",
            "memory:startup-list" => "apps.startup_query",
            "memory:standbylist" => "memory.standby_purge",
            "memory:compression" => "memory.compression",
            "memory:priorities" if payload["action"] != "undo" => "community.memory_ram",
            _ => "dashboard.basic_indicators",
        };
        auth.check(key)?;
        raul_dashboard::memory::request(&dir, &channel, payload)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn disk_request(
    app: tauri::AppHandle,
    auth: tauri::State<'_, Session>,
    channel: String,
    payload: Value,
) -> Result<raul_dashboard::disk::Response, String> {
    use tauri::Manager;
    let dir = app
        .path()
        .app_local_data_dir()
        .map_err(|e| e.to_string())?
        .join("disk");
    let auth = auth.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        raul_dashboard::disk::request(&auth, &dir, &channel, payload)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn services_request(
    app: tauri::AppHandle,
    auth: tauri::State<'_, Session>,
    channel: String,
    payload: Value,
) -> Result<raul_dashboard::services::Response, String> {
    use tauri::Manager;
    let dir = app
        .path()
        .app_local_data_dir()
        .map_err(|e| e.to_string())?
        .join("services");
    let auth = auth.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        raul_dashboard::services::request(&auth, &dir, &channel, payload)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn optimization_request(
    app: tauri::AppHandle,
    auth: tauri::State<'_, Session>,
    channel: String,
    payload: Value,
) -> Result<Value, String> {
    use tauri::Manager;
    let dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    let auth = auth.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        raul_dashboard::optimization::request(&auth, &dir, &channel, payload)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn main() {
    tauri::Builder::default()
        .manage(Session::default())
        .manage(Shared::default())
        .manage(SharedCleaner::default())
        .manage(SharedNetwork::default())
        .invoke_handler(tauri::generate_handler![
            auth_request,
            memory_request,
            optimization_request,
            disk_request,
            services_request,
            system_info,
            system_ping,
            hardware_info,
            system_activity,
            diagnostic_run,
            network_history,
            network_sample,
            cleanup_list,
            cleanup_cancel,
            cleanup_scan,
            cleanup_run
        ])
        .run(tauri::generate_context!())
        .expect("Falha ao iniciar o Dashboard");
}
