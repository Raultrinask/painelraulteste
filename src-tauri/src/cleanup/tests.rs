use super::*;

struct Fixture(PathBuf);
impl Fixture {
    fn new() -> Self {
        let root = std::env::temp_dir().join(format!("cleanup-{}", Uuid::new_v4()));
        fs::create_dir(&root).unwrap();
        Self(root)
    }
    fn file(&self, name: &str) -> PathBuf {
        let p = self.0.join(name);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(&p, [42u8; 1024]).unwrap();
        p
    }
    fn roots(&self) -> Roots {
        ["local", "roaming", "windows", "program", "steam"]
            .into_iter()
            .map(|k| (k, self.0.join(k)))
            .collect()
    }
    fn plan(&self) -> Plan {
        scan(
            true,
            &self.roots(),
            None,
            &mut Budget::new(&AtomicBool::new(false), 180),
        )
        .unwrap()
        .0
    }
}
impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}
fn run(p: &mut Plan, ids: &[&str]) -> Result<Value, String> {
    let key = p.id.clone();
    execute(
        p,
        &key,
        &ids.iter().map(|v| v.to_string()).collect::<Vec<_>>(),
        &Budget::new(&AtomicBool::new(false), 300),
        |_| {},
    )
}
#[test]
fn catalog_and_filters() {
    let f = Fixture::new();
    for t in TASKS.iter() {
        for path in &t.paths {
            let name = match t.task_id.as_str() {
                "recent_files" => "a.LNK",
                "thumbnail_cache" => "thumbcache_a.DB",
                _ => "file",
            };
            f.file(&format!("{}/{name}", path.replace('*', "Default")));
        }
    }
    f.file("local/Microsoft/Windows/Explorer/other.db");
    f.file("roaming/Microsoft/Windows/Recent/sub/other.lnk");
    let (plan, data) = scan(
        true,
        &f.roots(),
        Some((2, 42)),
        &mut Budget::new(&AtomicBool::new(false), 30),
    )
    .unwrap();
    assert_eq!(data["items"].as_array().unwrap().len(), 19);
    assert_eq!(
        catalog()["byLevel"]["profunda"].as_array().unwrap().len(),
        18
    );
    for t in TASKS.iter().filter(|t| !t.paths.is_empty()) {
        assert_eq!(
            plan.groups[&t.task_id].files.len(),
            t.paths.len(),
            "{}",
            t.task_id
        );
    }
}
#[test]
fn selection_bound_to_scan() {
    let f = Fixture::new();
    let a = f.file("local/Temp/sub/a");
    let b = f.file("windows/Temp/b");
    let mut p = f.plan();
    assert!(execute(
        &mut p,
        "old",
        &["temp_user".into()],
        &Budget::new(&AtomicBool::new(false), 30),
        |_| {}
    )
    .is_err());
    assert!(run(&mut p, &["temp_user", "unknown"]).is_err());
    assert!(run(&mut p, &[]).is_err());
    assert!(a.exists());
    let r = run(&mut p, &["temp_user", "temp_user"]).unwrap();
    assert_eq!(r["results"].as_array().unwrap().len(), 1);
    assert_eq!(r["results"][0]["bytes"], 1024);
    assert!(!a.parent().unwrap().exists() && b.exists());
    assert!(run(&mut p, &["temp_user"]).is_err());
}
#[test]
fn preserve_changes_and_links() {
    let f = Fixture::new();
    let a = f.file("local/Temp/a");
    let b = f.file("outside/b");
    fs::hard_link(&b, f.0.join("local/Temp/link")).unwrap();
    #[cfg(unix)]
    std::os::unix::fs::symlink(b.parent().unwrap(), f.0.join("local/Temp/dir")).unwrap();
    let mut p = f.plan();
    assert_eq!(p.groups["temp_user"].count(), 1);
    fs::write(&a, b"changed").unwrap();
    let c = f.file("local/Temp/c");
    assert_eq!(
        run(&mut p, &["temp_user"]).unwrap()["results"][0]["ok"],
        false
    );
    assert!(a.exists() && b.exists() && c.exists());
}
#[test]
fn interruption() {
    let f = Fixture::new();
    let a = f.file("local/Temp/a");
    let stop = AtomicBool::new(true);
    let mut budget = Budget::new(&stop, 30);
    assert!(scan(true, &f.roots(), None, &mut budget).is_err());
    let mut p = f.plan();
    let key = p.id.clone();
    assert!(execute(&mut p, &key, &["temp_user".into()], &budget, |_| {}).is_err());
    stop.store(false, Ordering::Relaxed);
    budget.remaining = 0;
    assert!(scan(true, &f.roots(), None, &mut budget).is_err());
    assert!(a.exists());
}
#[test]
#[ignore = "benchmark sintético de disco"]
fn benchmark() {
    let mut times = vec![];
    for round in 0..10 {
        let f = Fixture::new();
        for d in 0..30 {
            for i in 0..40 {
                f.file(&format!("local/Temp/{d}/{i}"));
            }
        }
        let start = Instant::now();
        let mut p = f.plan();
        let r = run(&mut p, &["temp_user"]).unwrap();
        let after = f.plan();
        let ms = start.elapsed().as_secs_f64() * 1000.;
        assert_eq!(r["results"][0]["deleted"], 1200);
        assert!(
            after.groups.is_empty() && f.0.join("local/Temp").read_dir().unwrap().next().is_none()
        );
        if round > 0 {
            times.push(ms);
        }
    }
    times.sort_by(f64::total_cmp);
    println!("Rust {times:?} median {} ms", times[4]);
}
