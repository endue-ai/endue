//! phone.* (ADR 0645): the page a paired phone opens on the local network, managed by the runtime
//! alone through the host the boot attaches (`Core::set_phone`), and `phone.changed` to the runtime.
//! #1311 (ADR 0646): the runtime alone publishes questions, tells lines and says whether a phone's
//! line answered, and `phone.line` reaches the runtime alone.

use std::sync::{Arc, Mutex};
use std::time::Duration;

use desk_bridge::{
    BridgeError, BridgeEvent, BridgeRequest, BridgeResponse, ErrorCode, PhoneAsk, PhoneDevice,
    PhonePairing, PhoneQr, PhoneState, PhoneStatus, PhoneTellKind,
};
use desk_core::{Core, PhoneHost, PhoneRefusal, Roots};
use serde_json::{Value, json};

/// A host that keeps what it was asked.
#[derive(Default)]
struct Host {
    enabled: Mutex<bool>,
    devices: Mutex<Vec<PhoneDevice>>,
    asks: Mutex<Vec<PhoneAsk>>,
    told: Mutex<Vec<(String, PhoneTellKind)>>,
    taken: Mutex<Vec<(String, bool, Option<String>)>>,
}

impl Host {
    fn status_now(&self) -> PhoneStatus {
        let enabled = *self.enabled.lock().unwrap();
        PhoneStatus {
            enabled,
            state: if enabled {
                PhoneState::Listening
            } else {
                PhoneState::Off
            },
            url: enabled.then(|| "http://192.168.0.12:47321/".to_owned()),
            problem: None,
            devices: self.devices.lock().unwrap().clone(),
            pairing: None,
        }
    }
}

impl PhoneHost for Host {
    fn status(&self) -> PhoneStatus {
        self.status_now()
    }

    fn set_enabled(&self, enabled: bool) -> PhoneStatus {
        *self.enabled.lock().unwrap() = enabled;
        self.status_now()
    }

    fn pair(&self) -> Result<PhonePairing, PhoneRefusal> {
        if !*self.enabled.lock().unwrap() {
            return Err(PhoneRefusal::NotListening);
        }
        Ok(PhonePairing {
            device_id: "Ab3kQ9-x_2a".to_owned(),
            url: "http://192.168.0.12:47321/#Ab3kQ9-x_2a.key".to_owned(),
            qr: PhoneQr {
                size: 21,
                rows: vec!["0".repeat(21); 21],
            },
            expires_at: "2026-12-12T10:05:00Z".to_owned(),
        })
    }

    fn unpair(&self, device_id: &str) -> Option<PhoneStatus> {
        let mut devices = self.devices.lock().unwrap();
        let before = devices.len();
        devices.retain(|d| d.id != device_id);
        let gone = devices.len() < before;
        drop(devices);
        gone.then(|| self.status_now())
    }

    fn asks(&self, items: Vec<PhoneAsk>) -> u64 {
        *self.asks.lock().unwrap() = items;
        1
    }

    fn tell(&self, text: &str, kind: PhoneTellKind) -> u64 {
        self.told.lock().unwrap().push((text.to_owned(), kind));
        2
    }

    fn line_taken(&self, line_id: &str, taken: bool, reply: Option<String>) -> bool {
        self.taken
            .lock()
            .unwrap()
            .push((line_id.to_owned(), taken, reply));
        line_id == "l-1"
    }
}

fn core() -> Arc<Core> {
    let home = std::env::temp_dir().join(format!(
        "desk-phone-host-{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    std::fs::create_dir_all(&home).unwrap();
    Arc::new(Core::new(Roots { home }))
}

fn call(core: &Core, caller: &str, method: &str, params: Value) -> Result<Value, BridgeError> {
    let request = json!({ "id": 1, "method": method, "params": params });
    let request: BridgeRequest = serde_json::from_value(request).unwrap();
    match core.handle(caller, request) {
        BridgeResponse::BridgeSuccess(ok) => Ok(ok.result),
        BridgeResponse::BridgeFailure(failed) => Err(failed.error),
    }
}

fn paired(id: &str) -> PhoneDevice {
    PhoneDevice {
        id: id.to_owned(),
        name: "iPhone · Safari".to_owned(),
        paired_at: "2026-12-12T10:00:00Z".to_owned(),
        seen_at: None,
        open: false,
    }
}

#[test]
fn phone_answers_the_runtime_alone() {
    let core = core();
    // No host: the desk cannot serve the page.
    let none = call(&core, "desk", "phone.status", json!({})).unwrap_err();
    assert_eq!(none.code, ErrorCode::Unsupported);

    let host = Arc::new(Host::default());
    host.devices.lock().unwrap().push(paired("Zt3kQ9-x_2a"));
    core.set_phone(host.clone());

    for caller in [
        "endue.notes",
        "agent:eris",
        "cli",
        "mcp:notes",
        "routine:daily",
    ] {
        for (method, params) in [
            ("phone.status", json!({})),
            ("phone.setEnabled", json!({ "enabled": true })),
            ("phone.pair", json!({})),
            ("phone.unpair", json!({ "deviceId": "Zt3kQ9-x_2a" })),
        ] {
            let refused = call(&core, caller, method, params).unwrap_err();
            assert_eq!(
                refused.code,
                ErrorCode::PermissionDenied,
                "{caller} {method}"
            );
        }
    }
    assert!(
        !*host.enabled.lock().unwrap(),
        "nothing a refused caller asked happened"
    );
    assert_eq!(host.devices.lock().unwrap().len(), 1);

    let status = call(&core, "desk", "phone.status", json!({})).unwrap();
    assert_eq!(status["status"]["enabled"], false);
    assert_eq!(status["status"]["state"], "off");
    assert_eq!(status["status"]["devices"][0]["id"], "Zt3kQ9-x_2a");

    // Pairing waits for the page to listen.
    let early = call(&core, "desk", "phone.pair", json!({})).unwrap_err();
    assert_eq!(early.code, ErrorCode::InvalidValue);

    let on = call(
        &core,
        "desk",
        "phone.setEnabled",
        json!({ "enabled": true }),
    )
    .unwrap();
    assert_eq!(on["status"]["state"], "listening");
    assert_eq!(on["status"]["url"], "http://192.168.0.12:47321/");

    let pairing = call(&core, "desk", "phone.pair", json!({})).unwrap();
    assert_eq!(pairing["pairing"]["qr"]["size"], 21);

    let gone = call(
        &core,
        "desk",
        "phone.unpair",
        json!({ "deviceId": "Zt3kQ9-x_2a" }),
    )
    .unwrap();
    assert_eq!(gone["status"]["devices"], json!([]));
    let again = call(
        &core,
        "desk",
        "phone.unpair",
        json!({ "deviceId": "Zt3kQ9-x_2a" }),
    );
    assert_eq!(again.unwrap_err().code, ErrorCode::NotFound);
}

#[test]
fn a_change_reaches_the_runtime_as_phone_changed() {
    let core = core();
    core.set_phone(Arc::new(Host::default()));
    let heard = core.events().subscribe_addressed();
    core.phone_changed(Some("Zt3kQ9-x_2a".to_owned()));
    let delivery = heard.recv_timeout(Duration::from_secs(2)).unwrap();
    assert_eq!(delivery.to, Some(vec!["desk".to_owned()]));
    let BridgeEvent::PhoneChanged(changed) = delivery.event else {
        panic!("not phone.changed: {:?}", delivery.event);
    };
    assert_eq!(changed.data.paired.as_deref(), Some("Zt3kQ9-x_2a"));
}

#[test]
fn eight_phones_refuse_a_ninth_pairing() {
    struct Full;
    impl PhoneHost for Full {
        fn status(&self) -> PhoneStatus {
            Host::default().status_now()
        }
        fn set_enabled(&self, _: bool) -> PhoneStatus {
            self.status()
        }
        fn pair(&self) -> Result<PhonePairing, PhoneRefusal> {
            Err(PhoneRefusal::Full)
        }
        fn unpair(&self, _: &str) -> Option<PhoneStatus> {
            None
        }
    }
    let core = core();
    core.set_phone(Arc::new(Full));
    let full = call(&core, "desk", "phone.pair", json!({})).unwrap_err();
    assert_eq!(full.code, ErrorCode::AlreadyExists);
}

#[test]
fn the_runtime_alone_publishes_questions_and_hears_lines() {
    let core = core();
    let host = Arc::new(Host::default());
    core.set_phone(host.clone());
    let asks =
        json!({ "items": [{ "id": "approval:a7", "line": "보낼까요?", "tier": 3, "code": 47 }] });
    let tell = json!({ "text": "회의가 10분 뒤에 있어요.", "kind": "feed" });
    let taken = json!({ "lineId": "l-1", "taken": true, "reply": "보냈어요." });
    for caller in ["endue.notes", "agent:eris", "cli", "routine:daily"] {
        for (method, params) in [
            ("phone.asks", asks.clone()),
            ("phone.tell", tell.clone()),
            ("phone.lineTaken", taken.clone()),
        ] {
            let refused = call(&core, caller, method, params).unwrap_err();
            assert_eq!(
                refused.code,
                ErrorCode::PermissionDenied,
                "{caller} {method}"
            );
        }
    }
    assert!(host.asks.lock().unwrap().is_empty());
    assert!(host.told.lock().unwrap().is_empty());
    assert!(host.taken.lock().unwrap().is_empty());

    let shown = call(&core, "desk", "phone.asks", asks).unwrap();
    assert_eq!(shown["open"], 1);
    assert_eq!(host.asks.lock().unwrap()[0].code, Some(47));
    let told = call(&core, "desk", "phone.tell", tell).unwrap();
    assert_eq!(told["delivered"], 2);
    assert_eq!(host.told.lock().unwrap()[0].1, PhoneTellKind::Feed);
    assert_eq!(
        call(&core, "desk", "phone.lineTaken", taken).unwrap(),
        json!({})
    );
    let late = json!({ "lineId": "l-9", "taken": false });
    assert_eq!(
        call(&core, "desk", "phone.lineTaken", late)
            .unwrap_err()
            .code,
        ErrorCode::NotFound
    );

    // A phone's line reaches the runtime alone.
    let heard = core.events().subscribe_addressed();
    core.phone_line("Zt3kQ9-x_2a", "l-2", "47");
    let delivery = heard.recv_timeout(Duration::from_secs(2)).unwrap();
    assert_eq!(delivery.to, Some(vec!["desk".to_owned()]));
    let BridgeEvent::PhoneLine(line) = delivery.event else {
        panic!("not phone.line: {:?}", delivery.event);
    };
    assert_eq!(line.data.device_id, "Zt3kQ9-x_2a");
    assert_eq!(line.data.line_id, "l-2");
    assert_eq!(line.data.text, "47");
}
