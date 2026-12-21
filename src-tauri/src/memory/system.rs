use super::{
    native::{totals, ResultV},
    *,
};
use std::{
    os::windows::process::CommandExt,
    process::{Command, Stdio},
    ptr::{null, null_mut},
    sync::Mutex,
    thread,
    time::{Duration, Instant},
};
use windows_sys::{
    core::w,
    Win32::{
        Foundation::*,
        Security::*,
        System::{SystemInformation::GetSystemDirectoryW, Threading::*},
        UI::{Shell::*, WindowsAndMessaging::SW_SHOWNORMAL},
    },
};
use wmi::{COMLibrary, WMIConnection};

thread_local! {static COM:Option<COMLibrary>=COMLibrary::new().ok();}
fn query<T: serde::de::DeserializeOwned>(sql: &str) -> Option<T> {
    COM.with(|c| {
        WMIConnection::new((*c)?)
            .ok()?
            .raw_query::<T>(sql)
            .ok()?
            .into_iter()
            .next()
    })
}
#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Module {
    configured_clock_speed: u32,
    speed: u32,
}
#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Cache {
    standby_cache_normal_priority_bytes: u64,
    standby_cache_core_bytes: u64,
    standby_cache_reserve_bytes: u64,
}
fn cache() -> Option<u64> {
    let c=query::<Cache>("SELECT StandbyCacheNormalPriorityBytes,StandbyCacheCoreBytes,StandbyCacheReserveBytes FROM Win32_PerfRawData_PerfOS_Memory")?;
    Some(
        c.standby_cache_normal_priority_bytes
            + c.standby_cache_core_bytes
            + c.standby_cache_reserve_bytes,
    )
}

#[link(name = "ntdll")]
extern "system" {
    fn NtSetSystemInformation(class: u32, info: *const u32, len: u32) -> i32;
}
fn purge() -> Result<(), String> {
    // Habilita somente o privilégio necessário, se já atribuído ao token.
    let mut token = null_mut();
    let mut luid = LUID::default();
    let err = "O Windows não autorizou a limpeza da memória em espera.";
    unsafe {
        if LookupPrivilegeValueW(null(), w!("SeProfileSingleProcessPrivilege"), &mut luid) == 0
            || OpenProcessToken(
                GetCurrentProcess(),
                TOKEN_QUERY | TOKEN_ADJUST_PRIVILEGES,
                &mut token,
            ) == 0
        {
            return Err(err.into());
        }
        let enable = TOKEN_PRIVILEGES {
            PrivilegeCount: 1,
            Privileges: [LUID_AND_ATTRIBUTES {
                Luid: luid,
                Attributes: SE_PRIVILEGE_ENABLED,
            }],
        };
        let mut old = TOKEN_PRIVILEGES::default();
        let mut n = 0;
        SetLastError(0);
        let allowed = AdjustTokenPrivileges(
            token,
            0,
            &enable,
            size_of_val(&old) as u32,
            &mut old,
            &mut n,
        ) != 0
            && GetLastError() == 0;
        // SystemMemoryListInformation, MemoryPurgeStandbyList. Nunca esvazia working sets.
        let ok = allowed && NtSetSystemInformation(80, &4, 4) == 0;
        let restored = old.PrivilegeCount == 0
            || AdjustTokenPrivileges(token, 0, &old, 0, null_mut(), null_mut()) != 0;
        CloseHandle(token);
        if !restored {
            return Err("Falha ao restaurar permissões. Feche o painel.".into());
        }
        if !ok {
            return Err(err.into());
        }
    }
    Ok(())
}

// A ponte recebe apenas comandos fixos para MMAgent e o agendamento legado.
fn boolean(script: &'static str) -> Result<bool, String> {
    let mut dir = [0u16; 32768];
    let n = unsafe { GetSystemDirectoryW(dir.as_mut_ptr(), dir.len() as u32) } as usize;
    if n == 0 || n >= dir.len() {
        return Err("Diretório do Windows indisponível.".into());
    }
    let root = String::from_utf16(&dir[..n]).map_err(|_| "Diretório inválido.")?;
    let exe = Path::new(&root).join(r"WindowsPowerShell\v1.0\powershell.exe");
    let mut child = Command::new(exe)
        .current_dir(&root)
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            &format!(
                "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; {script}"
            ),
        ])
        .creation_flags(0x08000000)
        .stdout(Stdio::piped())
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| e.to_string())?;
    let start = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if start.elapsed() < Duration::from_secs(30) => {
                thread::sleep(Duration::from_millis(40))
            }
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("Tempo limite. Atualize a leitura antes de repetir.".into());
            }
        }
    }
    let output = child.wait_with_output().map_err(|e| e.to_string())?;
    match (
        output.status.success(),
        String::from_utf8_lossy(&output.stdout).trim(),
    ) {
        (true, "True") => Ok(true),
        (true, "False") => Ok(false),
        _ => Err("O Windows não confirmou o estado. Confira as permissões.".into()),
    }
}
pub(crate) fn external(uri: &str) -> ResultV {
    let wide: Vec<u16> = uri.encode_utf16().chain([0]).collect();
    if unsafe {
        ShellExecuteW(
            null_mut(),
            w!("open"),
            wide.as_ptr(),
            null(),
            null(),
            SW_SHOWNORMAL,
        )
    } as isize
        <= 32
    {
        return Err("O Windows não abriu o destino.".into());
    }
    Ok(json!({"ok":true}))
}

pub(super) fn dispatch(channel: &str, p: Value) -> ResultV {
    static COMPRESS: Mutex<()> = Mutex::new(());
    static STANDBY: Mutex<()> = Mutex::new(());
    let action = p.as_str().unwrap_or("");
    let admin = unsafe { IsUserAnAdmin() } != 0;
    let denied = json!({"ok":false,"needsAdmin":true,"error":"Execute como administrador para alterar a memória."});
    match channel {
        "memory:xmp-status" => {
            let m = query::<Module>("SELECT ConfiguredClockSpeed,Speed FROM Win32_PhysicalMemory")
                .ok_or("Sem leitura SMBIOS.")?;
            Ok(xmp(m.configured_clock_speed, m.speed))
        }
        "memory:compression" => {
            let _lock = COMPRESS
                .try_lock()
                .map_err(|_| "Consulta de compactação em andamento.")?;
            if action != "status" && !admin {
                return Ok(denied);
            }
            let enabled = boolean(match action {
                "status" => "(Get-MMAgent).MemoryCompression",
                "enable" => "Enable-MMAgent -MemoryCompression; (Get-MMAgent).MemoryCompression",
                "disable" => "Disable-MMAgent -MemoryCompression; (Get-MMAgent).MemoryCompression",
                _ => return Err("Ação inválida.".into()),
            })?;
            if action != "status" && enabled != (action == "enable") {
                return Err("O Windows não confirmou a alteração.".into());
            }
            let gb = totals()?.0 as f64 / GIB as f64;
            Ok(
                json!({"ok":true,"memoryCompression":enabled,"totalRamGB":gb,"changed":action!="status","recommendation":if gb<=8.{"enable"}else{"keep"}}),
            )
        }
        "memory:standbylist" => {
            let _lock = STANDBY.try_lock().map_err(|_| "Limpeza em andamento.")?;
            if action != "status" && !admin {
                return Ok(denied);
            }
            if action == "run" {
                let before = cache();
                let available = totals()?.1;
                purge()?;
                thread::sleep(Duration::from_millis(150));
                let delta = match (before, cache()) {
                    (Some(a), Some(b)) => a.saturating_sub(b),
                    _ => totals()?.1.saturating_sub(available),
                };
                return Ok(
                    json!({"ok":true,"cleared":true,"freedMb":(delta as f64/1048576.*10.).round()/10.}),
                );
            }
            let exists = boolean(match action {
                "status" => {
                    r"[bool](Get-ScheduledTask | Where-Object { $_.TaskPath -eq '\Raul Otimizacao\' -and $_.TaskName -eq 'Limpeza Standby List' })"
                }
                "disable" => {
                    r"Unregister-ScheduledTask -TaskPath '\Raul Otimizacao\' -TaskName 'Limpeza Standby List' -Confirm:$false; [bool](Get-ScheduledTask | Where-Object { $_.TaskPath -eq '\Raul Otimizacao\' -and $_.TaskName -eq 'Limpeza Standby List' })"
                }
                _ => return Err("Ação inválida.".into()),
            })?;
            if action == "disable" && exists {
                return Err("Tarefa legada ainda presente.".into());
            }
            Ok(json!({"ok":true,"enabled":false,"legacyTaskPresent":exists}))
        }
        "memory:open-startup" => external("ms-settings:startupapps"),
        "memory:settings" => external(match action {
            "startup" => "ms-settings:startupapps",
            "background" => "ms-settings:appsfeatures",
            "capture" => "ms-settings:gaming-gamedvr",
            "taskbar" => "ms-settings:taskbar",
            "signin" => "ms-settings:signinoptions",
            _ => return Err("Destino inválido.".into()),
        }),
        "app:openExternal" if action == "https://www.cpuid.com/softwares/cpu-z.html" => {
            external(action)
        }
        _ => Err("Comando indisponível.".into()),
    }
}
