use super::*;
use uuid::Uuid;
use windows_sys::{core::w, Win32::UI::Controls::Dialogs::*};
use wmi::{COMLibrary, WMIConnection};
static CHOICE: Mutex<Option<(String, String)>> = Mutex::new(None);
thread_local! {static COM:Option<COMLibrary>=COMLibrary::new().ok();}
#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Controller {
    name: Option<String>,
    driver_version: Option<String>,
    current_horizontal_resolution: Option<u32>,
    current_vertical_resolution: Option<u32>,
    current_refresh_rate: Option<u32>,
}
fn info() -> Reply {
    let db = COM
        .with(|c| WMIConnection::new((*c)?).ok())
        .ok_or("WMI indisponível.")?;
    let rows:Vec<Controller>=db.raw_query("SELECT Name,DriverVersion,CurrentHorizontalResolution,CurrentVerticalResolution,CurrentRefreshRate FROM Win32_VideoController").map_err(|_|"Falha ao consultar GPU.")?;
    let adapters=rows.into_iter().map(|a|json!({"name":a.name,"driver":a.driver_version,"width":a.current_horizontal_resolution,"height":a.current_vertical_resolution,"hz":a.current_refresh_rate})).collect::<Vec<_>>();
    let hags = RegKey::predef(HKEY_LOCAL_MACHINE)
        .open_subkey(r"SYSTEM\CurrentControlSet\Control\GraphicsDrivers")
        .and_then(|k| k.get_value::<u32, _>("HwSchMode"))
        .ok();
    Ok(json!({"ok":true,"adapters":adapters,"hags":hags}))
}
fn pick() -> Result<Option<String>, String> {
    let mut file = vec![0u16; 32768];
    let mut dialog = OPENFILENAMEW {
        lStructSize: size_of::<OPENFILENAMEW>() as u32,
        lpstrFile: file.as_mut_ptr(),
        nMaxFile: file.len() as u32,
        lpstrTitle: w!("Escolha o executável do jogo"),
        lpstrFilter: w!("Executáveis\0*.exe\0"),
        Flags: OFN_FILEMUSTEXIST | OFN_PATHMUSTEXIST | OFN_NOCHANGEDIR | OFN_EXPLORER,
        ..Default::default()
    };
    if unsafe { GetOpenFileNameW(&mut dialog) } == 0 {
        return if unsafe { CommDlgExtendedError() } == 0 {
            Ok(None)
        } else {
            Err("Falha ao escolher arquivo.".into())
        };
    }
    let n = file.iter().position(|&c| c == 0).ok_or("Nome inválido.")?;
    Ok(Some(
        String::from_utf16(&file[..n]).map_err(|_| "Nome inválido.")?,
    ))
}
pub(super) fn request(channel: &str, p: &Value) -> Reply {
    if channel == "gpu:info" {
        return info();
    }
    if channel == "gpu:open-settings" {
        return crate::memory::external(match p.as_str() {
            Some("display") => "ms-settings:display-advanced",
            Some("graphics") => "ms-settings:display-advancedgraphics",
            Some("defaults") => "ms-settings:display-advancedgraphics-default",
            _ => return Err("Destino inválido.".into()),
        });
    }
    let mut slot = CHOICE.try_lock().map_err(|_| "Seleção em andamento.")?;
    let selecting = channel == "gpu:select-game";
    let (id, file) = if selecting {
        let Some(file) = pick()? else {
            return Ok(json!({"canceled":true}));
        };
        (Uuid::new_v4().to_string(), file)
    } else if channel == "gpu:preference" {
        slot.clone()
            .filter(|(id, _)| p["id"] == *id)
            .ok_or("Selecione o jogo novamente.")?
    } else {
        return Err("Operação inválida.".into());
    };
    let path = Path::new(&file);
    if !path.is_absolute()
        || !path.is_file()
        || !path
            .extension()
            .is_some_and(|e| e.eq_ignore_ascii_case("exe"))
    {
        return Err("Escolha um executável válido.".into());
    }
    let rule = Rule {
        path: r"HKCU:\Software\Microsoft\DirectX\UserGpuPreferences".into(),
        name: file.clone(),
        value: json!(""),
        default: Value::Null,
    };
    let key = "GpuPreference";
    let current = Windows.read(&rule)?;
    if !selecting {
        let target = match p["mode"].as_str() {
            Some("performance") => Some("2"),
            Some("saving") => Some("1"),
            Some("system") => None,
            _ => return Err("Preferência inválida.".into()),
        };
        let next = merge(current.as_str().unwrap_or_default(), key, target);
        if current != next {
            if Windows.read(&rule)? != current {
                return Err("A preferência mudou. Atualize a leitura.".into());
            }
            Windows.write(&rule, &next)?;
            if Windows.read(&rule)? != next {
                return Err("Preferência não confirmada.".into());
            }
        }
    }
    let actual = Windows.read(&rule)?;
    let mode = match setting(actual.as_str().unwrap_or_default(), key) {
        Some("1") => "saving",
        Some("2") => "performance",
        _ => "system",
    };
    let result = json!({"ok":true,"id":id,"name":path.file_name().unwrap_or_default().to_string_lossy(),"preference":mode});
    *slot = Some((id, file));
    Ok(result)
}
