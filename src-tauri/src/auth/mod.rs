mod policy;
mod vault;
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use policy::Rights;
use ring::{
    digest,
    rand::{SecureRandom, SystemRandom},
};
use serde_json::{json, Value};
use std::{
    io::Read,
    path::Path,
    sync::{LazyLock, Mutex},
    time::{Duration, Instant},
};
use url::Url;
type Reply = Result<Value, String>;
pub const AUTOMATIC: &str = "memory.advanced_tuning";
fn now() -> i64 {
    time::OffsetDateTime::now_utc().unix_timestamp()
}
fn origin(value: &str) -> Result<Url, String> {
    let u = Url::parse(value).map_err(|_| "Endereço do portal inválido.")?;
    if !(u.scheme() == "https"
        || (u.scheme() == "http"
            && matches!(u.host_str(), Some("127.0.0.1" | "localhost" | "[::1]"))))
        || !u.username().is_empty()
        || u.password().is_some()
        || u.path() != "/"
        || u.query().is_some()
        || u.fragment().is_some()
    {
        return Err("Configure uma origem HTTPS ou local para o portal.".into());
    }
    Ok(u)
}
fn endpoints(
    api: Option<&str>,
    portal: Option<&str>,
    dev: bool,
) -> Result<Option<(Url, Url)>, String> {
    let fallback = if dev {
        Some("http://127.0.0.1:3001")
    } else {
        None
    };
    let Some(base) = api.or(portal).or(fallback) else {
        return Ok(None);
    };
    let api = origin(base)?;
    let site = origin(portal.unwrap_or(base))?;
    if !dev
        && [&api, &site].iter().any(|u| {
            u.scheme() != "https"
                || matches!(u.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"))
        })
    {
        return Err("O instalador requer endereços HTTPS públicos.".into());
    }
    Ok(Some((api, site)))
}
fn configured() -> Result<Option<(Url, Url)>, String> {
    endpoints(
        option_env!("RAUL_API_URL").or(option_env!("RAUL_PORTAL_API")),
        option_env!("RAUL_PORTAL_URL"),
        cfg!(debug_assertions),
    )
}
fn api() -> Result<Url, String> {
    configured()?
        .map(|(base, _)| base)
        .ok_or("Esta edição funciona somente no modo local.".into())
}
static HTTP: LazyLock<ureq::Agent> = LazyLock::new(|| {
    ureq::AgentBuilder::new()
        .redirects(0)
        .timeout(Duration::from_secs(8))
        .build()
});
fn post(base: &Url, route: &str, body: Value, token: Option<&str>) -> Result<(u16, Value), String> {
    let endpoint = base.join(route).map_err(|_| "Rota inválida.")?;
    let mut req = HTTP
        .post(endpoint.as_str())
        .set("Content-Type", "application/json");
    if let Some(t) = token {
        req = req.set("Authorization", &format!("Bearer {t}"))
    }
    let res = match req.send_string(&body.to_string()) {
        Ok(r) | Err(ureq::Error::Status(_, r)) => r,
        Err(_) => return Err("Servidor indisponível. Confira a conexão com o portal.".into()),
    };
    let status = res.status();
    if status != 200 {
        return Ok((status, Value::Null));
    }
    let data = serde_json::from_reader(res.into_reader().take(1024 * 1024))
        .map_err(|_| "Resposta inválida do portal.")?;
    Ok((status, data))
}
fn random() -> Result<String, String> {
    let mut b = [0; 32];
    SystemRandom::new()
        .fill(&mut b)
        .map_err(|_| "Falha ao iniciar o login.")?;
    Ok(URL_SAFE_NO_PAD.encode(b))
}
#[cfg(windows)]
fn open(url: &Url) -> Result<(), String> {
    use std::ptr::{null, null_mut};
    use windows_sys::{
        core::w,
        Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL},
    };
    let uri: Vec<u16> = url.as_str().encode_utf16().chain([0]).collect();
    if unsafe {
        ShellExecuteW(
            null_mut(),
            w!("open"),
            uri.as_ptr(),
            null(),
            null(),
            SW_SHOWNORMAL,
        )
    } as isize
        <= 32
    {
        return Err("Não foi possível abrir o navegador.".into());
    }
    Ok(())
}
#[cfg(not(windows))]
fn open(_: &Url) -> Result<(), String> {
    Err("O login da prévia requer Windows.".into())
}

#[derive(Default)]
struct State {
    generation: u64,
    token: Option<String>,
    id: String,
    name: String,
    rights: Rights,
    guest: bool,
    offline: bool,
}
impl State {
    fn reset(&mut self) {
        *self = Self {
            generation: self.generation.wrapping_add(1),
            ..Default::default()
        }
    }
    fn view(&self) -> Value {
        let vip = self.rights.allows(AUTOMATIC, now()) && !self.offline;
        json!({"authenticated":self.guest||self.token.is_some(),"guest":self.guest,"name":self.name,"vip":vip,"automatic":vip,"community":self.rights.allows("community.memory_ram",now()),"offline":self.offline})
    }
    fn accept(&mut self, data: &Value, token: String) -> Result<(), String> {
        let id = data["user"]["id"]
            .as_str()
            .filter(|id| !id.is_empty())
            .ok_or("Conta inválida.")?;
        if !self.id.is_empty() && self.id != id {
            return Err("A conta mudou. Entre novamente.".into());
        }
        self.id = id.to_owned();
        self.name = data["user"]["username"]
            .as_str()
            .unwrap_or("Usuário")
            .to_owned();
        self.rights = policy::verify(&data["signedEntitlements"], id, now()).unwrap_or_default();
        self.token = Some(token);
        self.guest = false;
        self.offline = false;
        Ok(())
    }
}

#[derive(Default)]
pub struct Auth {
    poll_now: std::sync::atomic::AtomicBool,
    state: Mutex<State>,
    refreshing: Mutex<()>,
}
impl Auth {
    fn lock(&self) -> Result<std::sync::MutexGuard<'_, State>, String> {
        self.state.lock().map_err(|_| "Sessão indisponível.".into())
    }
    fn current(&self, generation: u64) -> Result<std::sync::MutexGuard<'_, State>, String> {
        let s = self.lock()?;
        if s.generation != generation {
            return Err("Operação cancelada.".into());
        }
        Ok(s)
    }
    fn login(&self, dir: &Path) -> Reply {
        let (base, mut site) =
            configured()?.ok_or("Esta edição funciona somente no modo local.")?;
        let generation = {
            let mut s = self.lock()?;
            s.reset();
            vault::clear(dir)?;
            s.generation
        };
        let state = random()?;
        let verifier = random()?;
        let challenge =
            URL_SAFE_NO_PAD.encode(digest::digest(&digest::SHA256, verifier.as_bytes()));
        let (status, d) = post(
            &base,
            "/api/auth/device-code",
            json!({"state":state,"deviceName":"Raul Desktop","codeChallenge":challenge}),
            None,
        )?;
        if status != 200 || d["ok"] != true {
            return Err("Não foi possível iniciar o login.".into());
        }
        let code = d["code"]
            .as_str()
            .filter(|v| !v.is_empty() && v.len() <= 256)
            .ok_or("Código inválido.")?;
        site.set_path("/auth/desktop-authorize");
        site.query_pairs_mut()
            .append_pair("code", code)
            .append_pair("state", &state)
            .append_pair("code_challenge", &challenge)
            .append_pair("code_challenge_method", "S256");
        {
            let _s = self.current(generation)?;
            open(&site)?;
        }
        let deadline = Instant::now() + Duration::from_secs(300);
        let mut delay = 3;
        while Instant::now() < deadline {
            for _ in 0..delay * 5 {
                std::thread::sleep(Duration::from_millis(200));
                drop(self.current(generation)?);
                if delay == 3
                    && self
                        .poll_now
                        .swap(false, std::sync::atomic::Ordering::Relaxed)
                {
                    break;
                }
            }
            if Instant::now() >= deadline {
                break;
            }
            let Ok((status, d)) = post(
                &base,
                "/api/auth/device-poll",
                json!({"code":code,"state":state,"code_verifier":verifier}),
                None,
            ) else {
                continue;
            };
            if status == 429 {
                delay = (delay * 2).min(30);
                continue;
            }
            delay = 3;
            if status != 200 || d["ok"] != true {
                return Err("Autorização recusada.".into());
            }
            match d["status"].as_str() {
                Some("PENDING") => continue,
                Some("AUTHORIZED") => {
                    let token = d["sessionToken"]
                        .as_str()
                        .filter(|t| !t.is_empty())
                        .ok_or("Sessão ausente.")?;
                    let mut s = self.current(generation)?;
                    if Instant::now() >= deadline {
                        break;
                    }
                    s.accept(&d, token.to_owned())?;
                    if let Err(err) = vault::save(dir, base.as_str(), token) {
                        s.reset();
                        return Err(err);
                    }
                    return Ok(s.view());
                }
                _ => return Err("Código expirado ou inválido. Entre novamente.".into()),
            }
        }
        Err("Tempo de login esgotado.".into())
    }
    fn refresh(&self, dir: &Path, restore: bool) -> Reply {
        let _guard = self
            .refreshing
            .lock()
            .map_err(|_| "Falha ao atualizar permissões.")?;
        let base = api()?;
        let (generation, token) = {
            let s = self.lock()?;
            if s.guest {
                return Ok(s.view());
            }
            let Some(token) = s.token.clone().or_else(|| {
                if restore {
                    vault::load(dir, base.as_str())
                } else {
                    None
                }
            }) else {
                return Ok(s.view());
            };
            (s.generation, token)
        };
        let result = post(&base, "/api/auth/verify-session", json!({}), Some(&token));
        self.apply_refresh(dir, generation, token, result)
    }
    fn apply_refresh(
        &self,
        dir: &Path,
        generation: u64,
        token: String,
        result: Result<(u16, Value), String>,
    ) -> Reply {
        let mut s = self.current(generation)?;
        s.rights = Rights::default();
        match result {
            Ok((200, d)) if d["ok"] == true && d["valid"] == true => {
                if let Err(e) = s.accept(&d, token) {
                    s.reset();
                    vault::clear(dir)?;
                    return Err(e);
                }
            }
            Ok((200, d)) if d["valid"] == false => {
                s.reset();
                vault::clear(dir)?
            }
            Ok((401 | 403, _)) => {
                s.reset();
                vault::clear(dir)?
            }
            _ => {
                s.offline = true;
            }
        }
        Ok(s.view())
    }
    fn local_session(&self) -> Reply {
        // Sem portal, o instalador abre o painel básico sem acessar o cofre do usuário.
        let mut s = self.lock()?;
        s.reset();
        s.guest = true;
        s.name = "Convidado Local".into();
        let mut view = s.view();
        view["localOnly"] = json!(true);
        Ok(view)
    }
    pub fn command(&self, dir: &Path, action: &str) -> Reply {
        match action {
            "login" => self.login(dir),
            "sync" => {
                self.poll_now
                    .store(true, std::sync::atomic::Ordering::Relaxed);
                Ok(self.lock()?.view())
            }
            "restore" | "refresh" if configured()?.is_none() => self.local_session(),
            "restore" | "refresh" => self.refresh(dir, action == "restore"),
            "guest" | "logout" | "cancel" => {
                let (old, view) = {
                    let mut s = self.lock()?;
                    let token = s.token.take();
                    s.reset();
                    vault::clear(dir)?;
                    if action == "guest" {
                        s.guest = true;
                        s.name = "Convidado Local".into()
                    }
                    (token, s.view())
                };
                if let Some(t) = old {
                    let _ = post(&api()?, "/api/auth/logout", json!({}), Some(&t));
                }
                Ok(view)
            }
            _ => Err("Ação de sessão inválida.".into()),
        }
    }
    pub fn check(&self, key: &str) -> Result<(), String> {
        let s = self.lock()?;
        if (s.guest || s.token.is_some()) && s.rights.allows(key, now()) {
            Ok(())
        } else {
            Err("Acesso indisponível para esta sessão.".into())
        }
    }
    pub fn automatic(&self, dir: &Path, run: impl FnOnce() -> Reply) -> Reply {
        let generation = {
            let s = self.lock()?;
            if s.token.is_none() || !s.rights.allows(AUTOMATIC, now()) {
                return Err("Automação sem autorização.".into());
            }
            s.generation
        };
        self.refresh(dir, false)?;
        self.after_refresh(generation, run)
    }
    fn after_refresh(&self, generation: u64, run: impl FnOnce() -> Reply) -> Reply {
        let s = self.current(generation)?;
        if s.token.is_none() || s.offline || !s.rights.allows(AUTOMATIC, now()) {
            return Err("Automação suspensa. Verifique a sessão e o plano.".into());
        }
        run()
    }
}
#[cfg(test)]
mod tests;
