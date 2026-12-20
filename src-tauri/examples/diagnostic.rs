// Mesma carga sintética do dashboard/diagnostic-bench.cjs, sem esperas ou E/S.
use raul_dashboard::dashboard::{analyze, Row, Storage};
use std::{hint::black_box, time::Instant};
fn main() {
    let gib = 1u64 << 30;
    let mut rows = [Row {
        cpu: Some(92.),
        gpu: Some(96.),
        disk: Some(10.),
        available: gib,
    }; 4];
    rows[3] = Row {
        cpu: Some(50.),
        gpu: None,
        disk: Some(98.),
        available: 4 * gib,
    };
    let storage = Storage::new(500 * gib, 40 * gib);
    let mut times = vec![];
    let mut checksum = 0u64;
    for batch in 0..65 {
        let now = Instant::now();
        for i in 0..10000 {
            rows[0].cpu = Some((i % 101) as f64);
            let r = black_box(analyze(
                black_box(&rows),
                16 * gib,
                storage,
                vec![],
                Some(250),
            ));
            checksum += u64::from(r.cpu.avg.unwrap())
                + u64::from(r.ram.avg.unwrap())
                + u64::from(r.gpu.avg.unwrap())
                + u64::from(r.disk.avg.unwrap())
                + u64::from(r.storage.unwrap().percent)
                + u64::from(r.ram.high);
        }
        if batch >= 5 {
            times.push(now.elapsed().as_secs_f64() * 100.);
        }
    }
    times.sort_by(f64::total_cmp);
    println!(
        "Rust n=60 p50={:.4} us p95={:.4} us checksum={checksum}",
        times[29], times[56]
    );
}
