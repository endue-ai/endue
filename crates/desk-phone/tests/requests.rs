//! Acceptance tests of #1278 (JV-08): only the local network and only paired phones are answered,
//! nothing runs twice or from a clock far off, every request is one entry of the permission log,
//! and a phone removed is refused at once.

mod support;

use std::net::IpAddr;
use std::time::Duration;

use desk_core::PhoneHost;
use desk_phone::lan::{host_ok, is_local};
use desk_phone::seal::Key;
use serde_json::json;
use support::{Client, get, listening, now_ms, paired, post_raw};

#[test]
fn refused_requests() {
    let (desk, phone, port) = listening("refused");
    let client = paired(&phone, port, "iPhone · Safari");

    // A device the desk does not know.
    let stranger = Client {
        port,
        id: "AAAAAAAAAAA".to_owned(),
        key: Key::random(),
    };
    assert_eq!(
        stranger.post("/api/say", json!({ "text": "hi" })).status,
        401
    );
    // The right device with the wrong key.
    let forged = Client {
        key: Key::random(),
        ..client.clone()
    };
    assert_eq!(forged.post("/api/say", json!({ "text": "hi" })).status, 401);
    // No seal at all.
    let (status, _) = post_raw(port, "/api/say", &client.id, r#"{"t":1,"text":"hi"}"#);
    assert_eq!(status, 401);
    // The same sealed request twice: it runs once.
    let body = client.sealed("/api/say", json!({ "text": "한 번만" }), now_ms());
    assert_eq!(client.send_body("/api/say", &body).status, 200);
    assert_eq!(client.send_body("/api/say", &body).status, 401);
    // A clock ten minutes off is told the desk's time and runs nothing.
    let stale = client.sealed("/api/say", json!({ "text": "늦은 말" }), now_ms() - 600_000);
    let answer = client.send_body("/api/say", &stale);
    assert_eq!(answer.status, 409);
    assert_eq!(answer.body["error"], "clock");
    assert!(answer.body["now"].as_u64().unwrap().abs_diff(now_ms()) < 5_000);

    assert_eq!(*desk.said.lock().unwrap(), vec!["한 번만".to_owned()]);
}

#[test]
fn local_network_only() {
    let local = [
        "127.0.0.1",
        "10.1.2.3",
        "172.16.0.9",
        "172.31.255.1",
        "192.168.0.12",
        "169.254.10.1",
        "::1",
        "fd12:3456::1",
        "fe80::1",
        "::ffff:192.168.1.5",
    ];
    for ip in local {
        assert!(is_local(ip.parse::<IpAddr>().unwrap()), "{ip} is local");
    }
    let outside = [
        "8.8.8.8",
        "100.64.0.1",
        "172.32.0.1",
        "0.0.0.0",
        "2001:db8::1",
        "::ffff:8.8.8.8",
        "::",
    ];
    for ip in outside {
        assert!(
            !is_local(ip.parse::<IpAddr>().unwrap()),
            "{ip} is not local"
        );
    }
    for host in [
        "192.168.0.12:47321",
        "127.0.0.1",
        "[fe80::1]:47321",
        "macbook.local",
        "localhost:1",
    ] {
        assert!(host_ok(host), "{host} is fine");
    }
    for host in [
        "evil.example.com",
        "evil.example.com:47321",
        "192.168.0.12:99999",
        "",
        "a..local",
    ] {
        assert!(!host_ok(host), "{host} is refused");
    }

    let (_desk, _phone, port) = listening("lan");
    assert_eq!(get(port, "/", "evil.example.com").0, 403);
    let (status, page) = get(port, "/", &format!("127.0.0.1:{port}"));
    assert_eq!(status, 200);
    assert!(page.contains("Content-Security-Policy: default-src 'none'"));
}

#[test]
fn every_request_is_logged() {
    let (desk, phone, port) = listening("logged");
    let host = format!("127.0.0.1:{port}");
    assert_eq!(get(port, "/", &host).0, 200);
    let client = paired(&phone, port, "iPhone · Safari");
    assert_eq!(client.post("/api/hello", json!({})).status, 200);
    let stranger = Client {
        port,
        id: "AAAAAAAAAAA".to_owned(),
        key: Key::random(),
    };
    assert_eq!(stranger.post("/api/hello", json!({})).status, 401);
    let forged = Client {
        key: Key::random(),
        ..client.clone()
    };
    assert_eq!(forged.post("/api/hello", json!({})).status, 401);
    assert_eq!(get(port, "/secrets", &host).0, 404);
    assert_eq!(get(port, "/", "evil.example.com").0, 403);

    let me = format!("phone:{}", client.id);
    let seen: Vec<_> = desk
        .logs()
        .into_iter()
        .map(|l| (l.caller, l.target, l.allowed, l.reason))
        .collect();
    let want = vec![
        ("phone".to_owned(), "GET /".to_owned(), true, None),
        (me.clone(), "POST /api/pair".to_owned(), true, None),
        (me.clone(), "POST /api/hello".to_owned(), true, None),
        (
            "phone".to_owned(),
            "POST /api/hello".to_owned(),
            false,
            Some("unpaired"),
        ),
        (
            me.clone(),
            "POST /api/hello".to_owned(),
            false,
            Some("sealed"),
        ),
        (
            "phone".to_owned(),
            "GET /secrets".to_owned(),
            false,
            Some("not-found"),
        ),
        ("phone".to_owned(), "GET /".to_owned(), false, Some("host")),
    ];
    assert_eq!(seen, want);
}

#[test]
fn unpairing_revokes_at_once() {
    let (desk, phone, port) = listening("revoke");
    let client = paired(&phone, port, "iPhone · Safari");
    let mut stream = client.events();
    assert_eq!(stream.next_of("hello")["name"], "iPhone · Safari");
    assert!(phone.status().devices[0].open);

    assert!(phone.unpair(&client.id).is_some());
    let bye = stream.next_of("bye");
    assert_eq!(bye["why"], "unpaired");
    assert_eq!(
        stream.next_within(Duration::from_secs(2)),
        None,
        "the stream ended"
    );
    assert_eq!(client.post("/api/hello", json!({})).status, 401);
    assert_eq!(
        client
            .post("/api/say", json!({ "text": "아직 있어?" }))
            .status,
        401
    );
    assert!(desk.said.lock().unwrap().is_empty());
    assert!(phone.status().devices.is_empty());
    assert!(phone.unpair(&client.id).is_none(), "gone already");
}
