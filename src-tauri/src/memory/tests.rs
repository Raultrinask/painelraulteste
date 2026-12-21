use super::*;
#[test]
fn pressure_boundaries() {
    assert_eq!(pressure(0, 0), "unknown");
    assert_eq!(pressure(1, 2), "unknown");
    assert_eq!(pressure(8 * GIB, 3 * GIB / 4 - 1), "high");
    assert_eq!(pressure(8 * GIB, 3 * GIB / 4), "moderate");
    assert_eq!(pressure(8 * GIB, 3 * GIB / 2), "normal");
    assert_eq!(pressure(64 * GIB, 3 * GIB), "moderate");
    assert_eq!(pressure(64 * GIB, 5 * GIB), "normal");
}
#[test]
fn selection_and_restore() {
    for bad in [json!([]), json!(["chrome", "system"]), json!([123])] {
        assert!(selection(&json!({"action":"apply","keys":bad})).is_err())
    }
    assert!(selection(&json!({"action":"kill","keys":["chrome"]})).is_err());
    assert!(
        selection(&json!({"action":"undo","keys":["chrome"]}))
            .unwrap()
            .0
    );
    assert_eq!(target(5, None, false, true), None);
    for v in 0..=6 {
        assert_eq!(
            target(v, None, false, false),
            matches!(v, 4 | 5).then_some(3)
        );
        assert_eq!(target(v, Some(4), true, true), (v == 3).then_some(4));
        assert_eq!(target(v, Some(5), false, false), None);
    }
    assert_eq!(target(3, Some(2), true, false), None);
}
#[test]
fn pid_reuse_and_grouping() {
    let rows = vec![
        Row {
            pid: 11,
            name: "Chrome".into(),
            bytes: 20,
            started: 3,
        },
        Row {
            pid: 12,
            name: "chrome".into(),
            bytes: 30,
            started: 4,
        },
        Row {
            pid: 13,
            name: "Other".into(),
            bytes: 42,
            started: 5,
        },
    ];
    let mut saved = Saved {
        pid: 11,
        key: "chrome".into(),
        started: 2,
        original: 4,
    };
    let data = snapshot(&rows, &[saved.clone()]);
    assert_eq!(data["managed"], 0);
    assert_eq!(data["apps"][0]["bytes"], 50);
    assert_eq!(data["candidates"].as_array().unwrap().len(), 1);
    saved.started = 3;
    assert_eq!(snapshot(&rows, &[saved])["managed"], 1);
}
#[test]
fn startup_filters() {
    assert_eq!(
        startup_name("GOOGLECHROMEAUTOLAUNCH_01"),
        Some("Google Chrome")
    );
    assert_eq!(startup_name("DiscordUpdater"), None);
    assert_eq!(startup_name(""), None);
    assert!(enabled(&None));
    assert!(!enabled(&Some(DISABLED)));
    assert!(!enabled(&Some([9; 12])));
}
#[test]
fn clock_is_an_estimate() {
    assert_eq!(xmp(0, 3200)["ok"], false);
    assert_eq!(xmp(5200, 6000)["xmpActive"], false);
    assert_eq!(xmp(3200, 3200)["xmpActive"], true);
}
#[test]
#[ignore = "microbenchmark com dados sintéticos"]
fn benchmark() {
    let rows: Vec<_> = (0..500)
        .map(|i| Row {
            pid: i + 10,
            name: match i % 50 {
                0 => "chrome".into(),
                1 => "discord".into(),
                n => format!("app{n}"),
            },
            started: 1,
            bytes: (1000 + i as u64) * 1024,
        })
        .collect();
    let mut times = vec![];
    for batch in 0..25 {
        let start = std::time::Instant::now();
        let mut sum = 0;
        for _ in 0..200 {
            let result = snapshot(std::hint::black_box(&rows), &[]);
            sum += result["apps"][0]["bytes"].as_u64().unwrap();
            assert_eq!(result["candidates"].as_array().unwrap().len(), 2);
        }
        let us = start.elapsed().as_secs_f64() * 1e6 / 200.;
        assert_eq!(sum, 12740 * 1024 * 200);
        if batch >= 4 {
            times.push(us)
        }
    }
    times.sort_by(f64::total_cmp);
    println!(
        "Rust us min/median/max {} {} {}",
        times[0], times[10], times[20]
    );
}
