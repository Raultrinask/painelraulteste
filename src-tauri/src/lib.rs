pub mod auth;
pub mod cleanup;
pub mod dashboard;
pub mod disk;
pub mod memory;
pub mod network;
pub mod optimization;
pub mod services;
use serde::Serialize;
use std::{
    net::{SocketAddr, TcpStream},
    time::{Duration, Instant},
};
use sysinfo::{System, MINIMUM_CPU_UPDATE_INTERVAL};

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Sample {
    pub cpu_load: Option<f32>,
    pub total_mem: u64,
    pub free_mem: u64,
    pub memory_load: f64,
}

fn snapshot(total: u64, free: u64, cpu: Option<f32>) -> Result<Sample, String> {
    if total == 0 || free > total {
        return Err("Leitura de memória inválida".into());
    }
    Ok(Sample {
        cpu_load: cpu.filter(|v| v.is_finite()).map(|v| v.clamp(0., 100.)),
        total_mem: total,
        free_mem: free,
        memory_load: (total - free) as f64 * 100. / total as f64,
    })
}

pub struct Monitor {
    system: System,
    last_cpu: Option<Instant>,
    cpu: Option<f32>,
}
impl Default for Monitor {
    fn default() -> Self {
        Self {
            system: System::new(),
            last_cpu: None,
            cpu: None,
        }
    }
}
impl Monitor {
    pub fn sample(&mut self) -> Result<Sample, String> {
        self.system.refresh_memory();
        if self
            .last_cpu
            .is_none_or(|t| t.elapsed() >= MINIMUM_CPU_UPDATE_INTERVAL)
        {
            self.system.refresh_cpu_usage();
            if self.last_cpu.is_some() && !self.system.cpus().is_empty() {
                self.cpu = Some(self.system.global_cpu_usage());
            }
            self.last_cpu = Some(Instant::now());
        }
        snapshot(
            self.system.total_memory(),
            self.system.available_memory(),
            self.cpu,
        )
    }
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Ping {
    pub ok: bool,
    pub latency_ms: Option<u64>,
    pub offline: bool,
}

fn measure(addr: SocketAddr) -> Ping {
    let start = Instant::now();
    let ok = TcpStream::connect_timeout(&addr, Duration::from_millis(1500)).is_ok();
    Ping {
        ok,
        latency_ms: ok.then(|| (start.elapsed().as_millis() as u64).max(1)),
        offline: !ok,
    }
}

// Mesmo destino TCP do Dashboard Electron. A interface não escolhe destinos.
pub fn ping() -> Ping {
    measure(([1, 1, 1, 1], 53).into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn invalid_memory() {
        assert!(snapshot(0, 0, None).is_err());
        assert!(snapshot(2, 3, None).is_err());
    }
    #[test]
    fn memory_units() {
        let s = snapshot(8 << 30, 2 << 30, None).unwrap();
        assert_eq!(s.memory_load, 75.);
        assert_eq!(s.free_mem, 2 << 30);
    }
    #[test]
    fn cpu_bounds() {
        assert_eq!(snapshot(1, 0, Some(101.)).unwrap().cpu_load, Some(100.));
        assert_eq!(snapshot(1, 0, Some(f32::NAN)).unwrap().cpu_load, None);
    }
    #[test]
    fn real_samples() {
        let mut m = Monitor::default();
        assert_eq!(m.sample().unwrap().cpu_load, None);
        std::thread::sleep(MINIMUM_CPU_UPDATE_INTERVAL + Duration::from_millis(100));
        let s = m.sample().unwrap();
        assert!((0.0..=100.0).contains(&s.cpu_load.unwrap()));
    }
    #[test]
    fn loopback() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let p = measure(addr);
        assert!(p.ok && !p.offline && p.latency_ms.unwrap() > 0);
        drop(listener);
        let p = measure(addr);
        assert!(!p.ok && p.offline && p.latency_ms.is_none());
    }
}
