#[cfg(any(windows, test))]
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
#[cfg(any(windows, test))]
use std::collections::BTreeMap;
use std::path::Path;

#[cfg(windows)]
mod native;
#[cfg(windows)]
mod startup;
#[cfg(windows)]
mod system;

const GIB: u64 = 1 << 30;
fn pressure(total: u64, available: u64) -> &'static str {
    if total == 0 || available > total {
        return "unknown";
    }
    let gb = available as f64 / GIB as f64;
    let ratio = available as f64 / total as f64;
    if gb < 0.75 || (ratio < 0.08 && gb < 3.) {
        "high"
    } else if gb < 1.5 || (ratio < 0.18 && gb < 5.) {
        "moderate"
    } else {
        "normal"
    }
}

#[cfg(any(windows, test))]
fn label(key: &str) -> Option<&'static str> {
    Some(match key {
        "widgets" => "Widgets do Windows",
        "phoneexperiencehost" => "Vincular ao Celular",
        "gamebar" => "Xbox Game Bar",
        "msteams" | "ms-teams" => "Microsoft Teams",
        "teams" => "Microsoft Teams clássico",
        "msedge" => "Microsoft Edge",
        "chrome" => "Google Chrome",
        "firefox" => "Firefox",
        "brave" => "Brave",
        "opera" => "Opera",
        "discord" => "Discord",
        "spotify" => "Spotify",
        "steamwebhelper" => "Interface do Steam",
        "epicgameslauncher" => "Epic Games",
        "slack" => "Slack",
        "ccxprocess" => "Adobe Creative Cloud",
        "onedrive" => "OneDrive",
        _ => return None,
    })
}

#[cfg(any(windows, test))]
#[derive(Serialize, Deserialize, Clone, PartialEq, Debug)]
struct Saved {
    pid: u32,
    key: String,
    started: u64,
    original: u32,
}
#[cfg(any(windows, test))]
#[derive(Clone)]
struct Row {
    pid: u32,
    name: String,
    bytes: u64,
    started: u64,
}
#[cfg(any(windows, test))]
#[derive(Default)]
struct Group {
    name: String,
    count: usize,
    bytes: u64,
    managed: usize,
}
#[cfg(any(windows, test))]
fn group(rows: &[Row], saved: &[Saved]) -> Vec<(String, Group)> {
    let mut all = BTreeMap::<String, Group>::new();
    for row in rows {
        let key = row.name.to_lowercase();
        if row.bytes == 0 || key == "tasklist" {
            continue;
        }
        let item = all.entry(key.clone()).or_default();
        if item.count == 0 {
            item.name = row.name.clone()
        }
        item.count += 1;
        item.bytes += row.bytes;
        if saved
            .iter()
            .any(|s| s.pid == row.pid && s.started == row.started && s.key == key)
        {
            item.managed += 1
        }
    }
    let mut result: Vec<_> = all.into_iter().collect();
    result.sort_by_key(|(_, g)| std::cmp::Reverse(g.bytes));
    result
}
#[cfg(any(windows, test))]
fn snapshot(rows: &[Row], saved: &[Saved]) -> Value {
    let groups = group(rows, saved);
    let apps = groups
        .iter()
        .take(10)
        .map(|(_, g)| json!({"name":g.name,"count":g.count,"bytes":g.bytes}))
        .collect::<Vec<_>>();
    let candidates=groups.iter().filter_map(|(key,g)|{
 let name=label(key)?;
 Some(json!({"key":key,"label":name,"bytes":g.bytes,"count":g.count,"managed":g.managed,"boosted":0}))
 }).collect::<Vec<_>>();
    json!({"ok":true,"apps":apps,"candidates":candidates,"managed":groups.iter().map(|(_,g)|g.managed).sum::<usize>()})
}

#[cfg(any(windows, test))]
fn target(current: u32, saved: Option<u32>, undo: bool, foreground: bool) -> Option<u32> {
    match (undo, current, saved, foreground) {
        (false, 4 | 5, None, false) => Some(3),
        (true, 3, Some(old @ (4 | 5)), _) => Some(old),
        _ => None,
    }
}
#[cfg(any(windows, test))]
fn xmp(current: u32, nominal: u32) -> Value {
    if current == 0 || nominal == 0 {
        return json!({"ok":false,"error":"Frequência indisponível."});
    }
    json!({"ok":true,"currentSpeed":current,"nominalSpeed":nominal,"xmpActive":current>=nominal && (current>nominal || current>=2933)})
}
#[cfg(any(windows, test))]
fn selection(p: &Value) -> Result<(bool, Vec<String>), String> {
    let undo = match p["action"].as_str() {
        Some("apply") => false,
        Some("undo") => true,
        _ => return Err("Ação inválida.".into()),
    };
    let keys: Vec<String> =
        serde_json::from_value(p["keys"].clone()).map_err(|_| "Seleção inválida.")?;
    if keys.is_empty() || keys.iter().any(|k| label(k).is_none()) {
        return Err("Selecione aplicativos disponíveis.".into());
    }
    Ok((undo, keys))
}

pub fn request(dir: &Path, channel: &str, payload: Value) -> Result<Value, String> {
    #[cfg(windows)]
    {
        native::dispatch(dir, channel, payload)
    }
    #[cfg(not(windows))]
    {
        let _ = (dir, payload);
        if channel == "memory:usage" {
            let mut s = sysinfo::System::new();
            s.refresh_memory();
            let (total, available) = (s.total_memory(), s.available_memory());
            return Ok(
                json!({"total":total,"available":available,"panelBytes":null,"pressure":pressure(total,available)}),
            );
        }
        Err("Esta função requer Windows.".into())
    }
}

#[cfg(test)]
mod tests;

#[cfg(any(windows, test))]
const DISABLED: [u8; 12] = [3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
#[cfg(any(windows, test))]
fn enabled(state: &Option<[u8; 12]>) -> bool {
    state.is_none() || *state == Some([2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
}
#[cfg(any(windows, test))]
fn startup_name(name: &str) -> Option<&'static str> {
    Some(match name.to_ascii_lowercase().as_str() {
        "eadm" | "eadesktop" | "ea app" => "EA App",
        "discord" => "Discord",
        "whatsapp" => "WhatsApp",
        n if n.starts_with("googlechromeautolaunch_") => "Google Chrome",
        n if n.starts_with("microsoftedgeautolaunch_") => "Microsoft Edge",
        n if n == "brave" || n.starts_with("braveautolaunch_") => "Brave Browser",
        "steam" => "Steam",
        "epicgameslauncher" => "Epic Games Launcher",
        "spotify" | "spotify web helper" => "Spotify",
        "riotclient" => "Riot Client",
        "robloxplayerbeta" => "Roblox",
        "battle.net" => "Battle.net",
        "telegram" | "telegram desktop" => "Telegram Desktop",
        "uplay" | "ubisoftconnect" => "Ubisoft Connect",
        _ => return None,
    })
}

#[cfg(windows)]
pub(crate) use {native::save, system::external};
