//! The person's hands win (ADR 0784): while they use the keyboard or pointer, an act's next input
//! waits, computer.activity says `waiting`, and it goes on, as `acting`, once they let go, only
//! into the app it was allowed for. The fake tells input's age on the system clock.

use std::sync::Arc;
use std::sync::mpsc::Receiver;
use std::time::{Duration, Instant};

use desk_bridge::{BridgeEvent, ErrorCode};
use desk_computer::SystemClock;
use desk_computer::fake::FakeComputer;
use serde_json::json;

use super::fake::*;
use super::support::*;

fn touchable() -> Arc<FakeComputer> {
    Arc::new(fake_computer().with_clock(Arc::new(SystemClock::new())))
}

/// The next computer.activity state, within 10 s.
fn next_state(events: &Receiver<BridgeEvent>) -> String {
    loop {
        let event = events
            .recv_timeout(Duration::from_secs(10))
            .expect("an activity");
        let event = serde_json::to_value(event).unwrap();
        if event["event"] == "computer.activity" {
            return event["data"]["state"]
                .as_str()
                .unwrap_or_default()
                .to_owned();
        }
    }
}

#[test]
fn a_click_waits_until_the_person_lets_go() {
    let (home, fake) = (home("computer-hands"), touchable());
    let core = core(&home, &fake);
    grant(&core, APP, control(None));
    let events = core.events().subscribe();
    let start = Instant::now();
    fake.touch();
    click(&core, APP, 100.0, control(None)).unwrap();
    assert!(start.elapsed() >= Duration::from_millis(950), "it waited");
    assert_eq!(fake.posted().len(), 3);
    let states: Vec<String> = (0..4).map(|_| next_state(&events)).collect();
    assert_eq!(states, ["acting", "waiting", "acting", "done"]);
}

#[test]
fn after_the_wait_it_reaches_only_the_app_it_was_allowed_for() {
    let (home, fake) = (home("computer-hands-moved"), touchable());
    let core = core(&home, &fake);
    grant(&core, APP, control(None));
    let events = core.events().subscribe();
    fake.touch();
    std::thread::scope(|s| {
        let typing = s.spawn(|| {
            call(
                &core,
                APP,
                "computer.input.type",
                json!({ "text": "hi", "scope": control(None) }),
            )
        });
        assert_eq!(next_state(&events), "acting");
        assert_eq!(next_state(&events), "waiting");
        // While it waits, the person brings TextEdit to the front.
        fake.bring_to_front(530);
        let failed = typing.join().unwrap().unwrap_err();
        assert_eq!(failed.code, ErrorCode::Cancelled);
        assert!(failed.message.contains("TextEdit"), "{}", failed.message);
    });
    assert_eq!(next_state(&events), "failed");
    assert!(fake.typed().is_empty(), "nothing reached TextEdit");
}
