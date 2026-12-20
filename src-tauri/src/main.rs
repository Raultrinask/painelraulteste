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

fn main() {
    tauri::Builder::default()
        .manage(Shared::default())
        .invoke_handler(tauri::generate_handler![system_info, system_ping])
        .run(tauri::generate_context!())
        .expect("Falha ao iniciar o Dashboard");
}
