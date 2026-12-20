// Run with --release --no-default-features. Sleep outside the timed section
// so each refresh includes a new CPU interval, not a cached sample.
use raul_dashboard::Monitor;
use std::{
    thread::sleep,
    time::{Duration, Instant},
};
fn main() {
    let mut monitor = Monitor::default();
    let mut times = Vec::new();
    for i in 0..65 {
        sleep(Duration::from_millis(300));
        let now = Instant::now();
        let sample = monitor.sample().unwrap();
        let ms = now.elapsed().as_secs_f64() * 1000.;
        if i >= 5 {
            assert!(sample.cpu_load.is_some());
            times.push(ms);
        }
    }
    times.sort_by(f64::total_cmp);
    println!("Rust n=60 p50={:.4} ms p95={:.4} ms", times[29], times[56]);
}
