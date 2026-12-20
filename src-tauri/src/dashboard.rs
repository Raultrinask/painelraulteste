use crate::Monitor;
use serde::Serialize;
#[cfg(any(windows, test))]
use std::collections::BTreeMap;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use sysinfo::System;

#[cfg(windows)]
#[path = "windows.rs"]
mod platform;

#[derive(Debug, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Hardware {
    cpu: String,
    logical: usize,
    os: String,
    gpus: Vec<String>,
    board: Option<String>,
    bios: Option<String>,
}

pub fn hardware() -> Hardware {
    let mut system = System::new();
    system.refresh_cpu_all();
    let info = Hardware {
        cpu: system
            .cpus()
            .first()
            .map(|c| c.brand().trim().to_owned())
            .unwrap_or_default(),
        logical: system.cpus().len(),
        os: System::long_os_version().unwrap_or_default(),
        ..Hardware::default()
    };
    #[cfg(windows)]
    return platform::inventory(info);
    #[cfg(not(windows))]
    info
}

#[derive(Clone, Copy, Serialize, Debug)]
pub struct Storage {
    pub total: u64,
    pub free: u64,
    pub percent: u8,
}
impl Storage {
    pub fn new(total: u64, free: u64) -> Option<Self> {
        (total > 0 && free <= total).then(|| Self {
            total,
            free,
            percent: (100. * free as f64 / total as f64).round() as u8,
        })
    }
}
#[cfg(unix)]
fn volume() -> Option<Storage> {
    let mut buf = std::mem::MaybeUninit::<libc::statvfs>::uninit();
    // statvfs inicializa a estrutura apenas se retornar zero.
    if unsafe { libc::statvfs(c"/".as_ptr(), buf.as_mut_ptr()) } != 0 {
        return None;
    }
    let v = unsafe { buf.assume_init() };
    Storage::new(
        (v.f_blocks as u64).checked_mul(v.f_frsize as u64)?,
        (v.f_bavail as u64).checked_mul(v.f_frsize as u64)?,
    )
}

#[derive(Default, Serialize, Debug)]
pub struct Activity {
    pub storage: Option<Storage>,
    pub gpu: Option<f64>,
    pub disk: Option<f64>,
}
pub fn activity() -> Activity {
    #[cfg(windows)]
    return platform::activity();
    #[cfg(unix)]
    Activity {
        storage: volume(),
        ..Activity::default()
    }
}

// O contador 3D é por processo. Some processos do mesmo motor e use o motor mais ocupado.
#[cfg(any(windows, test))]
fn busiest(rows: impl Iterator<Item = (String, u64)>) -> Option<f64> {
    let mut engines = BTreeMap::new();
    for (name, value) in rows {
        let Some((_, id)) = name.strip_prefix("pid_").and_then(|s| s.split_once('_')) else {
            continue;
        };
        if id.to_ascii_lowercase().contains("engtype_3d") {
            *engines.entry(id.to_owned()).or_insert(0.0) += value as f64;
        }
    }
    engines.into_values().reduce(f64::max).map(|v| v.min(100.))
}

#[derive(Serialize, Debug)]
pub struct App {
    name: String,
    bytes: u64,
    count: usize,
}
#[cfg(any(windows, test))]
fn top_apps(rows: impl Iterator<Item = (String, u64)>) -> Vec<App> {
    let mut groups = BTreeMap::new();
    for (mut name, bytes) in rows {
        if bytes == 0 || name.is_empty() {
            continue;
        }
        if name.to_ascii_lowercase().ends_with(".exe") {
            name.truncate(name.len() - 4)
        }
        let item = groups.entry(name.to_lowercase()).or_insert(App {
            name,
            bytes: 0,
            count: 0,
        });
        item.bytes = item.bytes.saturating_add(bytes);
        item.count += 1;
    }
    let mut apps: Vec<_> = groups.into_values().collect();
    apps.sort_by_key(|a| std::cmp::Reverse(a.bytes));
    apps.truncate(3);
    apps
}

#[derive(Clone, Copy, Default)]
pub struct Row {
    pub cpu: Option<f64>,
    pub gpu: Option<f64>,
    pub disk: Option<f64>,
    pub available: u64,
}
#[derive(Debug, Serialize)]
pub struct Metric {
    pub avg: Option<u8>,
    pub high: bool,
    pub count: usize,
}
fn metric(values: impl Iterator<Item = Option<f64>>, threshold: f64) -> Metric {
    let (mut sum, mut count, mut elevated) = (0., 0, 0);
    for value in values.flatten().filter(|x| x.is_finite()) {
        let v = value.clamp(0., 100.);
        sum += v;
        count += 1;
        if v >= threshold {
            elevated += 1
        }
    }
    Metric {
        avg: (count > 0).then(|| (sum / count as f64).round() as u8),
        count,
        high: count >= 3 && 4 * elevated >= 3 * count,
    }
}
#[derive(Debug, Serialize)]
pub struct Report {
    pub at: u64,
    pub cpu: Metric,
    pub gpu: Metric,
    pub ram: Metric,
    pub disk: Metric,
    pub storage: Option<Storage>,
    pub total: u64,
    pub available: u64,
    pub apps: Vec<App>,
    #[serde(rename = "pageMiB")]
    pub page_mib: Option<u64>,
}

pub fn analyze(
    rows: &[Row; 4],
    total: u64,
    storage: Option<Storage>,
    apps: Vec<App>,
    page_mib: Option<u64>,
) -> Report {
    let mut ram = metric(
        rows.iter()
            .map(|r| Some(100. * (1. - r.available as f64 / total as f64))),
        90.,
    );
    ram.high = rows
        .iter()
        .filter(|r| {
            let gib = r.available as f64 / 1073741824.;
            gib < 0.75 || (gib < 3. && (r.available as f64) < 0.08 * total as f64)
        })
        .count()
        >= 3;
    Report {
        at: SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as u64,
        cpu: metric(rows.iter().map(|r| r.cpu), 90.),
        gpu: metric(rows.iter().map(|r| r.gpu), 95.),
        disk: metric(rows.iter().map(|r| r.disk), 90.),
        ram,
        total,
        storage,
        available: rows[3].available,
        apps,
        page_mib,
    }
}

pub fn diagnose() -> Result<Report, String> {
    // Coletor separado para não deslocar a referência da CPU da tela inicial.
    let mut monitor = Monitor::default();
    let total = monitor.sample()?.total_mem;
    let mut rows = [Row::default(); 4];
    let mut storage = None;
    let mut next = Instant::now();
    for row in &mut rows {
        next += Duration::from_secs(1);
        std::thread::sleep(next.saturating_duration_since(Instant::now()));
        next = Instant::now();
        let info = monitor.sample()?;
        let counters = activity();
        storage = counters.storage;
        *row = Row {
            cpu: info.cpu_load.map(|v| v.round() as f64),
            gpu: counters.gpu,
            disk: counters.disk,
            available: info.free_mem,
        };
    }
    #[cfg(windows)]
    let (apps, page) = platform::memory_details();
    #[cfg(not(windows))]
    let (apps, page) = (vec![], None);
    Ok(analyze(&rows, total, storage, apps, page))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn storage_limits() {
        assert!(Storage::new(0, 0).is_none());
        assert!(Storage::new(20, 21).is_none());
        assert_eq!(Storage::new(100, 8).unwrap().percent, 8);
    }
    #[test]
    fn groups_gpu_by_engine() {
        let engines = [
            ("pid_11_luid_1_engtype_3D", 35),
            ("pid_22_luid_1_engtype_3D", 40),
            ("pid_22_luid_2_engtype_3D", 55),
            ("pid_22_luid_2_engtype_Copy", 98),
        ];
        assert_eq!(
            busiest(engines.into_iter().map(|(k, n)| (k.to_owned(), n))),
            Some(75.)
        );
        assert_eq!(busiest(std::iter::empty()), None);
    }
    #[test]
    fn insufficient_data() {
        let m = metric([None, Some(98.), None, Some(100.)].into_iter(), 95.);
        assert_eq!(m.avg, Some(99));
        assert!(!m.high);
        assert_eq!(m.count, 2);
        assert_eq!(metric([None; 4].into_iter(), 90.).avg, None);
    }
    #[test]
    fn sustained_load() {
        let mut rows = [Row {
            cpu: Some(90.),
            gpu: Some(94.),
            disk: Some(90.),
            available: 1 << 30,
        }; 4];
        rows[3] = Row {
            available: 4 << 30,
            cpu: Some(30.),
            ..Row::default()
        };
        let r = analyze(&rows, 16 << 30, None, vec![], None);
        assert!(r.cpu.high && r.ram.high && r.disk.high && !r.gpu.high);
        assert_eq!(r.cpu.avg, Some(75));
        assert_eq!(r.available, 4 << 30);
        assert!(!analyze(&rows, 8 << 30, None, vec![], None).ram.high);
    }
    #[test]
    fn process_groups() {
        let items = [
            ("App.exe", 10),
            ("app.EXE", 15),
            ("X", 1),
            ("Y", 2),
            ("Z", 4),
        ];
        let top = top_apps(items.into_iter().map(|(k, n)| (k.to_owned(), n)));
        assert_eq!(top.len(), 3);
        assert_eq!(top[0].count, 2);
        assert_eq!(top[0].bytes, 25);
        assert_eq!(top[2].name, "Y");
    }
    #[test]
    fn real_read_only_diagnosis() {
        assert!(hardware().logical > 0);
        let report = diagnose().unwrap();
        assert_eq!(report.cpu.count, 4);
        assert_eq!(report.ram.count, 4);
        assert!(report.storage.unwrap().total > 0);
    }
}
