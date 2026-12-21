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
async fn cleanup_scan(state: tauri::State<'_, SharedCleaner>) -> Result<Value, String> {
    let cleaner = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || cleaner.scan())
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn cleanup_run(
    state: tauri::State<'_, SharedCleaner>,
    scan_id: String,
    selected: Vec<String>,
    progress: tauri::ipc::Channel<Value>,
) -> Result<Value, String> {
    let cleaner = Arc::clone(state.inner());
    tauri::async_runtime::spawn_blocking(move || {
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
async fn memory_request(
    app: tauri::AppHandle,
    channel: String,
    payload: Value,
) -> Result<Value, String> {
    use tauri::Manager;
    let dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        raul_dashboard::memory::request(&dir, &channel, payload)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn main() {
    tauri::Builder::default()
        .manage(Shared::default())
        .manage(SharedCleaner::default())
        .manage(SharedNetwork::default())
        .invoke_handler(tauri::generate_handler![
            memory_request,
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
