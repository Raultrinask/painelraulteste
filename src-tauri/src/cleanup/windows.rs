use super::*;
use std::{
    ffi::OsString,
    os::windows::{ffi::OsStringExt, fs::OpenOptionsExt, io::AsRawHandle},
    ptr::{null, null_mut},
};
use windows_sys::{
    core::{w, GUID},
    Win32::{
        Storage::FileSystem::*,
        System::{Com::CoTaskMemFree, Registry::*, Services::*},
        UI::Shell::*,
    },
};

fn folder(id: &GUID) -> Option<PathBuf> {
    let mut raw = null_mut();
    // O Shell aloca uma string UTF-16 terminada em zero.
    unsafe {
        let hr = SHGetKnownFolderPath(id, 0, null_mut(), &mut raw);
        if raw.is_null() {
            return None;
        }
        let path = if hr >= 0 {
            let len = (0..32768).find(|n| *raw.add(*n) == 0);
            len.map(|n| PathBuf::from(OsString::from_wide(std::slice::from_raw_parts(raw, n))))
        } else {
            None
        };
        CoTaskMemFree(raw.cast());
        path.filter(|p| p.is_absolute() && p.parent().is_some())
    }
}
fn steam() -> Option<PathBuf> {
    let mut buf = [0u16; 4096];
    let mut size = std::mem::size_of_val(&buf) as u32;
    let rc = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            w!("Software\\Valve\\Steam"),
            w!("SteamPath"),
            RRF_RT_REG_SZ,
            null_mut(),
            buf.as_mut_ptr().cast(),
            &mut size,
        )
    };
    if rc != 0 {
        return None;
    }
    let end = buf.iter().position(|v| *v == 0)?;
    let path = PathBuf::from(
        OsString::from_wide(&buf[..end])
            .to_string_lossy()
            .replace('/', "\\"),
    );
    (path.is_absolute()
        && path.parent().is_some()
        && safe_dir(&path)
        && path.join("steam.exe").is_file())
    .then_some(path)
}
pub(super) fn roots() -> Result<Roots, String> {
    let mut roots = Roots::new();
    for (name, id) in [
        ("local", FOLDERID_LocalAppData),
        ("roaming", FOLDERID_RoamingAppData),
        ("windows", FOLDERID_Windows),
        ("program", FOLDERID_ProgramData),
    ] {
        roots.insert(
            name,
            folder(&id).ok_or("Não foi possível localizar as pastas do Windows.")?,
        );
    }
    if let Some(path) = steam() {
        roots.insert("steam", path);
    }
    Ok(roots)
}
fn stamp(f: &fs::File) -> io::Result<Stamp> {
    let mut data = BY_HANDLE_FILE_INFORMATION::default();
    if unsafe { GetFileInformationByHandle(f.as_raw_handle(), &mut data) } == 0 {
        return Err(io::Error::last_os_error());
    }
    let m = f.metadata()?;
    if !m.is_file() || linked(&m) || data.nNumberOfLinks != 1 {
        return Err(io::ErrorKind::InvalidData.into());
    }
    Ok(Stamp {
        len: m.len(),
        modified: m.modified()?,
        identity: (
            data.dwVolumeSerialNumber as u64,
            (data.nFileIndexHigh as u64) << 32 | data.nFileIndexLow as u64,
        ),
    })
}
pub(super) fn inspect(path: &Path) -> io::Result<Stamp> {
    let f = fs::OpenOptions::new()
        .access_mode(FILE_READ_ATTRIBUTES)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)?;
    stamp(&f)
}
pub(super) fn remove(path: &Path, expected: &Stamp) -> io::Result<()> {
    // Verifique e remova pelo mesmo handle exclusivo, sem seguir o link final.
    let f = fs::OpenOptions::new()
        .access_mode(DELETE | FILE_READ_ATTRIBUTES)
        .share_mode(0)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)?;
    if stamp(&f)? != *expected {
        return Err(io::ErrorKind::InvalidData.into());
    }
    let mut buf = vec![0u16; 32768];
    let n = unsafe {
        GetFinalPathNameByHandleW(f.as_raw_handle(), buf.as_mut_ptr(), buf.len() as u32, 0)
    } as usize;
    if n == 0 || n >= buf.len() {
        return Err(io::Error::last_os_error());
    }
    let resolved = OsString::from_wide(&buf[..n]);
    let mut wanted = OsString::from(r"\\?\");
    wanted.push(path);
    if !resolved.eq_ignore_ascii_case(&wanted) {
        return Err(io::ErrorKind::PermissionDenied.into());
    }
    let flag = FILE_DISPOSITION_INFO { DeleteFile: true };
    if unsafe {
        SetFileInformationByHandle(
            f.as_raw_handle(),
            FileDispositionInfo,
            std::ptr::addr_of!(flag).cast(),
            std::mem::size_of_val(&flag) as u32,
        )
    } == 0
    {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

pub(super) fn bin() -> Option<(u64, u64)> {
    let mut info = SHQUERYRBINFO {
        cbSize: std::mem::size_of::<SHQUERYRBINFO>() as u32,
        ..Default::default()
    };
    if unsafe { SHQueryRecycleBinW(null(), &mut info) } < 0 {
        return None;
    }
    Some((
        info.i64NumItems.try_into().ok()?,
        info.i64Size.try_into().ok()?,
    ))
}
pub(super) fn empty_bin(expected: (u64, u64)) -> bool {
    // A confirmação nativa do Shell continua ativa. A Lixeira é uma operação global.
    bin() == Some(expected)
        && unsafe { SHEmptyRecycleBinW(null_mut(), null(), 0) } >= 0
        && bin() == Some((0, 0))
}

struct Handle(SC_HANDLE);
impl Drop for Handle {
    fn drop(&mut self) {
        unsafe {
            CloseServiceHandle(self.0);
        }
    }
}
fn state(h: &Handle) -> Option<u32> {
    let mut s = SERVICE_STATUS::default();
    (unsafe { QueryServiceStatus(h.0, &mut s) } != 0).then_some(s.dwCurrentState)
}
fn wait(h: &Handle, desired: u32) -> bool {
    for _ in 0..50 {
        if state(h) == Some(desired) {
            return true;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    false
}
// Só reinicia os serviços que esta operação pausou, inclusive em cancelamentos.
pub(super) struct Paused(Vec<Handle>);
impl Paused {
    pub(super) fn begin() -> Result<Self, String> {
        let error =
            "Não foi possível pausar o Windows Update. Verifique as permissões ou tente depois.";
        let mut paused = Self(vec![]);
        let scm = unsafe { OpenSCManagerW(null(), null(), SC_MANAGER_CONNECT) };
        if scm.is_null() {
            return Err(error.into());
        }
        let scm = Handle(scm);
        let mut handles = vec![];
        for name in [w!("wuauserv"), w!("BITS")] {
            let raw = unsafe {
                OpenServiceW(
                    scm.0,
                    name,
                    SERVICE_QUERY_STATUS | SERVICE_START | SERVICE_STOP,
                )
            };
            if raw.is_null() {
                return Err(error.into());
            }
            handles.push(Handle(raw));
        }
        for h in handles {
            match state(&h) {
                Some(SERVICE_STOPPED) => continue,
                Some(SERVICE_RUNNING) => {}
                _ => return Err(error.into()),
            }
            let mut status = SERVICE_STATUS::default();
            if unsafe { ControlService(h.0, SERVICE_CONTROL_STOP, &mut status) } == 0 {
                return Err(error.into());
            }
            paused.0.push(h);
            if !wait(paused.0.last().unwrap(), SERVICE_STOPPED) {
                return Err(error.into());
            }
        }
        Ok(paused)
    }
    pub(super) fn resume(&mut self) -> bool {
        self.0.retain(|h| {
            if state(h) == Some(SERVICE_STOP_PENDING) {
                wait(h, SERVICE_STOPPED);
            }
            if state(h) == Some(SERVICE_STOPPED) {
                unsafe {
                    StartServiceW(h.0, 0, null());
                }
            }
            !wait(h, SERVICE_RUNNING)
        });
        self.0.is_empty()
    }
}
impl Drop for Paused {
    fn drop(&mut self) {
        self.resume();
    }
}
