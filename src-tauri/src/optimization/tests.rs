use super::*;
use std::collections::{HashMap, HashSet};
#[derive(Default)]
struct Mock {
    values: HashMap<(String, String), Value>,
    writes: usize,
    fail_at: Vec<usize>,
}
impl Registry for Mock {
    fn read(&self, r: &Rule) -> Reply {
        Ok(self
            .values
            .get(&(r.path.clone(), r.name.clone()))
            .cloned()
            .unwrap_or_default())
    }
    fn write(&mut self, r: &Rule, v: &Value) -> Result<(), String> {
        self.writes += 1;
        if self.fail_at.contains(&self.writes) {
            return Err("Falha simulada".into());
        }
        self.values
            .insert((r.path.clone(), r.name.clone()), v.clone());
        Ok(())
    }
}
#[test]
fn catalog_and_build() {
    let list = catalog(22621, "AMD Ryzen 9 7950X3D");
    assert_eq!(list["tweaks"].as_array().unwrap().len(), 33);
    assert_eq!(
        ITEMS.iter().map(|t| &t.id).collect::<HashSet<_>>().len(),
        33
    );
    assert_eq!(ITEMS.iter().filter(|t| !t.rules.is_empty()).count(), 27);
    assert_eq!(ITEMS.iter().map(|t| t.rules.len()).sum::<usize>(), 45);
    assert!(list["tweaks"][0]["warning"]
        .as_str()
        .unwrap()
        .contains("CCD"));
    assert!(!supported(find("classic_context_menu").unwrap(), 19045));
    assert!(!supported(find("enable_taskbar_end_task").unwrap(), 23465));
    assert!(supported(find("enable_taskbar_end_task").unwrap(), 23466));
}
#[test]
fn only_explicit_operations() {
    for id in BATCH.iter() {
        assert!(operation("opt:apply", &json!({"ids":[id],"batch":true}), 26100).is_ok())
    }
    for p in [
        json!({"ids":[]}),
        json!({"ids":["disable_hpet"],"batch":true}),
        json!({"ids":["unknown"]}),
        json!({"ids":["disable_mpo","disable_hpet"]}),
    ] {
        assert!(operation("opt:apply", &p, 26100).is_err())
    }
    for action in [
        "opt:revert",
        "opt:resetDefault",
        "opt:enableShortcut",
        "opt:invalid",
    ] {
        assert!(operation(action, &json!({"ids":["disable_hpet"]}), 26100).is_err())
    }
}
#[test]
fn every_registry_rule_roundtrips() {
    for t in ITEMS.iter().filter(|t| !t.rules.is_empty()) {
        let mut reg = Mock::default();
        let original = vec![Value::Null; t.rules.len()];
        let snap = capture(t, &original, false);
        assert!(valid(t, &snap));
        let applied = targets(t, "apply", &original, None).unwrap();
        update(&mut reg, t, &original, &applied).unwrap();
        assert!(targets(t, "apply", &applied, Some(&snap)).is_err());
        let restored = targets(t, "revert", &applied, Some(&snap)).unwrap();
        update(&mut reg, t, &applied, &restored).unwrap();
        assert_eq!(restored, original);
        let default = targets(t, "resetDefault", &applied, None).unwrap();
        assert!(valid(t, &capture(t, &default, false)));
    }
}
#[test]
fn preserve_other_preferences() {
    let t = find("dxgi_flip_model").unwrap();
    let saved = capture(t, &[json!("VRR=0;SwapEffectUpgradeEnable=0;")], false);
    let new = json!("HDR=1;VRR=1;SwapEffectUpgradeEnable=1;");
    assert_eq!(
        targets(t, "revert", &[new], Some(&saved)).unwrap()[0],
        "HDR=1;VRR=1;SwapEffectUpgradeEnable=0;"
    );
    assert_eq!(
        merge("Hdr=1;gpupreference=1;", "GpuPreference", Some("2")),
        "Hdr=1;GpuPreference=2;"
    );
    assert!(merge("GpuPreference=2;", "GpuPreference", None).is_null());
}
#[test]
fn partial_write_and_recovery() {
    let t = find("disable_animations").unwrap();
    let old = [json!("1"), json!(1)];
    let new = targets(t, "apply", &old, None).unwrap();
    let mut reg = Mock::default();
    update(&mut reg, t, &[Value::Null, Value::Null], &old).unwrap();
    reg.writes = 0;
    reg.fail_at = vec![2];
    assert!(update(&mut reg, t, &old, &new).is_err());
    assert_eq!(reg.read(&t.rules[0]).unwrap(), old[0]);
    reg.writes = 0;
    reg.fail_at = vec![2, 3];
    assert!(update(&mut reg, t, &old, &new)
        .unwrap_err()
        .contains("incompleta"));
}
#[test]
fn shortcut_and_invalid_copy() {
    let t = find("disable_gamebar").unwrap();
    assert!(targets(t, "enableShortcut", &[json!(1)], None).is_err());
    assert_eq!(
        targets(t, "enableShortcut", &[json!(0)], None).unwrap(),
        [json!(1)]
    );
    let mut saved = capture(t, &[json!(0)], true);
    assert!(valid(t, &saved));
    saved["registry"][0]["value"] = json!("0");
    assert!(!valid(t, &saved));
    saved["registry"][0]["value"] = json!(0);
    saved["registry"][0]["path"] = json!("other");
    assert!(targets(t, "revert", &[json!(1)], Some(&saved)).is_err());
}
#[test]
#[ignore = "validação local de backups"]
fn benchmark() {
    let data = ITEMS
        .iter()
        .filter(|t| !t.rules.is_empty())
        .map(|t| {
            let values = t.rules.iter().map(|r| r.value.clone()).collect::<Vec<_>>();
            (t, capture(t, &values, false))
        })
        .collect::<Vec<_>>();
    let mut times = vec![];
    for batch in 0..25 {
        let start = std::time::Instant::now();
        let mut n = 0;
        for _ in 0..1000 {
            for (t, s) in &data {
                if valid(t, std::hint::black_box(s)) {
                    n += 1
                }
            }
        }
        let us = start.elapsed().as_secs_f64() * 1000.;
        assert_eq!(n, 27000);
        if batch >= 4 {
            times.push(us)
        }
    }
    times.sort_by(f64::total_cmp);
    println!("Rust 27 backups us {}", times[10])
}

#[test]
fn unrelated_change_is_not_rolled_back() {
    let t = find("disable_animations").unwrap();
    let initial = [json!("1"), json!(1)];
    let desired = targets(t, "apply", &initial, None).unwrap();
    let mut reg = Mock::default();
    reg.write(&t.rules[0], &initial[0]).unwrap();
    // Outro processo alterou o segundo valor entre a análise e a execução.
    reg.write(&t.rules[1], &desired[1]).unwrap();
    assert!(update(&mut reg, t, &initial, &desired).is_err());
    assert_eq!(reg.read(&t.rules[0]).unwrap(), initial[0]);
    assert_eq!(reg.read(&t.rules[1]).unwrap(), desired[1]);
}

mod special {
    use super::super::compatibility::{Target::*, *};
    use super::super::{backup, find, json, ITEMS};
    use std::cell::RefCell;
    use uuid::Uuid;
    const IDS: [&str; 5] = [
        "disable_nagle",
        "disable_nic_eee",
        "disable_nic_interrupt_moderation",
        "disable_telemetry_tasks",
        "disable_usb_selective_suspend",
    ];
    fn samples() -> [State; 5] {
        let g = Uuid::from_u128(0x12345678_1234_1234_1234_123456789abc);
        [
            State::from([
                (Tcp(g, 0), None),
                (Tcp(g, 1), Some(1)),
                (Tcp(g, 2), Some(2)),
            ]),
            State::from([(Nic(g), Some(1))]),
            State::from([(Nic(g), Some(0))]),
            State::from([(Task(0), Some(0)), (Task(4), Some(1))]),
            State::from([(Usb(g, false), Some(1)), (Usb(g, true), Some(0))]),
        ]
    }
    #[test]
    fn round_trip() {
        for (id, before) in IDS.into_iter().zip(samples()) {
            let snapshot = encode(id, &before);
            assert_eq!(decode(id, &snapshot), Some(before));
            assert!(!valid("disable_hpet", &snapshot));
        }
        assert_eq!(ITEMS.iter().filter(|t| t.rules.is_empty()).count(), 6);
    }
    #[test]
    fn legacy_and_corrupt() {
        let [tcp, nic, _, tasks, usb] = samples();
        let mut t = encode(IDS[0], &tcp);
        t["registry"][1]["value"] = json!(-1);
        assert_eq!(
            decode(IDS[0], &t).unwrap().values().nth(1),
            Some(&Some(u32::MAX))
        );
        t["registry"].as_array_mut().unwrap().pop();
        assert!(!valid(IDS[0], &t));
        let mut n = encode(IDS[1], &nic);
        n["adapters"][0]["value"] = json!(["1"]);
        assert!(valid(IDS[1], &n));
        n["adapters"][0]["guid"] = json!("invalid");
        assert!(!valid(IDS[1], &n));
        let mut s = encode(IDS[3], &tasks);
        s["tasks"][0]["state"] = json!("Running");
        assert!(valid(IDS[3], &s));
        s["tasks"][0]["name"] = json!("Other");
        assert!(!valid(IDS[3], &s));
        let mut p = encode(IDS[4], &usb);
        p["dc"] = json!(2);
        assert!(!valid(IDS[4], &p));
    }
    struct Fake(RefCell<State>, Option<Target>);
    impl Device for Fake {
        fn read(&self, k: Target) -> Result<Option<u32>, String> {
            Ok(self.0.borrow()[&k])
        }
        fn write(&self, k: Target, v: Option<u32>) -> Result<(), String> {
            self.0.borrow_mut().insert(k, v);
            if self.1 == Some(k) {
                return Err("driver".into());
            }
            Ok(())
        }
    }
    #[test]
    fn apply_restore_reset() {
        for before in samples() {
            let dev = Fake(RefCell::new(before.clone()), None);
            for reset in [false, true] {
                let after = before.keys().map(|&k| (k, desired(k, reset))).collect();
                apply(&dev, &before, &after).unwrap();
                assert_eq!(*dev.0.borrow(), after);
                apply(&dev, &after, &before).unwrap();
                assert_eq!(*dev.0.borrow(), before);
            }
        }
    }
    #[test]
    fn partial_write_and_concurrent_change() {
        let before = samples()[0].clone();
        let after = before.keys().map(|&k| (k, desired(k, false))).collect();
        let last = *before.keys().last().unwrap();
        let dev = Fake(RefCell::new(before.clone()), Some(last));
        assert!(apply(&dev, &before, &after).is_err());
        assert_eq!(*dev.0.borrow(), before);
        dev.0.borrow_mut().insert(last, Some(9));
        assert!(apply(&dev, &before, &after).is_err());
        assert_eq!(dev.0.borrow()[&last], Some(9));
        assert_eq!(dev.0.borrow().values().next(), Some(&None));
    }
    #[test]
    #[ignore]
    fn benchmark_special() {
        let dir = std::env::temp_dir().join(Uuid::new_v4().to_string());
        std::fs::create_dir(&dir).unwrap();
        let mut ids = Vec::new();
        for (id, s) in IDS.into_iter().zip(samples()) {
            std::fs::write(
                dir.join(format!("{id}.snapshot.json")),
                encode(id, &s).to_string(),
            )
            .unwrap();
            ids.push(find(id).unwrap());
        }
        let mut times = vec![];
        for b in 0..25 {
            let start = std::time::Instant::now();
            for _ in 0..500 {
                for t in &ids {
                    assert!(backup(&dir, t).unwrap().is_some())
                }
            }
            if b >= 4 {
                times.push(start.elapsed().as_secs_f64() * 2000.)
            }
        }
        times.sort_by(f64::total_cmp);
        println!("Rust 5 backups us {}", times[10]);
        std::fs::remove_dir_all(dir).unwrap();
    }
}
