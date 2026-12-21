use serde_json::Value;
use std::path::Path;
#[derive(serde::Serialize)]
#[serde(untagged)]
pub enum Response {
    Volumes(Vec<Volume>),
    Result(Value),
}
#[derive(serde::Serialize)]
pub struct Volume {
    #[serde(rename = "DeviceID")]
    id: String,
    #[serde(rename = "VolumeName")]
    label: String,
    #[serde(rename = "SizeGB")]
    size: f64,
    #[serde(rename = "FreeGB")]
    free: f64,
    #[serde(rename = "defaultRoute")]
    system: bool,
}
#[cfg(windows)]
mod native;
#[cfg(test)]
mod tests;

#[derive(Debug, PartialEq)]
enum Action {
    List,
    Status,
    Reserve(Option<bool>),
    Ssd,
    Scan(char),
    Optimize(char),
}
fn letter(s: &str) -> Option<char> {
    match s.trim().trim_end_matches('\\').as_bytes() {
        [c, b':'] if c.is_ascii_alphabetic() => Some(c.to_ascii_uppercase() as char),
        _ => None,
    }
}
fn parse(channel: &str, p: &Value) -> Result<Action, String> {
    let drive = || {
        p["drive"]
            .as_str()
            .and_then(letter)
            .ok_or("Selecione uma unidade válida.")
    };
    Ok(match channel {
        "disk:list" => Action::List,
        "optimization:hardwareStatus" => Action::Status,
        "disk:reservedStorageStatus" => Action::Reserve(None),
        "disk:setReservedStorage" => Action::Reserve(Some(
            p["enable"].as_bool().ok_or("Estado da reserva inválido.")?,
        )),
        "run-sata-optimization" => Action::Ssd,
        "disk:defrag" => Action::Optimize(drive()?),
        "system:repair" => match p["tool"].as_str() {
            Some("chkdsk") => Action::Scan(drive()?),
            Some("defrag") => Action::Optimize(drive()?),
            _ => return Err("Ferramenta indisponível.".into()),
        },
        _ => return Err("Operação inválida.".into()),
    })
}
#[cfg(any(windows, test))]
fn reserve_state(output: &str) -> Option<bool> {
    output.lines().find_map(|line| {
        let line = line.trim().trim_end_matches('.').to_ascii_lowercase();
        let rest = line.strip_prefix("reserved storage")?;
        let rest = rest.strip_prefix(" state").unwrap_or(rest).trim_start();
        match rest
            .strip_prefix(':')
            .or_else(|| rest.strip_prefix("is "))?
            .trim()
        {
            "enabled" => Some(true),
            "disabled" => Some(false),
            _ => None,
        }
    })
}
#[cfg(any(windows, test))]
fn volume(c: char, label: &str, total: u64, free: u64, system: char) -> Volume {
    let gib = |bytes: u64| (bytes as f64 * 10.0 / 1073741824.).round_ties_even() / 10.;
    Volume {
        id: format!("{c}:"),
        label: label.to_owned(),
        size: gib(total),
        free: gib(free),
        system: c == system,
    }
}
#[cfg(any(windows, test))]
#[derive(serde::Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Physical {
    unique_id: Option<String>,
    media_type: Option<u16>,
    bus_type: Option<u16>,
}
#[cfg(any(windows, test))]
fn eligible(id: &str, devices: &[Physical]) -> bool {
    if id.trim().is_empty() {
        return false;
    }
    let mut matched = devices.iter().filter(|p| {
        p.unique_id
            .as_deref()
            .is_some_and(|s| s.trim().eq_ignore_ascii_case(id.trim()))
    });
    matched.next().is_some_and(|p| {
        p.media_type == Some(4) && matches!(p.bus_type, Some(8 | 10 | 11 | 16 | 17))
    }) && matched.next().is_none()
}
pub fn request(
    auth: &crate::auth::Auth,
    dir: &Path,
    channel: &str,
    p: Value,
) -> Result<Response, String> {
    let action = parse(channel, &p)?;
    auth.check("disk.basic_health")?;
    if action == Action::Ssd {
        auth.check("disk.advanced_maintenance")?
    }
    #[cfg(windows)]
    {
        if action == Action::List {
            return native::list().map(Response::Volumes);
        }
        native::run(dir, action).map(Response::Result)
    }
    #[cfg(not(windows))]
    {
        let _ = dir;
        Err("Requer Windows.".into())
    }
}

#[cfg(any(windows, test))]
#[derive(serde::Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Disk {
    number: u32,
    unique_id: Option<String>,
}
#[cfg(any(windows, test))]
#[derive(serde::Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Partition {
    disk_number: u32,
    drive_letter: Option<String>,
}
#[cfg(any(windows, test))]
fn targets(
    physical: &[Physical],
    disks: &[Disk],
    partitions: Vec<Partition>,
) -> std::collections::BTreeSet<char> {
    let mut result = std::collections::BTreeSet::new();
    for p in partitions {
        let Some(c) = p
            .drive_letter
            .and_then(|v| if v.len() == 1 { v.chars().next() } else { None })
            .filter(char::is_ascii_alphabetic)
        else {
            continue;
        };
        let c = c.to_ascii_uppercase();
        if disks.iter().any(|d| {
            d.number == p.disk_number
                && d.unique_id
                    .as_deref()
                    .is_some_and(|id| eligible(id, physical))
        }) {
            result.insert(c);
        }
    }
    result
}
