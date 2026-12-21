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
