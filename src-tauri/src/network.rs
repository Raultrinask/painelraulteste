// Mesmo contrato de dados do monitor React. Nenhum endereço vem da janela.
use serde::{Deserialize, Serialize};
use std::{
    fs, io,
    net::Ipv4Addr,
    path::Path,
    sync::LazyLock,
    time::{Instant, SystemTime, UNIX_EPOCH},
};
use uuid::Uuid;

#[cfg(windows)]
mod windows;

#[derive(Deserialize)]
struct Game {
    id: String,
    regions: Vec<Region>,
}
#[derive(Deserialize)]
struct Region {
    id: String,
    host: String,
}
static GAMES: LazyLock<Vec<Game>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../src/electron/handlers/gameTargets.json"))
        .expect("catálogo de jogos inválido")
});
fn game(id: &str) -> Result<&'static Game, String> {
    GAMES
        .iter()
        .find(|g| g.id == id)
        .ok_or_else(|| "Jogo inválido.".into())
}
fn target(id: &str, region: &str) -> Result<&'static str, String> {
    game(id)?
        .regions
        .iter()
        .find(|r| r.id == region)
        .map(|r| r.host.as_str())
        .ok_or_else(|| "Região inválida.".into())
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct Metrics {
    pub n: usize,
    pub attempts: usize,
    pub last: Option<f64>,
    pub median: Option<f64>,
    pub p95: Option<f64>,
    pub jitter: Option<f64>,
    pub loss: Option<f64>,
}
fn round(n: f64) -> f64 {
    (n * 10.).round() / 10.
}
fn metrics(series: &[Option<f64>]) -> Metrics {
    let mut sorted: Vec<_> = series.iter().flatten().copied().collect();
    sorted.sort_unstable_by(f64::total_cmp);
    let n = sorted.len();
    let mut count = 0;
    let mut sum = 0.;
    for pair in series.windows(2) {
        if let [Some(a), Some(b)] = pair {
            count += 1;
            sum += (a - b).abs();
        }
    }
    Metrics {
        n,
        attempts: series.len(),
        last: series.last().copied().flatten(),
        median: (n > 0).then(|| round((sorted[(n - 1) / 2] + sorted[n / 2]) / 2.)),
        p95: (n > 0).then(|| sorted[(n * 95).div_ceil(100) - 1]),
        jitter: (count > 0).then(|| round(sum / count as f64)),
        loss: (n > 0).then(|| round(100. * (1. - n as f64 / series.len() as f64))),
    }
}

#[derive(Clone, Copy)]
pub struct Row {
    pub ping: Option<f64>,
    pub gateway: Option<f64>,
    pub mbps: Option<f64>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    pub remote: Metrics,
    pub local: Metrics,
    pub local_alert: bool,
    pub congestion: bool,
    pub mbps: Option<f64>,
    pub medium: String,
    pub at: u64,
}

pub fn summarize(rows: &[Row], has_gateway: bool, medium: &str, at: u64) -> Summary {
    let series: Vec<_> = rows.iter().map(|r| r.ping).collect();
    let remote = metrics(&series);
    let local = if has_gateway {
        metrics(&rows.iter().map(|r| r.gateway).collect::<Vec<_>>())
    } else {
        metrics(&[])
    };
    let local_alert = local.attempts >= 6
        && local.n >= 3
        && (local.loss.unwrap_or_default() >= 15. || local.jitter.unwrap_or_default() >= 10.);
    let split = rows.len().saturating_sub(3);
    let normal = metrics(&series[..split]);
    let load = metrics(&rows[..split].iter().map(|r| r.mbps).collect::<Vec<_>>());
    let congestion = normal.n >= 6
        && load.n >= 5
        && rows[split..].iter().all(|r| {
            let base = normal.median.unwrap_or_default();
            r.ping.is_some_and(|p| p >= base + 20. && p >= base * 1.5)
                && r.mbps
                    .is_some_and(|t| t >= 2f64.max(2. * load.median.unwrap_or_default()))
        });
    Summary {
        remote,
        local,
        local_alert,
        congestion,
        medium: medium.into(),
        at,
        mbps: rows.last().and_then(|r| r.mbps),
    }
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    id: String,
    at: u64,
    region_id: String,
    #[serde(flatten)]
    pub metrics: Metrics,
}
#[derive(Serialize)]
pub struct Report {
    pub summary: Summary,
    pub series: Vec<Option<f64>>,
    pub history: Option<Vec<Entry>>,
    pub warning: Option<String>,
}
pub fn history(dir: &Path, id: &str) -> Result<Vec<Entry>, String> {
    game(id)?;
    let error = "Histórico local indisponível.";
    match fs::read(dir.join(format!("{id}.json"))) {
        Ok(bytes) => {
            let mut entries: Vec<Entry> = serde_json::from_slice(&bytes).map_err(|_| error)?;
            entries.retain(|e| {
                target(id, &e.region_id).is_ok()
                    && e.metrics.attempts <= 30
                    && e.metrics.n <= e.metrics.attempts
            });
            entries.truncate(10);
            Ok(entries)
        }
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(vec![]),
        Err(_) => Err(error.into()),
    }
}
fn store(dir: &Path, game_id: &str, item: Entry) -> Result<Vec<Entry>, String> {
    let mut rows = history(dir, game_id)?;
    rows.retain(|r| r.id != item.id);
    rows.insert(0, item);
    rows.truncate(10);
    let write = || -> io::Result<()> {
        fs::create_dir_all(dir)?;
        let tmp = dir.join(format!("{game_id}.{}.tmp", Uuid::new_v4()));
        fs::write(&tmp, serde_json::to_vec(&rows)?)
            .and_then(|_| fs::rename(&tmp, dir.join(format!("{game_id}.json"))))
            .inspect_err(|_| {
                let _ = fs::remove_file(tmp);
            })
    };
    write().map_err(|_| "Falha ao salvar o histórico.")?;
    Ok(rows)
}

#[derive(Clone, Copy, PartialEq, Eq)]
struct Route {
    ip: Ipv4Addr,
    interface: u32,
    gateway: Option<Ipv4Addr>,
}
struct Probe {
    route: Route,
    medium: &'static str,
    ping: Option<f64>,
    gateway: Option<f64>,
    bytes: Option<[u64; 2]>,
}

#[derive(Default)]
pub struct Network {
    last: Option<Instant>,
    key: String,
    id: String,
    rows: Vec<Row>,
    previous: Option<(Instant, Route, Option<[u64; 2]>)>,
    #[cfg(windows)]
    cache: windows::Resolver,
}
impl Network {
    pub fn sample(
        &mut self,
        dir: &Path,
        game_id: &str,
        region: &str,
        session: &str,
    ) -> Result<Option<Report>, String> {
        let host = target(game_id, region)?;
        if session.is_empty()
            || session.len() > 64
            || !session
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
        {
            return Err("Sessão inválida.".into());
        }
        let now = Instant::now();
        if self
            .last
            .is_some_and(|t| now.duration_since(t).as_millis() < 1200)
        {
            return Ok(None);
        }
        self.last = Some(now);
        #[cfg(windows)]
        let (p, measured_at) = windows::probe(host, &mut self.cache)?;
        #[cfg(not(windows))]
        let (p, measured_at) = unsupported(host)?;
        Ok(Some(self.record(
            dir,
            game_id,
            region,
            session,
            p,
            measured_at,
        )))
    }

    fn record(
        &mut self,
        dir: &Path,
        game_id: &str,
        region: &str,
        session: &str,
        p: Probe,
        now: Instant,
    ) -> Report {
        let key = format!("{game_id}/{region}/{session}");
        let at = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as u64;
        let mut mbps = None;
        if self.key != key
            || self.previous.is_none_or(|(t, route, _)| {
                route != p.route || now.duration_since(t).as_millis() > 12000
            })
        {
            self.key = key;
            self.rows.clear();
            self.id = Uuid::new_v4().to_string();
        } else if let (Some((t, _, Some([a, b]))), Some([x, y])) = (self.previous, p.bytes) {
            let seconds = now.duration_since(t).as_secs_f64();
            if seconds > 0. && x >= a && y >= b {
                mbps = Some(round(
                    ((x - a) as f64 + (y - b) as f64) * 8. / seconds / 1e6,
                ))
            }
        }
        self.previous = Some((now, p.route, p.bytes));
        if self.rows.len() == 30 {
            self.rows.remove(0);
        }
        self.rows.push(Row {
            ping: p.ping,
            gateway: p.gateway,
            mbps,
        });
        let summary = summarize(&self.rows, p.route.gateway.is_some(), p.medium, at);
        let mut report = Report {
            summary,
            series: self.rows.iter().map(|r| r.ping).collect(),
            history: None,
            warning: None,
        };
        if self.rows.len() >= 3 {
            let item = Entry {
                id: self.id.clone(),
                at,
                region_id: region.into(),
                metrics: report.summary.remote.clone(),
            };
            match store(dir, game_id, item) {
                Ok(rows) => report.history = Some(rows),
                Err(_) => {
                    report.warning =
                        Some("Sem acesso ao histórico local. A leitura continua.".into())
                }
            }
        }
        report
    }
}
#[cfg(not(windows))]
fn unsupported(_: &str) -> Result<(Probe, Instant), String> {
    Err("O monitor ICMP requer Windows.".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn loss_and_jitter() {
        let m = metrics(&[Some(10.), Some(15.), None, Some(40.), Some(30.)]);
        assert_eq!((m.n, m.attempts, m.last), (4, 5, Some(30.)));
        assert_eq!(
            (m.median, m.p95, m.jitter, m.loss),
            (Some(22.5), Some(40.), Some(7.5), Some(20.))
        );
        assert_eq!(metrics(&[None, None]).loss, None);
        assert_eq!(metrics(&[Some(2.), None, Some(20.)]).jitter, None);
    }

    #[test]
    fn alert_thresholds() {
        let mut rows: Vec<_> = (0..10)
            .map(|i| Row {
                ping: Some(if i < 7 { 15. } else { 75. }),
                gateway: Some(if i % 2 == 0 { 1. } else { 22. }),
                mbps: Some(if i < 7 { 1. } else { 7. }),
            })
            .collect();
        let s = summarize(&rows, true, "Wi-Fi", 0);
        assert!(s.local_alert && s.congestion);
        rows[9].mbps = None;
        let s = summarize(&rows, false, "Rede", 0);
        assert!(!s.local_alert && !s.congestion);
        assert_eq!(s.local.attempts, 0);
    }

    #[test]
    fn catalog_and_throttle() {
        assert_eq!(GAMES.len(), 16);
        assert_eq!(GAMES.iter().map(|g| g.regions.len()).sum::<usize>(), 37);
        assert!(target("cs2", "sa-sp").is_ok());
        assert!(target("cs2", "outro").is_err());
        assert!(game("../abc").is_err());
        let mut m = Network {
            last: Some(Instant::now()),
            ..Default::default()
        };
        assert!(m.sample(Path::new("."), "cs2", "sa-sp", "").is_err());
        assert!(m
            .sample(Path::new("."), "cs2", "sa-sp", "ok")
            .unwrap()
            .is_none());
    }

    fn probe(index: u32, bytes: u64) -> Probe {
        Probe {
            route: Route {
                ip: Ipv4Addr::new(192, 0, 2, 8),
                interface: index,
                gateway: None,
            },
            medium: "Ethernet",
            ping: Some(25.),
            gateway: None,
            bytes: Some([bytes, 0]),
        }
    }

    #[test]
    fn route_change_pause_and_counter_reset() {
        let mut m = Network::default();
        let dir = std::env::temp_dir().join(Uuid::new_v4().to_string());
        let start = Instant::now();
        let mut step = |t, idx, b| {
            m.record(
                &dir,
                "cs2",
                "sa-sp",
                "a",
                probe(idx, b),
                start + Duration::from_secs(t),
            )
        };
        assert_eq!(step(0, 1, 0).summary.mbps, None);
        assert_eq!(step(2, 1, 250000).summary.mbps, Some(1.));
        assert_eq!(step(4, 1, 5).summary.mbps, None);
        let changed = step(6, 2, 255000);
        assert_eq!(changed.series.len(), 1);
        assert_eq!(changed.summary.mbps, None);
        assert_eq!(step(20, 2, 512000).series.len(), 1);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn bounded_private_history() {
        let mut m = Network::default();
        let dir = std::env::temp_dir().join(Uuid::new_v4().to_string());
        let start = Instant::now();
        for i in 0..66 {
            let s = (i / 3).min(10).to_string();
            let r = m.record(
                &dir,
                "cs2",
                "sa-sp",
                &s,
                probe(1, 0),
                start + Duration::from_secs(i * 2),
            );
            if i == 1 {
                assert!(!dir.exists())
            }
            if i == 65 {
                assert_eq!(r.series.len(), 30)
            }
        }
        let entries = history(&dir, "cs2").unwrap();
        assert_eq!(entries.len(), 10);
        assert_eq!(entries[0].metrics.attempts, 30);
        assert!(history(&dir, "valorant").unwrap().is_empty());
        let file = dir.join("cs2.json");
        let raw = fs::read_to_string(&file).unwrap();
        assert!(!raw.contains("192.0.2.8") && !raw.contains("steamstatic"));
        fs::write(&file, "[").unwrap();
        let r = m.record(
            &dir,
            "cs2",
            "sa-sp",
            "10",
            probe(1, 0),
            start + Duration::from_secs(132),
        );
        assert!(r.warning.is_some());
        assert_eq!(fs::read_to_string(file).unwrap(), "[");
        fs::remove_dir_all(dir).unwrap();
    }
}
