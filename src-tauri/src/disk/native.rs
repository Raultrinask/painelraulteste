use super::*;

use serde_json::json;
use std::{
    io::Read,
    os::windows::process::CommandExt,
    process::{Command, Stdio},
    ptr::null_mut,
    sync::Mutex,
    thread,
    time::{Duration, Instant},
};
use windows_sys::Win32::{
    Storage::FileSystem::*, System::SystemInformation::GetSystemDirectoryW,
    UI::Shell::IsUserAnAdmin,
};
use winreg::{enums::HKEY_LOCAL_MACHINE, RegKey};
use wmi::{COMLibrary, WMIConnection};
type Reply = Result<Value, String>;
fn err(e: impl ToString) -> String {
    e.to_string()
}
fn system() -> Result<String, String> {
    let mut path = [0u16; 32768];
    let n = unsafe { GetSystemDirectoryW(path.as_mut_ptr(), path.len() as u32) } as usize;
    if n == 0 || n >= path.len() {
        return Err("System32 indisponível.".into());
    }
    String::from_utf16(&path[..n]).map_err(err)
}
fn root(c: char) -> [u16; 4] {
    [c as u16, 58, 92, 0]
}
fn fixed(c: char) -> bool {
    unsafe { GetDriveTypeW(root(c).as_ptr()) == 3 }
}
pub(super) fn list() -> Result<Vec<Volume>, String> {
    let system = system()?
        .chars()
        .next()
        .ok_or("Unidade do sistema indisponível.")?
        .to_ascii_uppercase();
    let mask = unsafe { GetLogicalDrives() };
    if mask == 0 {
        return Err(err(std::io::Error::last_os_error()));
    }
    let mut rows = Vec::with_capacity(mask.count_ones() as usize);
    for c in 'A'..='Z' {
        if mask & (1 << (c as u8 - b'A')) == 0 || !fixed(c) {
            continue;
        }
        let path = root(c);
        let mut name = [0u16; 261];
        let (mut total, mut free) = (0, 0);
        unsafe {
            if GetDiskFreeSpaceExW(path.as_ptr(), null_mut(), &mut total, &mut free) == 0 {
                continue;
            }
            if GetVolumeInformationW(
                path.as_ptr(),
                name.as_mut_ptr(),
                name.len() as u32,
                null_mut(),
                null_mut(),
                null_mut(),
                null_mut(),
                0,
            ) == 0
            {
                name[0] = 0;
            }
        }
        let label = String::from_utf16_lossy(
            &name[..name.iter().position(|n| *n == 0).unwrap_or(name.len())],
        );
        rows.push(volume(c, &label, total, free, system));
    }
    Ok(rows)
}
fn last_access() -> Result<u32, String> {
    RegKey::predef(HKEY_LOCAL_MACHINE)
        .open_subkey(r"SYSTEM\CurrentControlSet\Control\FileSystem")
        .and_then(|key| key.get_value("NtfsDisableLastAccessUpdate"))
        .map_err(err)
}
// Executáveis do sistema e parâmetros fixos. A saída é drenada mesmo após o limite de captura.
fn tool(exe: &str, args: &[&str], seconds: u64) -> Result<String, String> {
    let dir = system()?;
    let mut child = Command::new(Path::new(&dir).join(exe))
        .current_dir(dir)
        .args(args)
        .creation_flags(0x08000000)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(err)?;
    let mut pipe = child.stdout.take().unwrap();
    let reader = thread::spawn(move || {
        let mut out = Vec::new();
        let _ = pipe.by_ref().take(1024 * 1024).read_to_end(&mut out);
        let _ = std::io::copy(&mut pipe, &mut std::io::sink());
        out
    });
    let start = Instant::now();
    let code = loop {
        if let Some(status) = child.try_wait().map_err(err)? {
            break status.code();
        }
        if start.elapsed() >= Duration::from_secs(seconds) {
            let _ = child.kill();
            let _ = child.wait();
            return Err(format!(
                "Tempo limite de {exe}. Consulte o estado antes de repetir."
            ));
        }
        thread::sleep(Duration::from_millis(50));
    };
    let bytes = reader.join().map_err(|_| "Falha ao ler a saída.")?;
    let output = String::from_utf8_lossy(&bytes).replace('\0', "");
    match code {
        Some(0) => Ok(output),
        Some(3010) => {
            Err("O Windows solicitou uma reinicialização. Reinicie e atualize a leitura.".into())
        }
        _ if exe == "dism.exe"
            && ["in use", "servicing operations", "0x800f0975"]
                .iter()
                .any(|s| output.to_lowercase().contains(s)) =>
        {
            Err("O Windows está usando a reserva. Aguarde o fim das atualizações.".into())
        }
        _ => Err(format!(
            "{exe} não confirmou a operação (código {}).",
            code.unwrap_or(-1)
        )),
    }
}
fn reserve(target: Option<bool>) -> Reply {
    let read = || {
        reserve_state(&tool(
            "dism.exe",
            &["/English", "/Online", "/Get-ReservedStorageState"],
            120,
        )?)
        .ok_or("O DISM não informou o estado da reserva.".to_string())
    };
    let mut enabled = read()?;
    if let Some(next) = target.filter(|t| *t != enabled) {
        tool(
            "dism.exe",
            &[
                "/English",
                "/Online",
                "/Set-ReservedStorageState",
                if next {
                    "/State:Enabled"
                } else {
                    "/State:Disabled"
                },
                "/NoRestart",
            ],
            120,
        )?;
        enabled = read()?;
        if enabled != next {
            return Err("Mudança da reserva não confirmada.".into());
        }
    }
    Ok(
        json!({"ok":true,"enabled":enabled,"state":if enabled{"Enabled"}else{"Disabled"},"message":if enabled{"Reserva do Windows ativada."}else{"Reserva do Windows desativada."}}),
    )
}
thread_local! {static COM:Option<COMLibrary>=COMLibrary::new().ok();}
fn ssds() -> Result<std::collections::BTreeSet<char>, String> {
    let db = COM
        .with(|c| WMIConnection::with_namespace_path(r"ROOT\Microsoft\Windows\Storage", (*c)?).ok())
        .ok_or("Provedor de armazenamento indisponível.")?;
    let physical: Vec<Physical> = db
        .raw_query("SELECT UniqueId,MediaType,BusType FROM MSFT_PhysicalDisk")
        .map_err(err)?;
    let disks: Vec<Disk> = db
        .raw_query("SELECT Number,UniqueId FROM MSFT_Disk")
        .map_err(err)?;
    let partitions: Vec<Partition> = db
        .raw_query("SELECT DiskNumber,DriveLetter FROM MSFT_Partition")
        .map_err(err)?;
    let result = targets(&physical, &disks, partitions)
        .into_iter()
        .filter(|c| fixed(*c))
        .collect();
    Ok(result)
}
fn ssd(dir: &Path) -> Reply {
    let drives = ssds()?;
    let folder = dir.join(uuid::Uuid::new_v4().to_string());
    std::fs::create_dir_all(&folder).map_err(err)?;
    let mut copies = 0;
    for (name, key) in [
        (
            "FileSystem",
            r"HKLM\SYSTEM\CurrentControlSet\Control\FileSystem",
        ),
        ("Storage", r"HKLM\SYSTEM\CurrentControlSet\Control\Storage"),
        (
            "storahci",
            r"HKLM\SYSTEM\CurrentControlSet\Services\storahci\Parameters",
        ),
    ] {
        let dest = folder.join(format!("{name}.reg"));
        match tool(
            "reg.exe",
            &["export", key, dest.to_str().ok_or("Caminho inválido.")?],
            30,
        ) {
            Ok(_) if dest.metadata().is_ok_and(|m| m.len() > 0) => copies += 1,
            _ if name == "FileSystem" => {
                return Err("Sem cópia de FileSystem. Configuração preservada.".into())
            }
            _ => {}
        }
    }
    tool(
        "fsutil.exe",
        &["behavior", "set", "disablelastaccess", "1"],
        120,
    )?;
    if last_access()? & 1 != 1 {
        return Err("NTFS não confirmou o ajuste. Reinicie e verifique novamente.".into());
    }
    let mut failed = vec![];
    for c in &drives {
        let drive = format!("{c}:");
        if !fixed(*c) || tool("defrag.exe", &[&drive, "/L"], 600).is_err() {
            failed.push(drive)
        }
    }
    if !failed.is_empty() {
        return Err(format!(
            "NTFS ajustado. TRIM não confirmado em {}.",
            failed.join(", ")
        ));
    }
    Ok(
        json!({"ok":true,"message":format!("NTFS ajustado. TRIM concluído em {} volume(s) SSD identificado(s). Cópias do Registro: {copies}/3.",drives.len()),"backup":folder}),
    )
}
pub(super) fn run(dir: &Path, action: Action) -> Reply {
    static LOCK: Mutex<()> = Mutex::new(());
    match action {
        Action::Status => {
            return Ok(match last_access() {
                Ok(n) => {
                    json!({"sataStatus":if n&1==1{"applied"}else{"not-applied"},"sataApplied":n&1==1})
                }
                Err(e) => json!({"sataStatus":"unknown","sataMessage":e}),
            })
        }
        _ => {}
    }
    if unsafe { IsUserAnAdmin() } == 0 {
        return Err("Abra o painel como administrador para esta operação.".into());
    }
    let _guard = LOCK
        .try_lock()
        .map_err(|_| "Uma operação de disco está em andamento.")?;
    match action {
        Action::Reserve(target) => reserve(target),
        Action::Ssd => ssd(dir),
        Action::Scan(c) | Action::Optimize(c) => {
            if !fixed(c) {
                return Err("A unidade fixa não está mais disponível.".into());
            }
            let drive = format!("{c}:");
            let (name, flag, timeout, label) = if matches!(action, Action::Scan(_)) {
                ("chkdsk.exe", "/scan", 240, "Verificação online")
            } else {
                ("defrag.exe", "/O", 600, "Otimização")
            };
            let output = tool(name, &[&drive, flag], timeout)?;
            Ok(
                json!({"ok":true,"message":format!("{label} de {drive} concluída."),"output":output}),
            )
        }
        _ => unreachable!(),
    }
}

#[test]
#[ignore = "Somente leitura em um Windows com volumes montados"]
fn windows_disk_read_only() {
    let rows = list().unwrap();
    assert!(rows.iter().any(|row| row.system));
    assert!(rows.iter().all(|row| row.free <= row.size));
    let drives = ssds().unwrap();
    assert!(drives.iter().all(|c| fixed(*c)));
    println!(
        "{} volumes fixos e {} volumes SSD reconhecidos",
        rows.len(),
        drives.len()
    );
}
