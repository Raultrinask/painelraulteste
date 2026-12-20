use super::{Probe, Route};
use std::{
    net::{Ipv4Addr, ToSocketAddrs},
    sync::mpsc,
    thread,
    time::{Duration, Instant},
};
use windows_sys::Win32::{
    Foundation::{GetLastError, INVALID_HANDLE_VALUE},
    NetworkManagement::IpHelper::*,
};

#[derive(Default)]
pub(super) struct Resolver {
    cached: Option<(String, Ipv4Addr, Instant)>,
    worker: Option<thread::JoinHandle<()>>,
}
impl Resolver {
    fn lookup(&mut self, host: &'static str) -> Result<Ipv4Addr, String> {
        if let Some((name, ip, at)) = &self.cached {
            if name == host && at.elapsed() < Duration::from_secs(60) {
                return Ok(*ip);
            }
        }
        // O resolvedor do SO pode exceder o prazo. Não acumule threads em caso de falha.
        if self.worker.as_ref().is_some_and(|w| !w.is_finished()) {
            return Err("A resolução DNS anterior ainda está em andamento.".into());
        }
        let (tx, rx) = mpsc::sync_channel(1);
        self.worker = Some(
            thread::Builder::new()
                .spawn(move || {
                    let ip = (host, 0).to_socket_addrs().ok().and_then(|mut addrs| {
                        addrs.find_map(|addr| match addr.ip() {
                            std::net::IpAddr::V4(v) => Some(v),
                            _ => None,
                        })
                    });
                    let _ = tx.send(ip);
                })
                .map_err(|_| "Não foi possível iniciar a consulta DNS.")?,
        );
        let ip = rx
            .recv_timeout(Duration::from_secs(2))
            .ok()
            .flatten()
            .ok_or("Destino sem resposta DNS IPv4. Tente outra região.")?;
        self.cached = Some((host.into(), ip, Instant::now()));
        Ok(ip)
    }
}

// A API recebe um IPv4 em ordem de rede, sem conversão do conteúdo dos octetos.
fn address(ip: Ipv4Addr) -> u32 {
    u32::from_ne_bytes(ip.octets())
}

fn echo(ip: Ipv4Addr) -> Result<Option<f64>, String> {
    #[repr(C)]
    struct Reply {
        header: ICMP_ECHO_REPLY,
        extra: [u8; 64],
    }
    let mut reply = Reply {
        header: ICMP_ECHO_REPLY::default(),
        extra: [0; 64],
    };
    let payload = [0u8; 32];
    // Chamada síncrona. Os buffers alinhados vivem até o retorno; a área extra
    // comporta a carga de 32 bytes e os dados de erro ICMP.
    let (n, error) = unsafe {
        let handle = IcmpCreateFile();
        if handle == INVALID_HANDLE_VALUE {
            return Err("ICMP indisponível no Windows.".into());
        }
        let n = IcmpSendEcho(
            handle,
            address(ip),
            payload.as_ptr().cast(),
            payload.len() as u16,
            std::ptr::null(),
            std::ptr::addr_of_mut!(reply).cast(),
            std::mem::size_of::<Reply>() as u32,
            1100,
        );
        let error = GetLastError();
        IcmpCloseHandle(handle);
        (n, error)
    };
    if n == 0 {
        return match error {
            IP_REQ_TIMED_OUT
            | IP_DEST_NET_UNREACHABLE
            | IP_DEST_HOST_UNREACHABLE
            | IP_DEST_PROHIBITED
            | IP_TTL_EXPIRED_TRANSIT => Ok(None),
            _ => Err(format!("Falha na consulta ICMP do Windows ({error}).")),
        };
    }
    Ok(
        (reply.header.Status == IP_SUCCESS && reply.header.Address == address(ip))
            .then(|| reply.header.RoundTripTime.max(1) as f64),
    )
}

pub(super) fn probe(host: &'static str, cache: &mut Resolver) -> Result<(Probe, Instant), String> {
    let ip = cache.lookup(host)?;
    let mut best = MIB_IPFORWARDROW::default();
    // As funções gravam em estruturas locais inicializadas, sem reter ponteiros.
    if unsafe { GetBestRoute(address(ip), 0, &mut best) } != 0 {
        return Err("Não há rota IPv4 disponível para o destino.".into());
    }
    let mut row = MIB_IF_ROW2 {
        InterfaceIndex: best.dwForwardIfIndex,
        ..Default::default()
    };
    let has_stats = unsafe { GetIfEntry2(&mut row) } == 0;
    // A latência ICMP não deve alterar o intervalo entre contadores de bytes.
    let measured_at = Instant::now();
    let medium = match row.Type {
        IF_TYPE_IEEE80211 => "Wi-Fi",
        IF_TYPE_ETHERNET_CSMACD => "Ethernet",
        _ => "Rede",
    };
    // GetBestRoute preenche o campo ForwardType da união. Em uma
    // rota direta o próximo salto não representa um roteador separado.
    let direct = unsafe { best.Anonymous1.ForwardType } == MIB_IPROUTE_TYPE_DIRECT;
    let gateway = (!direct && best.dwForwardNextHop != 0)
        .then(|| Ipv4Addr::from(best.dwForwardNextHop.to_ne_bytes()));
    let route = Route {
        ip,
        interface: best.dwForwardIfIndex,
        gateway,
    };
    let (ping, local) = thread::scope(|scope| {
        let local = gateway.map(|gw| scope.spawn(move || echo(gw)));
        let ping = echo(ip);
        (ping, local.and_then(|h| h.join().ok()?.ok()?))
    });
    Ok((
        Probe {
            route,
            medium,
            ping: ping?,
            gateway: local,
            bytes: has_stats.then_some([row.InOctets, row.OutOctets]),
        },
        measured_at,
    ))
}

#[cfg(test)]
mod tests {
    #[test]
    fn loopback() {
        assert!(super::echo(std::net::Ipv4Addr::LOCALHOST)
            .unwrap()
            .is_some());
    }
}
