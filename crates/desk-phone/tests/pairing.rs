//! Acceptance tests of #1278 (JV-08): the phone page is off by default, a pairing shows a QR code
//! whose URL carries the key in its fragment, and one QR code pairs one phone, for five minutes.

mod support;

use std::sync::Arc;
use std::time::{Duration, SystemTime};

use desk_bridge::PhoneState;
use desk_core::{PhoneHost, PhoneRefusal};
use desk_phone::{Options, Phone};
use serde_json::{Value, json};
use support::{Client, FakeDesk, folder, listening, options, paired};

#[test]
fn off_by_default() {
    let dir = folder("off");
    let phone = Phone::new(Arc::new(FakeDesk::default()), options(&dir));
    let status = phone.status();
    assert!(!status.enabled);
    assert_eq!(status.state, PhoneState::Off);
    assert_eq!(status.url, None);
    assert!(status.devices.is_empty());
    assert_eq!(phone.pair().unwrap_err(), PhoneRefusal::NotListening);
    assert!(
        !dir.join("phone.json").exists(),
        "nothing is written until it is switched on"
    );
}

#[test]
fn pairing_shows_a_qr_with_the_key_in_the_fragment() {
    let dir = folder("qr");
    let phone = Phone::new(Arc::new(FakeDesk::default()), options(&dir));
    let status = phone.set_enabled(true);
    assert_eq!(status.state, PhoneState::Listening);
    let base = status.url.clone().unwrap();
    assert!(
        base.starts_with("http://127.0.0.1:") && base.ends_with('/'),
        "{base}"
    );

    let pairing = phone.pair().unwrap();
    let (page, fragment) = pairing.url.split_once('#').unwrap();
    assert_eq!(page, base);
    let (id, key) = fragment.split_once('.').unwrap();
    assert_eq!(id, pairing.device_id);
    assert_eq!(id.len(), 11);
    assert_eq!(key.len(), 43, "32 bytes of unpadded base64url");

    let size = usize::try_from(pairing.qr.size).unwrap();
    assert!(size >= 21);
    assert_eq!(pairing.qr.rows.len(), size);
    assert!(
        pairing
            .qr
            .rows
            .iter()
            .all(|r| r.len() == size && r.chars().all(|c| c == '0' || c == '1'))
    );

    let ends: jiff::Timestamp = pairing.expires_at.parse().unwrap();
    let ends =
        SystemTime::UNIX_EPOCH + Duration::from_secs(u64::try_from(ends.as_second()).unwrap());
    let left = ends.duration_since(SystemTime::now()).unwrap();
    assert!(
        left > Duration::from_secs(290) && left <= Duration::from_secs(300),
        "{left:?}"
    );
    assert_eq!(phone.status().pairing.unwrap().device_id, pairing.device_id);

    // The switch is kept on this device, readable by its owner only.
    let file: Value =
        serde_json::from_slice(&std::fs::read(dir.join("phone.json")).unwrap()).unwrap();
    assert_eq!(file["enabled"], true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(dir.join("phone.json"))
            .unwrap()
            .permissions()
            .mode();
        assert_eq!(mode & 0o777, 0o600);
    }
}

#[test]
fn one_qr_pairs_one_phone() {
    let (desk, phone, port) = listening("one");
    let pairing = phone.pair().unwrap();
    let first = Client::from_pairing(port, &pairing.url);
    let answer = first.pair("iPhone · Safari");
    assert_eq!(answer.status, 200, "{answer:?}");
    assert_eq!(answer.body["type"], "hello");
    assert_eq!(answer.body["lang"], "ko");
    assert_eq!(answer.body["name"], "iPhone · Safari");

    let status = phone.status();
    assert_eq!(status.devices.len(), 1);
    assert_eq!(status.devices[0].id, pairing.device_id);
    assert_eq!(status.devices[0].name, "iPhone · Safari");
    assert_eq!(status.pairing, None, "the pairing ended once used");
    assert!(
        desk.changes
            .lock()
            .unwrap()
            .contains(&Some(pairing.device_id.clone()))
    );

    // Another phone that scanned the same code is refused, and nothing changes.
    let second = Client::from_pairing(port, &pairing.url);
    assert_eq!(second.pair("Android · Chrome").status, 401);
    assert_eq!(phone.status().devices.len(), 1);

    // The paired phone goes on with its key.
    assert_eq!(first.post("/api/hello", json!({})).status, 200);
}

#[test]
fn the_code_opens_nothing_once_a_phone_has_paired() {
    let dir = folder("code");
    let desk = Arc::new(FakeDesk::default());
    let phone = Phone::new(desk.clone(), options(&dir));
    let port = support::port_of(&phone.set_enabled(true));
    let pairing = phone.pair().unwrap();
    let client = Client::from_pairing(port, &pairing.url);
    // Before it, the code's key pairs and does nothing else.
    let seen = client.with_the_code();
    assert_eq!(seen.post("/api/hello", json!({})).status, 401);
    assert_eq!(client.pair("iPhone · Safari").status, 200);
    // Whoever kept a picture of the code has its id and its key.
    for (path, fields) in [
        ("/api/hello", json!({})),
        ("/api/say", json!({ "text": "delete it all" })),
        ("/api/stop", json!({ "turn": "t-1" })),
        ("/api/events", json!({})),
        (
            "/api/pair",
            json!({ "name": "x", "key": seen.key.to_text() }),
        ),
    ] {
        assert_eq!(seen.post(path, fields).status, 401, "{path}");
    }
    assert!(desk.said.lock().unwrap().is_empty());
    assert_eq!(client.post("/api/say", json!({ "text": "hi" })).status, 200);

    // The file holds the phone's own key and not the code's.
    let file = std::fs::read_to_string(dir.join("phone.json")).unwrap();
    assert!(file.contains(&client.key.to_text()));
    assert!(!file.contains(&client.code.to_text()));
}

#[test]
fn a_phone_brings_a_key_of_its_own_or_does_not_pair() {
    let (_desk, phone, port) = listening("own");
    let pairing = phone.pair().unwrap();
    let client = Client::from_pairing(port, &pairing.url);
    for key in [
        Value::Null,
        json!(""),
        json!("short"),
        json!(7),
        json!(client.code.to_text()),
    ] {
        let answer = client.pair_as(json!({ "name": "iPhone", "key": key }));
        assert_eq!(answer.status, 400, "{key}");
    }
    assert!(phone.status().devices.is_empty());
    // None of that used the code up. What the phone calls itself shows all it holds.
    let name = "iPhone\u{202e}\n · \u{200b}Safari\u{e0021}";
    assert_eq!(client.pair(name).status, 200);
    assert_eq!(phone.status().devices[0].name, "iPhone · Safari");
}

#[test]
fn of_phones_that_scan_one_code_at_once_one_pairs() {
    let (_desk, phone, port) = listening("race");
    let pairing = phone.pair().unwrap();
    let phones: Vec<_> = (0..8)
        .map(|n| {
            let client = Client::from_pairing(port, &pairing.url);
            std::thread::spawn(move || (client.pair(&format!("Phone {n}")).status, client))
        })
        .collect();
    let answers: Vec<_> = phones.into_iter().map(|p| p.join().unwrap()).collect();
    let (paired, refused): (Vec<_>, Vec<_>) = answers.iter().partition(|(s, _)| *s == 200);
    assert_eq!(paired.len(), 1, "{answers:?}");
    assert!(refused.iter().all(|(status, _)| *status == 401));
    assert_eq!(phone.status().devices.len(), 1);
    assert_eq!(paired[0].1.post("/api/hello", json!({})).status, 200);
    assert_eq!(refused[0].1.post("/api/hello", json!({})).status, 401);
}

#[test]
fn eight_phones_and_no_ninth() {
    let (_desk, phone, port) = listening("eight");
    for n in 0..8 {
        paired(&phone, port, &format!("Phone {n}"));
    }
    assert_eq!(phone.status().devices.len(), 8);
    assert_eq!(phone.pair().unwrap_err(), PhoneRefusal::Full);
    // Removing one makes room again.
    let first = phone.status().devices[0].id.clone();
    assert_eq!(phone.unpair(&first).unwrap().devices.len(), 7);
    assert!(phone.pair().is_ok());
}

#[test]
fn a_pairing_ends_unscanned() {
    let desk = Arc::new(FakeDesk::default());
    let options = Options {
        pairing_window: Duration::from_millis(200),
        ..options(&folder("ends"))
    };
    let phone = Phone::new(desk, options);
    let port = support::port_of(&phone.set_enabled(true));
    let pairing = phone.pair().unwrap();
    std::thread::sleep(Duration::from_millis(300));
    let late = Client::from_pairing(port, &pairing.url);
    assert_eq!(late.pair("iPhone · Safari").status, 401);
    assert_eq!(phone.status().pairing, None);
    assert!(phone.status().devices.is_empty());
}

#[test]
fn switching_off_keeps_phones_paired_and_a_restart_keeps_the_switch() {
    let dir = folder("again");
    let desk = Arc::new(FakeDesk::default());
    let phone = Phone::new(desk.clone(), options(&dir));
    let port = support::port_of(&phone.set_enabled(true));
    let client = paired(&phone, port, "iPhone · Safari");
    drop(phone);
    // A desk that starts again over the same file listens at once and knows the phone.
    let again = Phone::new(desk.clone(), options(&dir));
    let on = again.status();
    assert_eq!(on.state, PhoneState::Listening);
    let client = Client {
        port: support::port_of(&on),
        ..client
    };
    assert_eq!(client.post("/api/hello", json!({})).status, 200);
    // Off: nothing listens, the phone stays paired.
    let off = again.set_enabled(false);
    assert_eq!(off.state, PhoneState::Off);
    assert_eq!(off.devices.len(), 1);
    std::thread::sleep(Duration::from_millis(200));
    assert!(std::net::TcpStream::connect(("127.0.0.1", client.port)).is_err());
}
