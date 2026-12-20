use raul_dashboard::network::{summarize, Row};
use std::{hint::black_box, time::Instant};

fn main() {
    let mut rows: Vec<_> = (0..30)
        .map(|i| Row {
            ping: if i % 7 == 0 {
                None
            } else {
                Some(15. + (i % 5) as f64)
            },
            gateway: Some((1 + i % 3) as f64),
            mbps: Some(2.),
        })
        .collect();
    let mut times = vec![];
    let mut checksum = 0u64;
    for batch in 0..65 {
        let start = Instant::now();
        for i in 0..1000 {
            rows[29].ping = Some((i % 101) as f64);
            let s = black_box(summarize(black_box(&rows), true, "Ethernet", 0));
            for m in [s.local, s.remote] {
                for v in [m.median, m.p95, m.jitter, m.loss, m.last]
                    .into_iter()
                    .flatten()
                {
                    checksum += (v * 10.).round() as u64;
                }
            }
        }
        if batch >= 5 {
            times.push(start.elapsed().as_secs_f64() * 1000.);
        }
    }
    times.sort_by(f64::total_cmp);
    println!(
        "Rust n=60 p50={:.4} us p95={:.4} us checksum={checksum}",
        times[29], times[56]
    );
}
