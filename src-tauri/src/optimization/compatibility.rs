// Somente os seis ajustes especializados usam os scripts já distribuídos pelo Electron.
use super::*;
use std::{
    io::{Read, Write},
    os::windows::process::CommandExt,
    process::{Command, Stdio},
    thread,
    time::{Duration, Instant},
};
use windows_sys::Win32::System::SystemInformation::GetSystemDirectoryW;
const STATUS: &str = include_str!("../../../resources/scripts/optimization-status.ps1");
const CHANGE: &str = include_str!("../../../resources/scripts/optimize.ps1");

pub(super) fn valid(id: &str, s: &Value) -> bool {
    if s["tweak"] != id {
        return false;
    }
    let entries = |field: &str| s[field].as_array().filter(|rows| !rows.is_empty());
    match id{
 "disable_nagle"=>entries("registry").is_some_and(|rows|rows.iter().all(|r|{
 r["path"].as_str().and_then(|p|p.strip_prefix(r"HKLM:\SYSTEM\CurrentControlSet\Services\Tcpip\Parameters\Interfaces\")).is_some_and(|k|uuid::Uuid::parse_str(k).is_ok())&&
 matches!(r["name"].as_str(),Some("TcpAckFrequency"|"TcpDelAckTicks"|"TCPNoDelay"))&&
 (r["exists"]==false||(r["exists"]==true&&r["kind"]=="DWord"&&r["value"].as_i64().is_some()))
 })),
 "disable_usb_selective_suspend"=>s["plan"].as_str().is_some_and(|p|uuid::Uuid::parse_str(p).is_ok())&&["ac","dc"].iter().all(|k|s[*k]==0||s[*k]==1),
 "disable_nic_interrupt_moderation"|"disable_nic_eee"=>entries("adapters").is_some_and(|rows|rows.iter().all(|a|{
 a["guid"].as_str().is_some_and(|g|uuid::Uuid::parse_str(g).is_ok())&&a["value"].as_array().is_some_and(|v|!v.is_empty()&&v.iter().all(|n|n.as_u64().is_some()||n.as_str().is_some_and(|x|x.parse::<u32>().is_ok())))
 })),
 "disable_telemetry_tasks"=>entries("tasks").is_some_and(|rows|rows.iter().all(|v|{
 let Some((path,name))=v["path"].as_str().zip(v["name"].as_str())else{return false};
 matches!(v["state"].as_str(),Some("Disabled"|"Ready"|"Running"|"Queued"))&&
 [r"\Microsoft\Windows\Power Efficiency Diagnostics\AnalyzeSystem",r"\Microsoft\Windows\DiskDiagnostic\Microsoft-Windows-DiskDiagnosticDataCollector",r"\Microsoft\Windows\NetTrace\GatherNetworkInfo",r"\Microsoft\Windows\Device Information\Device",r"\Microsoft\Windows\Maps\MapsUpdateTask"].contains(&format!("{path}{name}").as_str())
 })),
 _=>false}
}
fn run(script: &'static str, ids: &str, action: &str, dir: &Path) -> Result<String, String> {
    let mut buf = [0u16; 32768];
    let len = unsafe { GetSystemDirectoryW(buf.as_mut_ptr(), buf.len() as u32) } as usize;
    if len == 0 || len >= buf.len() {
        return Err("System32 indisponível.".into());
    }
    let root = String::from_utf16(&buf[..len]).map_err(|_| "Diretório inválido.")?;
    // O código é incorporado na compilação. Os dados entram como parâmetros separados.
    let invoke = if action.is_empty() {
        "& $script -OnlyIds $env:RAUL_OPT_IDS"
    } else {
        "& $script -Tweak $env:RAUL_OPT_IDS -Action $env:RAUL_OPT_ACTION -SnapshotDir $env:RAUL_OPT_DIR"
    };
    let command=format!("$ErrorActionPreference='Stop'; [Console]::InputEncoding=[Text.UTF8Encoding]::new($false); $script=[scriptblock]::Create([Console]::In.ReadToEnd()); {invoke}");
    let mut child = Command::new(Path::new(&root).join(r"WindowsPowerShell\v1.0\powershell.exe"))
        .current_dir(&root)
        .env("RAUL_OPT_IDS", ids)
        .env("RAUL_OPT_ACTION", action)
        .env("RAUL_OPT_DIR", dir)
        .args(["-NoProfile", "-NonInteractive", "-Command", &command])
        .creation_flags(0x08000000)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;
    let mut input = child.stdin.take().unwrap();
    let out = child.stdout.take().unwrap();
    let err = child.stderr.take().unwrap();
    let write =
        thread::spawn(move || input.write_all(script.trim_start_matches('\u{feff}').as_bytes()));
    fn read(pipe: impl Read) -> String {
        let mut bytes = vec![];
        let _ = pipe.take(2_000_000).read_to_end(&mut bytes);
        String::from_utf8_lossy(&bytes).into_owned()
    }
    let stdout = thread::spawn(move || read(out));
    let stderr = thread::spawn(move || read(err));
    let start = Instant::now();
    let exit = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if start.elapsed() < Duration::from_secs(60) => {
                thread::sleep(Duration::from_millis(50))
            }
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("Tempo limite. Atualize a leitura antes de repetir.".into());
            }
        }
    };
    let text = stdout.join().unwrap_or_default();
    let msg = stderr.join().unwrap_or_default();
    if !exit.success() || !matches!(write.join(), Ok(Ok(()))) {
        return Err(format!(
            "Windows não confirmou a operação. {}",
            if msg.trim().is_empty() { &text } else { &msg }
        )
        .chars()
        .take(512)
        .collect());
    }
    Ok(text)
}
pub(super) fn status(id: Option<&str>) -> Result<Vec<Value>, String> {
    let ids = ITEMS
        .iter()
        .filter(|t| t.rules.is_empty() && id.is_none_or(|v| v == t.id))
        .map(|t| t.id.as_str())
        .collect::<Vec<_>>()
        .join(",");
    if ids.is_empty() {
        return Err("Ajuste inválido.".into());
    }
    let output = run(STATUS, &ids, "", Path::new(""))?;
    let data: Value = serde_json::from_str(output.trim().lines().last().unwrap_or_default())
        .map_err(|_| "Estado indisponível.")?;
    data["checks"]
        .as_array()
        .cloned()
        .ok_or("Verificação indisponível.".into())
}
pub(super) fn change(dir: &Path, id: &str, action: &str) -> Result<(), String> {
    if !find(id)?.rules.is_empty() {
        return Err("Ajuste inválido.".into());
    }
    run(CHANGE, id, action, dir).map(|_| ())
}
