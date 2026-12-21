use super::*;
use std::{fs, mem::size_of, ptr::null_mut, sync::Mutex};
use windows_sys::Win32::{
    Foundation::*,
    Security::*,
    System::{
        Diagnostics::ToolHelp::*, ProcessStatus::*, RemoteDesktop::ProcessIdToSessionId,
        SystemInformation::*, Threading::*,
    },
    UI::{Shell::IsUserAnAdmin, WindowsAndMessaging::*},
};

pub(super) type ResultV = Result<Value, String>;
struct Handle(HANDLE);
impl Drop for Handle {
    fn drop(&mut self) {
        unsafe {
            CloseHandle(self.0);
        }
    }
}
fn open(pid: u32, rights: u32) -> Option<Handle> {
    let h = unsafe { OpenProcess(rights, 0, pid) };
    if h.is_null() {
        None
    } else {
        Some(Handle(h))
    }
}
fn session(pid: u32) -> Option<u32> {
    let mut id = 0;
    (unsafe { ProcessIdToSessionId(pid, &mut id) } != 0).then_some(id)
}
fn started(h: HANDLE) -> Option<u64> {
    let [mut a, mut b, mut c, mut d] = [FILETIME::default(); 4];
    (unsafe { GetProcessTimes(h, &mut a, &mut b, &mut c, &mut d) } != 0)
        .then_some((a.dwHighDateTime as u64) << 32 | a.dwLowDateTime as u64)
}
fn name(h: HANDLE) -> Option<String> {
    let mut buf = [0u16; 32768];
    let mut n = buf.len() as u32;
    if unsafe { QueryFullProcessImageNameW(h, 0, buf.as_mut_ptr(), &mut n) } == 0 {
        return None;
    }
    let path = String::from_utf16(&buf[..n as usize]).ok()?;
    Some(Path::new(&path).file_stem()?.to_str()?.to_lowercase())
}
fn owner(h: HANDLE) -> Option<Vec<u8>> {
    let mut token = null_mut();
    if unsafe { OpenProcessToken(h, TOKEN_QUERY, &mut token) } == 0 {
        return None;
    }
    let token = Handle(token);
    // O buffer mantém o alinhamento de TOKEN_USER durante a cópia do SID.
    let mut buf = [0usize; 128];
    let mut n = 0;
    unsafe {
        if GetTokenInformation(
            token.0,
            TokenUser,
            buf.as_mut_ptr().cast(),
            size_of_val(&buf) as u32,
            &mut n,
        ) == 0
        {
            return None;
        }
        let sid = (*buf.as_ptr().cast::<TOKEN_USER>()).User.Sid;
        if IsValidSid(sid) == 0 {
            return None;
        }
        Some(std::slice::from_raw_parts(sid.cast::<u8>(), GetLengthSid(sid) as usize).to_vec())
    }
}
fn counters(h: HANDLE) -> Option<PROCESS_MEMORY_COUNTERS_EX> {
    let mut m = PROCESS_MEMORY_COUNTERS_EX::default();
    m.cb = size_of_val(&m) as u32;
    (unsafe {
        K32GetProcessMemoryInfo(h, (&mut m as *mut PROCESS_MEMORY_COUNTERS_EX).cast(), m.cb)
    } != 0)
        .then_some(m)
}
fn processes() -> Result<Vec<Row>, String> {
    let sid = session(std::process::id()).ok_or("Sessão indisponível.")?;
    let raw = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) };
    if raw == INVALID_HANDLE_VALUE {
        return Err("Falha ao listar processos.".into());
    }
    let snap = Handle(raw);
    let mut e = PROCESSENTRY32W {
        dwSize: size_of::<PROCESSENTRY32W>() as u32,
        ..Default::default()
    };
    let mut rows = vec![];
    let mut ok = unsafe { Process32FirstW(snap.0, &mut e) };
    while ok != 0 {
        let pid = e.th32ProcessID;
        if session(pid) == Some(sid) {
            if let Some(h) = open(pid, PROCESS_QUERY_LIMITED_INFORMATION) {
                if let (Some(m), Some(stamp)) = (counters(h.0), started(h.0)) {
                    let end = e
                        .szExeFile
                        .iter()
                        .position(|&x| x == 0)
                        .unwrap_or(e.szExeFile.len());
                    let exe = String::from_utf16_lossy(&e.szExeFile[..end]);
                    let key = Path::new(&exe)
                        .file_stem()
                        .unwrap_or_default()
                        .to_string_lossy();
                    rows.push(Row {
                        pid,
                        name: key.into_owned(),
                        bytes: m.WorkingSetSize as u64,
                        started: stamp,
                    })
                }
            }
        }
        ok = unsafe { Process32NextW(snap.0, &mut e) };
    }
    if rows.is_empty() || unsafe { GetLastError() } != ERROR_NO_MORE_FILES {
        return Err("Leitura incompleta dos processos.".into());
    }
    Ok(rows)
}
fn foreground() -> Option<String> {
    let mut pid = 0;
    unsafe {
        GetWindowThreadProcessId(GetForegroundWindow(), &mut pid);
    }
    name(open(pid, PROCESS_QUERY_LIMITED_INFORMATION)?.0)
}
fn priority(h: HANDLE) -> Option<u32> {
    let mut p = 0u32;
    (unsafe { GetProcessInformation(h, ProcessMemoryPriority, (&mut p as *mut u32).cast(), 4) }
        != 0)
        .then_some(p)
}
pub(crate) fn save<T: Serialize>(file: &Path, data: &T) -> Result<(), String> {
    let bytes = serde_json::to_vec(data).map_err(|e| e.to_string())?;
    let tmp = file.with_extension(format!("{}.tmp", uuid::Uuid::new_v4()));
    let write = || -> std::io::Result<()> {
        use std::io::Write;
        fs::create_dir_all(file.parent().unwrap())?;
        let mut f = fs::File::create_new(&tmp)?;
        f.write_all(&bytes)?;
        f.sync_all()?;
        drop(f);
        fs::rename(&tmp, file)
    };
    write().map_err(|e| {
        let _ = fs::remove_file(tmp);
        e.to_string()
    })
}
pub(super) fn load<T: serde::de::DeserializeOwned + Default>(file: &Path) -> Result<T, String> {
    match fs::read(file) {
        Ok(data) => serde_json::from_slice(&data)
            .map_err(|_| "Backup inválido. Nenhum ajuste aplicado.".into()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(T::default()),
        Err(e) => Err(e.to_string()),
    }
}
fn adjust(file: &Path, rows: &[Row], mut saved: Vec<Saved>, p: &Value) -> ResultV {
    let (undo, keys) = selection(p)?;
    let me = unsafe { GetCurrentProcess() };
    let user = owner(me).ok_or("Usuário indisponível.")?;
    let sid = session(std::process::id()).ok_or("Sessão indisponível.")?;
    let mut changed = 0;
    let mut requested = 0;
    for r in rows {
        let key = r.name.to_lowercase();
        if !keys.contains(&key) || r.pid <= 4 || r.pid == std::process::id() {
            continue;
        }
        let old = saved
            .iter()
            .find(|s| s.pid == r.pid && s.started == r.started && s.key == key)
            .cloned();
        if undo != old.is_some() {
            continue;
        }
        requested += 1;
        let Some(h) = open(r.pid, PROCESS_QUERY_INFORMATION | PROCESS_SET_INFORMATION) else {
            continue;
        };
        if started(h.0) != Some(r.started)
            || name(h.0).as_ref() != Some(&key)
            || session(r.pid) != Some(sid)
            || owner(h.0).as_ref() != Some(&user)
        {
            continue;
        }
        let Some(current) = priority(h.0) else {
            continue;
        };
        if undo && current != 3 {
            if old.as_ref().is_some_and(|s| s.original == current) {
                saved.retain(|s| Some(s) != old.as_ref());
                save(file, &saved)?
            }
            continue;
        }
        let active = !undo && foreground().is_none_or(|n| n == key);
        let Some(next) = target(current, old.as_ref().map(|s| s.original), undo, active) else {
            continue;
        };
        let entry = Saved {
            pid: r.pid,
            key: key.clone(),
            started: r.started,
            original: old.map_or(current, |s| s.original),
        };
        if !undo {
            saved.push(entry.clone());
            save(file, &saved)?
        }
        let applied = priority(h.0) == Some(current)
            && (undo || foreground().is_some_and(|n| n != key))
            && unsafe {
                SetProcessInformation(h.0, ProcessMemoryPriority, (&next as *const u32).cast(), 4)
            } != 0;
        let confirmed = applied && priority(h.0) == Some(next);
        if confirmed {
            changed += 1
        }
        if (undo && confirmed) || (!undo && !applied) {
            saved.retain(|s| s != &entry);
            save(file, &saved)?
        }
    }
    if requested == 0 {
        return Err("Atualize a lista de aplicativos.".into());
    }
    let pending = saved.iter().filter(|s| keys.contains(&s.key)).count();
    Ok(
        json!({"ok":true,"changed":changed,"skipped":requested-changed,"pending":if undo{pending}else{0}}),
    )
}
pub(super) fn totals() -> Result<(u64, u64), String> {
    let mut m = MEMORYSTATUSEX {
        dwLength: size_of::<MEMORYSTATUSEX>() as u32,
        ..Default::default()
    };
    if unsafe { GlobalMemoryStatusEx(&mut m) } == 0 {
        return Err("RAM indisponível.".into());
    }
    Ok((m.ullTotalPhys, m.ullAvailPhys))
}
pub(super) fn dispatch(dir: &Path, channel: &str, p: Value) -> ResultV {
    static LOCK: Mutex<()> = Mutex::new(());
    match channel {
        "memory:usage" => {
            let (total, available) = totals()?;
            let panel = counters(unsafe { GetCurrentProcess() }).map(|m| m.PrivateUsage);
            Ok(
                json!({"total":total,"available":available,"panelBytes":panel,"pressure":pressure(total,available),"nativeHost":true}),
            )
        }
        "system:isAdmin" => Ok(json!({"isAdmin":unsafe{IsUserAnAdmin()}!=0})),
        "memory:top-apps" | "memory:priorities" => {
            let _lock = LOCK.lock().map_err(|_| "Prioridades indisponíveis.")?;
            let rows = processes()?;
            let file = dir.join("priorities.json");
            let saved: Vec<Saved> = load(&file)?;
            if saved
                .iter()
                .any(|s| label(&s.key).is_none() || !matches!(s.original, 4 | 5))
            {
                return Err("Backup de prioridades inválido.".into());
            }
            if channel == "memory:top-apps" {
                Ok(snapshot(&rows, &saved))
            } else {
                adjust(&file, &rows, saved, &p)
            }
        }
        "memory:startup-list" | "apps:toggleTweak" => {
            let _lock = LOCK.lock().map_err(|_| "Inicialização indisponível.")?;
            startup::handle(dir, channel, &p)
        }
        _ => system::dispatch(channel, p),
    }
}
