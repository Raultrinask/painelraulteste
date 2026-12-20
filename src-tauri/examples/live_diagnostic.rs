// Observe as contagens antes de comparar tempos. Um driver sem suporte pode omitir uma métrica.
fn main() -> Result<(), String> {
    let t = std::time::Instant::now();
    let r = raul_dashboard::dashboard::diagnose()?;
    println!(
        "Rust {:.2} ms; CPU={} RAM={} GPU={} disco={} grupos={} paginação={}",
        t.elapsed().as_secs_f64() * 1000.,
        r.cpu.count,
        r.ram.count,
        r.gpu.count,
        r.disk.count,
        r.apps.len(),
        r.page_mib.is_some()
    );
    Ok(())
}
