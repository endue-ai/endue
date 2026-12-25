//! A call from dialling to hanging up over a line in memory (ADR 0966).

use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use desk_bridge::{CallChangedData, CallEnd, CallNeed, CallRefused, CallSaidData, CallState};
use desk_call::fake::FakeLine;
use desk_call::{Calls, Desk, Line, Look, Options};
use desk_core::{CallsHost, CallsRefusal};
use desk_sys::{Error, ErrorCode};

#[derive(Default)]
struct Heard {
    changed: Mutex<Vec<CallChangedData>>,
    said: Mutex<Vec<CallSaidData>>,
    logged: Mutex<Vec<(bool, String)>>,
}

impl Desk for Heard {
    fn changed(&self, data: CallChangedData) {
        self.changed.lock().unwrap().push(data);
    }

    fn said(&self, data: CallSaidData) {
        self.said.lock().unwrap().push(data);
    }

    fn log(&self, allowed: bool, what: &str) {
        self.logged.lock().unwrap().push((allowed, what.to_owned()));
    }
}

struct Phone {
    calls: Arc<Calls>,
    line: Arc<FakeLine>,
    heard: Arc<Heard>,
}

const NUMBER: &str = "02-1234-5678";

fn phone(options: Options) -> Phone {
    let (line, heard) = (Arc::new(FakeLine::default()), Arc::new(Heard::default()));
    let calls = Calls::new(
        Arc::clone(&heard) as Arc<dyn Desk>,
        Arc::clone(&line) as Arc<dyn Line>,
        options,
    );
    Phone { calls, line, heard }
}

fn quick() -> Options {
    Options {
        every: Duration::from_millis(5),
        ..Options::default()
    }
}

impl Phone {
    fn start(&self) -> String {
        self.calls.start(NUMBER, Some("KR")).unwrap()
    }

    fn states(&self) -> Vec<CallState> {
        let changed = self.heard.changed.lock().unwrap();
        changed.iter().map(|c| c.state).collect()
    }

    /// Wait until the call reached `state`; what was told of it.
    fn reaches(&self, state: CallState) -> CallChangedData {
        let until = Instant::now() + Duration::from_secs(5);
        loop {
            let changed = self.heard.changed.lock().unwrap().clone();
            if let Some(found) = changed.into_iter().rfind(|c| c.state == state) {
                return found;
            }
            assert!(Instant::now() < until, "never {state:?}");
            std::thread::sleep(Duration::from_millis(2));
        }
    }
}

#[test]
fn a_call_is_dialled_answered_spoken_in_and_hung_up() {
    let phone = phone(quick());
    let call = phone.start();
    assert_eq!(phone.line.dialled(), ["0212345678"]);
    phone.reaches(CallState::Calling);
    // Nothing is said into a call nobody answered.
    let say = |line: &str| phone.calls.say(&call, line, &[1000; 160], 16_000, true);
    assert_eq!(say("a"), Err(CallsRefusal::Unknown));
    phone.line.stands(Look::Talking { pid: Some(501) });
    assert_eq!(phone.reaches(CallState::Talking).pid, Some(501));
    say("a").unwrap();
    assert!(phone.line.out.advance(160).iter().all(|&s| s > 0.02));
    phone.calls.end(&call);
    let ended = phone.reaches(CallState::Ended);
    assert_eq!(ended.reason, Some(CallEnd::Stopped));
    assert_eq!(phone.line.hung_up(), 1);
    assert_eq!(
        phone.states(),
        [CallState::Calling, CallState::Talking, CallState::Ended]
    );
    assert_eq!(say("b"), Err(CallsRefusal::Unknown));
    // Ended already: no error, and nothing hung up again.
    phone.calls.end(&call);
    phone.calls.hush(&call);
    assert_eq!(phone.line.hung_up(), 1);
    assert_eq!(
        *phone.heard.logged.lock().unwrap(),
        [(true, "start".to_owned())]
    );
}

#[test]
fn a_line_ends_as_it_played_out_or_as_it_was_cut_off() {
    let phone = phone(quick());
    let call = phone.start();
    phone.line.stands(Look::Talking { pid: None });
    phone.reaches(CallState::Talking);
    let said = |n: usize| {
        let until = Instant::now() + Duration::from_secs(5);
        while phone.heard.said.lock().unwrap().len() < n {
            assert!(Instant::now() < until, "a line never ended");
            std::thread::sleep(Duration::from_millis(2));
        }
        let said = phone.heard.said.lock().unwrap();
        said.iter()
            .map(|s| (s.line.clone(), s.hushed))
            .collect::<Vec<_>>()
    };
    phone
        .calls
        .say(&call, "a", &[500; 160], 16_000, true)
        .unwrap();
    phone.line.out.advance(320);
    assert_eq!(said(1), [("a".to_owned(), false)]);
    phone
        .calls
        .say(&call, "b", &[500; 1600], 16_000, true)
        .unwrap();
    phone.calls.hush(&call);
    assert_eq!(said(2)[1], ("b".to_owned(), true));
    // The other side hung up in the middle of a line.
    phone
        .calls
        .say(&call, "c", &[500; 1600], 16_000, true)
        .unwrap();
    phone.line.stands(Look::Gone);
    assert_eq!(
        phone.reaches(CallState::Ended).reason,
        Some(CallEnd::HungUp)
    );
    assert_eq!(said(3)[2], ("c".to_owned(), true));
}

#[test]
fn one_call_is_on_at_a_time_and_the_next_may_follow() {
    let phone = phone(quick());
    let first = phone.start();
    let second = phone.calls.start("02-8765-4321", Some("KR"));
    assert_eq!(second, Err(CallsRefusal::Busy));
    phone.calls.end("call-99");
    phone.reaches(CallState::Calling);
    phone.calls.end(&first);
    phone.reaches(CallState::Ended);
    let next = phone.start();
    assert_ne!(first, next);
    assert_eq!(phone.line.dialled().len(), 2);
}

#[test]
fn nobody_answers_nobody_presses_and_a_call_that_never_ends() {
    let short = Duration::from_millis(40);
    for (look, reason) in [
        (Look::Calling, CallEnd::Unanswered),
        (Look::Press, CallEnd::Unpressed),
        (Look::Talking { pid: None }, CallEnd::Long),
    ] {
        let phone = phone(Options {
            every: Duration::from_millis(5),
            ringing: short,
            pressing: short,
            longest: short,
        });
        phone.start();
        phone.line.stands(look);
        assert_eq!(phone.reaches(CallState::Ended).reason, Some(reason));
        assert_eq!(phone.line.hung_up(), 1);
    }
}

#[test]
fn a_number_never_called_reaches_no_line() {
    let phone = phone(quick());
    for (number, why) in [
        ("119", CallRefused::Emergency),
        ("060-700-1234", CallRefused::Premium),
        ("1330", CallRefused::Short),
        ("소담", CallRefused::Malformed),
    ] {
        let refused = phone.calls.start(number, Some("KR"));
        assert_eq!(refused, Err(CallsRefusal::Number(why)));
        assert_eq!(phone.calls.look(number, Some("KR")).refused, Some(why));
    }
    assert!(phone.line.dialled().is_empty());
    let logged = phone.heard.logged.lock().unwrap();
    assert!(logged.iter().all(|(allowed, _)| !allowed) && logged.len() == 4);
}

#[test]
fn what_is_missing_and_a_line_that_fails_leave_no_call_on() {
    let phone = phone(quick());
    phone.line.lacks(vec![CallNeed::Voice]);
    let refused = phone.calls.start(NUMBER, Some("KR"));
    assert_eq!(refused, Err(CallsRefusal::Missing(vec![CallNeed::Voice])));
    phone.line.lacks(Vec::new());
    phone
        .line
        .fail_next(Error::new(ErrorCode::IoError, "no phone app"));
    let refused = phone.calls.start(NUMBER, Some("KR"));
    assert_eq!(
        refused,
        Err(CallsRefusal::Failed("no phone app".to_owned()))
    );
    assert_eq!(phone.line.hung_up(), 1, "the microphone is given back");
    phone.start();
}

#[test]
fn a_desk_that_goes_hangs_up() {
    let Phone { calls, line, heard } = phone(quick());
    calls.start(NUMBER, Some("KR")).unwrap();
    line.stands(Look::Talking { pid: None });
    drop(calls);
    let until = Instant::now() + Duration::from_secs(5);
    while line.hung_up() == 0 {
        assert!(Instant::now() < until, "the call stayed on");
        std::thread::sleep(Duration::from_millis(2));
    }
    drop(heard);
}
