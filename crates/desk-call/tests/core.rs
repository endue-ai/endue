//! call.* over a core (ADR 0966): the runtime alone makes calls, and hears how they go on.

use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use desk_bridge::{
    BridgeError, BridgeEvent, BridgeRequest, BridgeResponse, CallNeed, CallState, ErrorCode,
};
use desk_call::fake::FakeLine;
use desk_call::{Calls, CoreDesk, Desk, Line, Look, Options};
use desk_core::{CallsHost, Core, Roots};
use serde_json::{Value, json};

fn home() -> PathBuf {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let home = std::env::temp_dir().join(format!("desk-calls-{nanos}"));
    std::fs::create_dir_all(&home).unwrap();
    home
}

fn call(core: &Core, caller: &str, method: &str, params: Value) -> Result<Value, BridgeError> {
    let request = json!({ "id": 1, "method": method, "params": params });
    let request: BridgeRequest = serde_json::from_value(request).unwrap();
    match core.handle(caller, request) {
        BridgeResponse::BridgeSuccess(ok) => Ok(ok.result),
        BridgeResponse::BridgeFailure(failed) => Err(failed.error),
    }
}

/// Every method with parameters it takes. `pcm` is two samples.
fn methods() -> Vec<(&'static str, Value)> {
    vec![
        (
            "call.check",
            json!({ "number": "02-1234-5678", "region": "KR" }),
        ),
        (
            "call.start",
            json!({ "number": "02-1234-5678", "region": "KR" }),
        ),
        (
            "call.say",
            json!({ "call": "call-1", "line": "a", "pcm": "AAEAAQ==", "sampleRate": 24000, "last": true }),
        ),
        ("call.hush", json!({ "call": "call-1" })),
        ("call.end", json!({ "call": "call-1" })),
    ]
}

fn desk() -> (Arc<Core>, Arc<FakeLine>) {
    let core = Arc::new(Core::new(Roots { home: home() }));
    let line = Arc::new(FakeLine::default());
    let options = Options {
        every: Duration::from_millis(5),
        ..Options::default()
    };
    let desk = Arc::new(CoreDesk::new(Arc::clone(&core))) as Arc<dyn Desk>;
    let calls = Calls::new(desk, Arc::clone(&line) as Arc<dyn Line>, options);
    core.set_calls(calls as Arc<dyn CallsHost>);
    (core, line)
}

#[test]
fn calls_are_the_runtimes_alone() {
    let bare = Core::new(Roots { home: home() });
    for (method, params) in methods() {
        let none = call(&bare, "desk", method, params).unwrap_err();
        assert_eq!(none.code, ErrorCode::Unsupported, "{method} without a host");
    }
    let (core, line) = desk();
    for caller in [
        "endue.calendar",
        "agent:eris",
        "cli",
        "mcp:notes",
        "routine:daily",
    ] {
        for (method, params) in methods() {
            let refused = call(&core, caller, method, params).unwrap_err();
            assert_eq!(
                refused.code,
                ErrorCode::PermissionDenied,
                "{caller} {method}"
            );
        }
    }
    assert!(line.dialled().is_empty());
}

#[test]
fn a_call_goes_on_as_the_runtime_hears_it() {
    let (core, line) = desk();
    let events = core.events().subscribe_addressed();
    let started = call(&core, "desk", "call.start", methods()[1].1.clone()).unwrap();
    assert_eq!(started, json!({ "call": "call-1" }));
    let next = || {
        loop {
            let event = events.recv_timeout(Duration::from_secs(5)).unwrap();
            let alone = event.to.as_deref() == Some(["desk".to_owned()].as_slice());
            match event.event {
                BridgeEvent::CallChanged(e) => {
                    assert!(alone);
                    return format!("{:?} {:?} {:?}", e.data.state, e.data.pid, e.data.reason);
                }
                BridgeEvent::CallSaid(e) => {
                    assert!(alone);
                    return format!("{} {}", e.data.line, e.data.hushed);
                }
                _ => {}
            }
        }
    };
    assert_eq!(next(), format!("{:?} None None", CallState::Calling));
    let early = call(&core, "desk", "call.say", methods()[2].1.clone()).unwrap_err();
    assert_eq!(early.code, ErrorCode::NotFound);
    line.stands(Look::Talking { pid: Some(77) });
    assert_eq!(next(), "Talking Some(77) None");
    call(&core, "desk", "call.say", methods()[2].1.clone()).unwrap();
    line.out.advance(64);
    assert_eq!(next(), "a false");
    let busy = call(&core, "desk", "call.start", methods()[1].1.clone()).unwrap_err();
    assert_eq!(busy.code, ErrorCode::AlreadyExists);
    call(&core, "desk", "call.end", methods()[4].1.clone()).unwrap();
    assert_eq!(next(), "Ended None Some(Stopped)");
}

#[test]
fn a_check_dials_nothing_and_says_what_is_missing() {
    let (core, line) = desk();
    let check = |params: Value| call(&core, "desk", "call.check", params).unwrap();
    assert_eq!(check(json!({})), json!({ "needs": [] }));
    let number = json!({ "number": "0212345678", "region": "KR" });
    assert_eq!(
        check(number.clone()),
        json!({ "needs": [], "shown": "02-1234-5678" })
    );
    assert_eq!(
        check(json!({ "number": "+33 1 23 45 67 89", "region": "KR" })),
        json!({ "needs": [], "shown": "+33 1 23 45 67 89", "abroad": true })
    );
    line.lacks(vec![CallNeed::Phone, CallNeed::Voice]);
    assert_eq!(
        check(json!({ "number": "112", "region": "KR" })),
        json!({ "needs": ["phone", "voice"], "refused": "emergency" })
    );
    let missing = call(&core, "desk", "call.start", number).unwrap_err();
    assert_eq!(missing.code, ErrorCode::Unsupported);
    assert!(
        missing.message.contains("phone, voice"),
        "{}",
        missing.message
    );
    let never = call(&core, "desk", "call.start", json!({ "number": "119" })).unwrap_err();
    assert_eq!(never.code, ErrorCode::InvalidValue);
    assert!(line.dialled().is_empty());
}
