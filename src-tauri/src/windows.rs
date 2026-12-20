use super::*;
use serde::Deserialize;
use windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
use wmi::{COMLibrary, WMIConnection};

// O COM e as conexões permanecem na thread de trabalho que os criou.
thread_local! {static COM:Option<COMLibrary>=COMLibrary::new().ok();}
fn connect() -> Option<WMIConnection> {
    COM.with(|com| WMIConnection::new((*com)?).ok())
}
fn query<T: serde::de::DeserializeOwned>(db: &WMIConnection, sql: &str) -> Vec<T> {
    db.raw_query(sql).unwrap_or_default()
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Device {
    name: Option<String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Board {
    manufacturer: Option<String>,
    product: Option<String>,
}
#[derive(Deserialize)]
struct Bios {
    #[serde(rename = "SMBIOSBIOSVersion")]
    bios: Option<String>,
}
pub(super) fn inventory(mut info: Hardware) -> Hardware {
    let Some(db) = connect() else { return info };
    info.gpus = query::<Device>(&db, "SELECT Name FROM Win32_VideoController")
        .into_iter()
        .filter_map(|r| r.name)
        .collect();
    info.board = query::<Board>(&db, "SELECT Manufacturer, Product FROM Win32_BaseBoard")
        .into_iter()
        .next()
        .map(|r| {
            [r.manufacturer, r.product]
                .into_iter()
                .flatten()
                .collect::<Vec<_>>()
                .join(" ")
        });
    info.bios = query::<Bios>(&db, "SELECT SMBIOSBIOSVersion FROM Win32_BIOS")
        .into_iter()
        .find_map(|r| r.bios);
    info
}

fn volume(drive: &str) -> Option<Storage> {
    let root: Vec<u16> = format!("{drive}\\\0").encode_utf16().collect();
    let (mut free, mut total) = (0, 0);
    // Caminho UTF-16 terminado em zero. Os dois resultados respeitam a cota do usuário.
    let ok =
        unsafe { GetDiskFreeSpaceExW(root.as_ptr(), &mut free, &mut total, std::ptr::null_mut()) };
    if ok == 0 {
        return None;
    }
    Storage::new(total, free)
}
#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Counter {
    name: Option<String>,
    utilization_percentage: Option<u64>,
}
#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Idle {
    percent_idle_time: Option<u64>,
}
pub(super) fn activity() -> Activity {
    let drive = std::env::var("SystemDrive")
        .ok()
        .filter(|v| v.len() == 2 && v.as_bytes()[0].is_ascii_alphabetic() && v.ends_with(':'))
        .unwrap_or_else(|| "C:".to_string());
    let mut state = Activity {
        storage: volume(&drive),
        ..Activity::default()
    };
    let Some(db) = connect() else { return state };
    let disks=query::<Idle>(&db,&format!("SELECT PercentIdleTime FROM Win32_PerfFormattedData_PerfDisk_LogicalDisk WHERE Name='{drive}'"));
    state.disk = disks
        .into_iter()
        .find_map(|r| r.percent_idle_time)
        .filter(|n| *n <= 100)
        .map(|idle| 100. - idle as f64);
    let engines=query::<Counter>(&db,"SELECT Name, UtilizationPercentage FROM Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine WHERE Name LIKE '%engtype_3D%'");
    state.gpu = busiest(
        engines
            .into_iter()
            .filter_map(|r| Some((r.name?, r.utilization_percentage?))),
    );
    state
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Process {
    name: Option<String>,
    working_set_size: Option<u64>,
}
#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Session {
    session_id: Option<u32>,
}
#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Page {
    current_usage: Option<u32>,
}
pub(super) fn memory_details() -> (Vec<App>, Option<u64>) {
    let Some(db) = connect() else {
        return (vec![], None);
    };
    let pages = query::<Page>(&db, "SELECT CurrentUsage FROM Win32_PageFileUsage");
    let page = pages
        .into_iter()
        .filter_map(|r| r.current_usage.map(u64::from))
        .reduce(|a, b| a + b);
    let session = query::<Session>(
        &db,
        &format!(
            "SELECT SessionId FROM Win32_Process WHERE ProcessId={}",
            std::process::id()
        ),
    )
    .into_iter()
    .find_map(|p| p.session_id);
    let Some(session) = session else {
        return (vec![], page);
    };
    let rows = query::<Process>(
        &db,
        &format!("SELECT Name,WorkingSetSize FROM Win32_Process WHERE SessionId={session}"),
    );
    (
        top_apps(
            rows.into_iter()
                .filter_map(|p| Some((p.name?, p.working_set_size?))),
        ),
        page,
    )
}
