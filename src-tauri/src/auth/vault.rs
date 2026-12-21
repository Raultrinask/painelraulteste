use std::path::Path;
#[cfg(windows)]
fn protect(input: &[u8], encrypt: bool) -> Result<Vec<u8>, String> {
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::{Foundation::LocalFree, Security::Cryptography::*};
    let source = CRYPT_INTEGER_BLOB {
        cbData: input.len().try_into().map_err(|_| "Sessão inválida.")?,
        pbData: input.as_ptr() as *mut u8,
    };
    let mut out = CRYPT_INTEGER_BLOB::default();
    // DPAPI no escopo do usuário, sem diálogo e sem chave entregue ao React.
    unsafe {
        let ok = if encrypt {
            CryptProtectData(
                &source,
                null(),
                null(),
                null(),
                null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out,
            )
        } else {
            CryptUnprotectData(
                &source,
                null_mut(),
                null(),
                null(),
                null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out,
            )
        };
        if ok == 0 || out.pbData.is_null() {
            return Err("O Windows não conseguiu proteger ou ler a sessão.".into());
        }
        let bytes = std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec();
        LocalFree(out.pbData.cast());
        Ok(bytes)
    }
}
#[cfg(windows)]
pub fn save(dir: &Path, origin: &str, token: &str) -> Result<(), String> {
    use std::io::Write;
    let data = protect(
        &serde_json::to_vec(&(origin, token)).map_err(|_| "Sessão inválida.")?,
        true,
    )?;
    let tmp = dir.join(uuid::Uuid::new_v4().to_string());
    let write = || -> std::io::Result<()> {
        std::fs::create_dir_all(dir)?;
        let mut f = std::fs::File::create_new(&tmp)?;
        f.write_all(&data)?;
        f.sync_all()?;
        drop(f);
        std::fs::rename(&tmp, dir.join("session.dpapi"))
    };
    write().map_err(|_| {
        let _ = std::fs::remove_file(tmp);
        "Falha ao guardar sessão.".into()
    })
}
#[cfg(windows)]
pub fn load(dir: &Path, origin: &str) -> Option<String> {
    let bytes = std::fs::read(dir.join("session.dpapi")).ok()?;
    let (saved, token): (String, String) =
        serde_json::from_slice(&protect(&bytes, false).ok()?).ok()?;
    (saved == origin).then_some(token)
}
#[cfg(not(windows))]
pub fn save(_: &Path, _: &str, _: &str) -> Result<(), String> {
    Ok(())
}
#[cfg(not(windows))]
pub fn load(_: &Path, _: &str) -> Option<String> {
    None
}
pub fn clear(dir: &Path) -> Result<(), String> {
    match std::fs::remove_file(dir.join("session.dpapi")) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => {
            Err("Falha ao remover a sessão local.".into())
        }
        _ => Ok(()),
    }
}
