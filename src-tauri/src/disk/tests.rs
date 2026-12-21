use super::*;
use serde_json::json;
#[test]
fn drive_and_tool_validation() {
    for drive in [
        "",
        "C",
        "C: & echo",
        "D:/file",
        "\\\\host",
        "1:",
        "C:\\abc",
        "C:\0",
    ] {
        assert!(parse("disk:defrag", &json!({"drive":drive})).is_err());
    }
    assert!(parse("system:repair", &json!({"tool":"chkdsk"})).is_err());
    assert!(parse("system:repair", &json!({"tool":"other","drive":"C:"})).is_err());
    assert_eq!(
        parse("system:repair", &json!({"tool":"chkdsk","drive":"d:\\"})),
        Ok(Action::Scan('D'))
    );
    assert_eq!(
        parse("system:repair", &json!({"tool":"defrag","drive":"F:"})),
        Ok(Action::Optimize('F'))
    );
    assert!(parse("disk:setReservedStorage", &json!({"enable":"false"})).is_err());
}
#[test]
fn reserve_reports() {
    assert_eq!(
        reserve_state("DISM\r\nReserved storage is enabled.\r\n"),
        Some(true)
    );
    assert_eq!(
        reserve_state("Reserved Storage State : Disabled"),
        Some(false)
    );
    assert_eq!(reserve_state("not enabled"), None);
    assert_eq!(reserve_state("Reserved storage is unavailable."), None);
}
#[test]
fn volume_contract() {
    let row = volume('D', "Dados", 10 << 30, 5 << 29, 'D');
    assert_eq!(
        json!(row),
        json!({"DeviceID":"D:","VolumeName":"Dados","SizeGB":10.0,"FreeGB":2.5,"defaultRoute":true})
    );
    assert!(!volume('C', "", 0, 0, 'D').system);
}
#[test]
fn only_identified_ssds() {
    let devices: Vec<Physical> = serde_json::from_value(json!([
    {"UniqueId":"ssd","MediaType":4,"BusType":17},
    {"UniqueId":"hdd","MediaType":3,"BusType":11},
    {"UniqueId":"usb","MediaType":4,"BusType":7},
    {"UniqueId":"dup","MediaType":4,"BusType":8},
    {"UniqueId":"dup","MediaType":3,"BusType":8}
    ]))
    .unwrap();
    assert!(!eligible("dup", &devices));
    assert!(!eligible("usb", &devices));
    assert!(!eligible("", &devices));
    let disks: Vec<Disk> = serde_json::from_value(
        json!([{"Number":3,"UniqueId":"SSD "},{"Number":4,"UniqueId":"hdd"}]),
    )
    .unwrap();
    let parts = serde_json::from_value(json!([
    {"DiskNumber":3,"DriveLetter":"D"},{"DiskNumber":3,"DriveLetter":null},
    {"DiskNumber":3,"DriveLetter":"\0"},{"DiskNumber":3,"DriveLetter":"d"},
    {"DiskNumber":4,"DriveLetter":"C"},{"DiskNumber":6,"DriveLetter":"E"}
    ]))
    .unwrap();
    assert_eq!(
        targets(&devices, &disks, parts),
        std::collections::BTreeSet::from(['D'])
    );
}
#[test]
fn local_permissions() {
    let auth = crate::auth::Auth::default();
    let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
    auth.command(&dir, "guest").unwrap();
    assert!(auth.check("disk.basic_health").is_ok());
    assert!(auth.check("disk.advanced_maintenance").is_err());
}
#[test]
#[ignore]
fn bench_disks() {
    let mut times = vec![];
    for b in 0..25 {
        let start = std::time::Instant::now();
        for _ in 0..1000 {
            let rows: Vec<_> = std::hint::black_box(['C', 'D', 'E', 'F'])
                .into_iter()
                .map(|c| volume(c, "Dados", 1024 << 30, 251 << 29, 'C'))
                .collect();
            std::hint::black_box(serde_json::to_string(&rows).unwrap());
        }
        if b >= 4 {
            times.push(start.elapsed().as_secs_f64() * 1000.)
        }
    }
    times.sort_by(f64::total_cmp);
    println!("Rust 4 volumes us {}", times[10]);
}
