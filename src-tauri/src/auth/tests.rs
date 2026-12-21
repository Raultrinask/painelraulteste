use super::*;
#[test]
fn origins() {
    for u in [
        "http://example.org",
        "https://u:p@example.org",
        "https://example.org/path",
        "file:///tmp/portal",
    ] {
        assert!(origin(u).is_err())
    }
    assert!(origin("http://127.0.0.1:3001").is_ok());
    assert!(origin("https://example.org").is_ok());
}
#[test]
fn guest_has_only_basic_access_and_logout_invalidates_pending_work() {
    let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
    let auth = Auth::default();
    assert!(auth.check("memory.compression").is_err());
    let guest = auth.command(&dir, "guest").unwrap();
    assert_eq!(guest["automatic"], false);
    assert!(auth.check("memory.compression").is_ok());
    assert!(auth.check("apps.advanced_management").is_err());
    let generation = auth.lock().unwrap().generation;
    assert!(auth
        .automatic(&dir, || panic!("operação indevida"))
        .is_err());
    auth.command(&dir, "logout").unwrap();
    assert!(auth.current(generation).is_err());
    assert!(auth.check("memory.compression").is_err());
}
#[test]
fn unsigned_plan_is_ignored_and_no_tokens_leave_rust() {
    let mut s = State::default();
    s.accept(
        &json!({"user":{"id":"user","username":"name","isVip":true},"entitlements":{"plan":"VIP"}}),
        "secret-token".into(),
    )
    .unwrap();
    assert_eq!(s.view()["vip"], false);
    assert!(!s.view().to_string().contains("secret-token"));
    assert!(s
        .accept(&json!({"user":{"id":"other"}}), "token".into())
        .is_err());
}

#[test]
fn automation_requires_fresh_authorization_before_execution() {
    let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
    for response in [
        Err("offline".into()),
        Ok((401, Value::Null)),
        Ok((200, json!({"valid":false}))),
        Ok((200, json!({"ok":true,"valid":true,"user":{"id":"a"}}))),
    ] {
        let auth = Auth::default();
        {
            let mut s = auth.lock().unwrap();
            s.token = Some("test".into());
            s.id = "a".into();
            s.rights = Rights {
                vip: true,
                issued: now(),
                community: false,
            };
        }
        assert!(auth.after_refresh(0, || Ok(json!(true))).unwrap() == true);
        let view = auth
            .apply_refresh(&dir, 0, "test".into(), response)
            .unwrap();
        assert_eq!(view["automatic"], false);
        assert!(auth
            .after_refresh(0, || panic!("não deveria executar"))
            .is_err());
    }
}
#[test]
fn stale_login_cannot_replace_another_session() {
    let auth = Auth::default();
    let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
    auth.command(&dir, "guest").unwrap();
    assert!(auth
        .apply_refresh(
            &dir,
            0,
            "old".into(),
            Ok((200, json!({"ok":true,"valid":true,"user":{"id":"a"}})))
        )
        .is_err());
    assert!(auth.lock().unwrap().guest);
}

#[test]
fn portal_transport_uses_bearer_and_rejects_redirects() {
    use std::{
        io::{BufRead, BufReader, Write},
        net::TcpListener,
    };
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = origin(&format!("http://{}", listener.local_addr().unwrap())).unwrap();
    let server = std::thread::spawn(move || {
        for status in ["200 OK", "302 Found"] {
            let (mut client, _) = listener.accept().unwrap();
            client
                .set_read_timeout(Some(Duration::from_secs(3)))
                .unwrap();
            let mut reader = BufReader::new(&client);
            let mut headers = String::new();
            loop {
                let mut line = String::new();
                assert!(reader.read_line(&mut line).unwrap() > 0);
                if line == "\r\n" {
                    break;
                }
                headers.push_str(&line);
            }
            assert!(headers.starts_with("POST /api/auth/verify-session "));
            assert!(headers
                .to_lowercase()
                .contains("authorization: bearer test-only"));
            let mut body = [0; 2];
            reader.read_exact(&mut body).unwrap();
            assert_eq!(&body, b"{}");
            write!(client,"HTTP/1.1 {status}\r\nContent-Length: 2\r\nConnection: close\r\nLocation: /redirect\r\n\r\n{{}}").unwrap();
        }
    });
    for expected in [200, 302] {
        let (status, _) = post(
            &base,
            "/api/auth/verify-session",
            json!({}),
            Some("test-only"),
        )
        .unwrap();
        assert_eq!(status, expected)
    }
    server.join().unwrap();
}

#[test]
fn installer_starts_locally_without_portal() {
    assert!(endpoints(None, None, false).unwrap().is_none());
    assert!(endpoints(None, None, true).unwrap().is_some());
    assert!(endpoints(Some("http://localhost:3001"), None, false).is_err());
    let (base, site) = endpoints(None, Some("https://example.org"), false)
        .unwrap()
        .unwrap();
    assert_eq!(base, site);
    let auth = Auth::default();
    let v = auth.local_session().unwrap();
    assert_eq!(v["guest"], true);
    assert_eq!(v["localOnly"], true);
    assert_eq!(v["vip"], false);
    assert_eq!(v["automatic"], false);
    assert!(auth.check("apps.advanced_management").is_err());
}
