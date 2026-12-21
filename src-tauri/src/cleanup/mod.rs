// A interface só envia identificadores. Os caminhos e a seleção analisada ficam no processo Rust.
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet},
    fs, io,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        LazyLock, Mutex,
    },
    time::{Duration, Instant, SystemTime},
};
#[cfg(any(windows, test))]
use uuid::Uuid;
#[cfg(windows)]
mod windows;

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Task {
    id: String,
    task_id: String,
    label: String,
    category: String,
    risk: String,
    level: String,
    paths: Vec<String>,
}
static TASKS: LazyLock<Vec<Task>> =
    LazyLock::new(|| serde_json::from_str(include_str!("tasks.json")).expect("catálogo inválido"));
pub fn permission(id: &str) -> &'static str {
    match id {
        "error_reports" | "delivery_optim" => "cleanup.deep_scan",
        "gpu_cache" | "app_steam_cache" | "app_epic_cache" => "cleanup.advanced_clean",
        _ => "cleanup.basic_clean",
    }
}
pub fn catalog() -> Value {
    let mut levels = json!({});
    for (i, name) in ["leve", "media", "profunda"].iter().enumerate() {
        levels[*name] = json!(TASKS
            .iter()
            .filter(|t| ["leve", "media", "profunda"][..=i].contains(&t.level.as_str()))
            .map(|t| &t.task_id)
            .collect::<Vec<_>>());
    }
    json!({"ok":true,"tasks":TASKS.iter().map(|t|json!({"id":t.task_id,"label":t.label,"risk":t.risk,"category":t.level})).collect::<Vec<_>>(),"byLevel":levels})
}
#[cfg(any(windows, test))]
type Roots = HashMap<&'static str, PathBuf>;

fn linked(m: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        m.file_attributes() & 0x400 != 0
    }
    #[cfg(not(windows))]
    {
        m.is_symlink()
    }
}
fn safe_dir(p: &Path) -> bool {
    p.is_absolute()
        && p.ancestors()
            .all(|d| fs::symlink_metadata(d).is_ok_and(|m| m.is_dir() && !linked(&m)))
}
#[derive(Clone, PartialEq, Debug)]
struct Stamp {
    len: u64,
    modified: SystemTime,
    identity: (u64, u64),
}
#[cfg(not(windows))]
#[cfg(test)]
fn inspect(path: &Path) -> io::Result<Stamp> {
    use std::os::unix::fs::MetadataExt;
    let m = fs::symlink_metadata(path)?;
    if !m.is_file() || linked(&m) || m.nlink() != 1 {
        return Err(io::ErrorKind::InvalidData.into());
    }
    Ok(Stamp {
        len: m.len(),
        modified: m.modified()?,
        identity: (m.dev(), m.ino()),
    })
}
#[cfg(windows)]
use windows::inspect;

#[derive(Default)]
struct Group {
    files: Vec<(PathBuf, Stamp)>,
    dirs: Vec<PathBuf>,
    #[cfg(any(windows, test))]
    bytes: u64,
    #[cfg(any(windows, test))]
    skipped: usize,
    bin: Option<(u64, u64)>,
}
#[cfg(any(windows, test))]
impl Group {
    fn count(&self) -> u64 {
        self.bin.map_or(self.files.len() as u64, |b| b.0)
    }
}
struct Plan {
    id: String,
    groups: HashMap<String, Group>,
}
#[derive(Default)]
pub struct Cleaner {
    plan: Mutex<Option<Plan>>,
    cancel: AtomicBool,
}

struct Budget<'a> {
    cancel: &'a AtomicBool,
    until: Instant,
    #[cfg(any(windows, test))]
    remaining: usize,
}
impl<'a> Budget<'a> {
    fn new(cancel: &'a AtomicBool, seconds: u64) -> Self {
        Self {
            cancel,
            until: Instant::now() + Duration::from_secs(seconds),
            #[cfg(any(windows, test))]
            remaining: 250_000,
        }
    }
    fn check(&self) -> Result<(), String> {
        if self.cancel.load(Ordering::Relaxed) {
            return Err("Operação cancelada.".into());
        }
        if Instant::now() >= self.until {
            return Err("Tempo limite atingido.".into());
        }
        Ok(())
    }
    #[cfg(any(windows, test))]
    fn visit(&mut self) -> Result<(), String> {
        self.check()?;
        self.remaining = self
            .remaining
            .checked_sub(1)
            .ok_or("Limite de 250 mil entradas atingido. Análise descartada.")?;
        Ok(())
    }
}

#[cfg(any(windows, test))]
fn eligible(task: &str, name: &str) -> bool {
    match task {
        "thumbnail_cache" => {
            let n = name.to_ascii_lowercase();
            (n.starts_with("thumbcache_") || n.starts_with("iconcache_")) && n.ends_with(".db")
        }
        "recent_files" => name.to_ascii_lowercase().ends_with(".lnk"),
        _ => true,
    }
}

// Expande somente o segmento de perfil ou webcache previsto no catálogo.
#[cfg(any(windows, test))]
fn expand(
    roots: &Roots,
    pattern: &str,
    budget: &mut Budget,
    group: &mut Group,
) -> Result<Vec<PathBuf>, String> {
    let (base, tail) = pattern.split_once('/').ok_or("Catálogo inválido.")?;
    let Some(root) = roots.get(base) else {
        return Ok(vec![]);
    };
    let mut dir = root.clone();
    let mut parts = tail.split('/');
    while let Some(part) = parts.next() {
        if let Some(prefix) = part.strip_suffix('*') {
            if !safe_dir(&dir) {
                return Ok(vec![]);
            }
            let mut result = vec![];
            let Ok(entries) = fs::read_dir(&dir) else {
                group.skipped += 1;
                return Ok(result);
            };
            for entry in entries {
                budget.visit()?;
                let Ok(e) = entry else {
                    group.skipped += 1;
                    continue;
                };
                if e.file_name()
                    .to_string_lossy()
                    .to_ascii_lowercase()
                    .starts_with(prefix)
                    && safe_dir(&e.path())
                {
                    result.push(e.path().join(parts.clone().collect::<PathBuf>()));
                }
            }
            return Ok(result);
        }
        dir.push(part);
    }
    Ok(vec![dir])
}

#[cfg(any(windows, test))]
fn collect(root: PathBuf, id: &str, g: &mut Group, budget: &mut Budget) -> Result<(), String> {
    if !safe_dir(&root) {
        if !matches!(fs::symlink_metadata(&root),Err(e) if e.kind()==io::ErrorKind::NotFound) {
            g.skipped += 1
        }
        return Ok(());
    }
    let recursive = !matches!(id, "recent_files" | "thumbnail_cache");
    let mut stack = vec![root];
    while let Some(dir) = stack.pop() {
        budget.check()?;
        if !safe_dir(&dir) {
            g.skipped += 1;
            continue;
        }
        let Ok(entries) = fs::read_dir(dir) else {
            g.skipped += 1;
            continue;
        };
        for entry in entries {
            budget.visit()?;
            let Ok(entry) = entry else {
                g.skipped += 1;
                continue;
            };
            let path = entry.path();
            let Ok(kind) = entry.file_type() else {
                g.skipped += 1;
                continue;
            };
            if kind.is_dir() && recursive {
                if safe_dir(&path) {
                    g.dirs.push(path.clone());
                    stack.push(path)
                } else {
                    g.skipped += 1
                }
            } else if kind.is_file() && eligible(id, &entry.file_name().to_string_lossy()) {
                if let Ok(stamp) = inspect(&path) {
                    g.bytes += stamp.len;
                    g.files.push((path, stamp))
                } else {
                    g.skipped += 1
                }
            } else if kind.is_symlink() {
                g.skipped += 1
            }
        }
    }
    Ok(())
}

#[cfg(any(windows, test))]
fn scan(
    advanced: bool,
    roots: &Roots,
    bin: Option<(u64, u64)>,
    budget: &mut Budget,
) -> Result<(Plan, Value), String> {
    let mut plan = Plan {
        id: Uuid::new_v4().to_string(),
        groups: HashMap::new(),
    };
    let mut items = vec![];
    let mut skipped = 0;
    for t in TASKS.iter() {
        if !advanced && permission(&t.task_id) != "cleanup.basic_clean" {
            continue;
        }
        budget.check()?;
        let mut g = Group::default();
        if t.task_id == "recycle_bin" {
            g.bin = bin;
            if let Some((_, bytes)) = bin {
                g.bytes = bytes
            } else {
                g.skipped += 1
            }
        }
        for pattern in &t.paths {
            for path in expand(roots, pattern, budget, &mut g)? {
                collect(path, &t.task_id, &mut g, budget)?;
            }
        }
        skipped += g.skipped;
        if g.count() > 0 {
            items.push(json!({"id":t.id,"taskId":t.task_id,"category":t.category,"label":t.label,"risk":t.risk,
        "bytes":g.bytes,"sizeBytes":g.bytes,"files":g.count(),"fileCount":g.count()}));
            plan.groups.insert(t.task_id.clone(), g);
        }
    }
    let result = json!({"ok":true,"scanId":plan.id,"items":items,"skipped":skipped});
    Ok((plan, result))
}

fn remove(path: &Path, stamp: &Stamp) -> io::Result<()> {
    if !path.parent().is_some_and(safe_dir) {
        return Err(io::ErrorKind::InvalidData.into());
    }
    #[cfg(windows)]
    return windows::remove(path, stamp);
    #[cfg(all(unix, test))]
    {
        if inspect(path)? != *stamp {
            return Err(io::ErrorKind::InvalidData.into());
        }
        fs::remove_file(path)
    }
    #[cfg(all(unix, not(test)))]
    {
        let _ = stamp;
        Err(io::ErrorKind::Unsupported.into())
    }
}

fn execute(
    plan: &mut Plan,
    scan_id: &str,
    selected: &[String],
    budget: &Budget,
    progress: impl Fn(Value),
) -> Result<Value, String> {
    if plan.id != scan_id
        || selected.is_empty()
        || selected.iter().any(|id| !plan.groups.contains_key(id))
    {
        return Err("Seleção inválida ou análise vencida. Escaneie novamente.".into());
    }
    let mut seen = HashSet::new();
    let mut results = vec![];
    for id in selected {
        if !seen.insert(id) {
            continue;
        }
        budget.check()?;
        let g = plan.groups.remove(id).ok_or("Tarefa indisponível.")?;
        let label = &TASKS
            .iter()
            .find(|t| &t.task_id == id)
            .ok_or("Tarefa desconhecida.")?
            .label;
        progress(json!({"phase":"task:start","id":id}));
        let mut deleted = 0u64;
        let mut bytes = 0u64;
        let mut failed = 0usize;
        #[cfg(windows)]
        let mut message = String::new();
        #[cfg(not(windows))]
        let message = "";
        if let Some(expected) = g.bin {
            #[cfg(windows)]
            if windows::empty_bin(expected) {
                deleted = expected.0;
                bytes = expected.1
            } else {
                failed += 1;
                message = "Lixeira alterada, cancelada ou indisponível.".into()
            }
            #[cfg(not(windows))]
            {
                let _ = expected;
                failed += 1;
            }
        } else {
            #[cfg(windows)]
            let mut services = if id == "windows_update" {
                match windows::Paused::begin() {
                    Ok(s) => Some(s),
                    Err(reason) => {
                        progress(json!({"phase":"task:log","text":format!("\n{reason}")}));
                        progress(json!({"phase":"task:done","id":id,"code":1}));
                        results.push(json!({"id":id,"label":label,"ok":false,"deleted":0,"bytes":0,"failed":g.count()}));
                        continue;
                    }
                }
            } else {
                None
            };
            for (i, (path, stamp)) in g.files.iter().enumerate() {
                budget.check()?;
                if remove(path, stamp).is_ok() {
                    deleted += 1;
                    bytes += stamp.len
                } else {
                    failed += 1
                }
                if (i + 1) % 500 == 0 {
                    progress(
                        json!({"phase":"task:log","text":format!("\n{} de {} arquivos processados",i+1,g.files.len())}),
                    )
                }
            }
            for dir in g.dirs.iter().rev() {
                budget.check()?;
                if safe_dir(dir) {
                    let _ = fs::remove_dir(dir);
                }
            }
            #[cfg(windows)]
            if services.as_mut().is_some_and(|s| !s.resume()) {
                failed += 1;
                message = "Verifique os serviços de atualização. Falha ao reiniciar.".into()
            }
        }
        let ok = failed == 0;
        let detail = format!(
            "\n{label} — {deleted} removidos, {bytes} bytes, {failed} pendências. {message}"
        );
        progress(json!({"phase":"task:log","text":detail}));
        progress(json!({"phase":"task:done","id":id,"code":if ok{0}else{1}}));
        results.push(
            json!({"id":id,"label":label,"ok":ok,"deleted":deleted,"bytes":bytes,"failed":failed}),
        );
    }
    Ok(json!({"ok":true,"results":results}))
}

impl Cleaner {
    pub fn cancel(&self) {
        self.cancel.store(true, Ordering::Relaxed)
    }
    pub fn scan(&self, advanced: bool) -> Result<Value, String> {
        let mut state = self
            .plan
            .try_lock()
            .map_err(|_| "Aguarde a operação em andamento.")?;
        *state = None;
        self.cancel.store(false, Ordering::Relaxed);
        #[cfg(windows)]
        {
            let (plan, data) = scan(
                advanced,
                &windows::roots()?,
                windows::bin(),
                &mut Budget::new(&self.cancel, 180),
            )?;
            *state = Some(plan);
            Ok(data)
        }
        #[cfg(not(windows))]
        let _ = advanced;
        #[cfg(not(windows))]
        Err("A limpeza de arquivos requer Windows.".into())
    }
    pub fn run(
        &self,
        scan_id: &str,
        ids: &[String],
        progress: impl Fn(Value),
    ) -> Result<Value, String> {
        let mut state = self
            .plan
            .try_lock()
            .map_err(|_| "Aguarde a operação em andamento.")?;
        self.cancel.store(false, Ordering::Relaxed);
        execute(
            state.as_mut().ok_or("Escaneie primeiro.")?,
            scan_id,
            ids,
            &Budget::new(&self.cancel, 300),
            progress,
        )
    }
}

#[cfg(test)]
mod tests;
