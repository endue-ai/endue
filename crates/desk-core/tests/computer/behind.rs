//! Working behind the person (ADR 0830): an element's text is set without the keyboard or the
//! pointer in an app that is not in front; while the person works, an agent's click, typing or keys
//! borrows their hands only on a card, and a yes lends them for a while; an act in an app behind
//! says so on `computer.activity`, and a window that is mostly covered is pictured for the runtime.

use std::sync::mpsc::Receiver;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime};

use desk_bridge::ErrorCode;
use desk_computer::ax::{Element, ElementRef, Node, Setting};
use desk_computer::fake::{Call, FakeComputer};
use desk_computer::screen::{Screenshot, Target};
use desk_computer::{Rect, SystemClock};
use desk_core::Core;
use desk_core::Delivery;
use serde_json::{Value, json};

use super::fake::*;
use super::support::*;

const TEXTEDIT_PID: i32 = 530;

/// TextEdit's window: a text field at [0, 0].
fn textedit_tree() -> Node {
    let field = Node::new(Element::new("AXTextField").title("Amount").value("0"));
    let window = Node::new(Element::new("AXWindow").title("Receipts")).with(vec![field]);
    Node::new(Element::new("AXApplication").title("TextEdit")).with(vec![window])
}

/// Safari in front on the left; TextEdit behind, beside it (`covered` false) or under it.
fn behind(covered: bool) -> Arc<FakeComputer> {
    let x = if covered { 0.0 } else { 720.0 };
    let screen = Rect::new(0.0, 0.0, 1440.0, 900.0);
    let shot = Screenshot::solid(screen, 0.1, [20, 40, 60, 255]).unwrap();
    let picture = Screenshot::solid(Rect::new(x, 0.0, 700.0, 800.0), 0.5, [200, 200, 200, 255]);
    Arc::new(
        fake_computer()
            .with_windows(vec![
                window(7, 412, "Safari", SAFARI, 0.0),
                window(9, TEXTEDIT_PID, "TextEdit", TEXTEDIT, x),
            ])
            .with_screenshot(Target::MainDisplay, shot)
            .with_screenshot(Target::Window(9), picture.unwrap())
            .with_tree(TEXTEDIT_PID, textedit_tree())
            .with_clock(Arc::new(SystemClock::new())),
    )
}

fn field() -> Value {
    json!({ "pid": TEXTEDIT_PID, "path": [0, 0], "role": "AXTextField" })
}

fn set(core: &Core, caller: &str, value: &str) -> Result<Value, desk_bridge::BridgeError> {
    let params = json!({ "element": field(), "value": value, "scope": control(None) });
    call(core, caller, "computer.ax.set", params)
}

/// Every event the core sent so far.
fn sent(deliveries: &Receiver<Delivery>) -> Vec<Seen> {
    deliveries.try_iter().map(seen_of).collect()
}

fn seen_of(delivery: Delivery) -> Seen {
    Seen {
        to: delivery.to,
        event: serde_json::to_value(delivery.event).unwrap(),
    }
}

/// A clock the test moves.
#[derive(Clone)]
struct Moved(Arc<Mutex<SystemTime>>);

impl Moved {
    fn new() -> Self {
        Self(Arc::new(Mutex::new(SystemTime::now())))
    }
    fn advance(&self, by: Duration) {
        *self.0.lock().unwrap() += by;
    }
}

impl desk_app_host::Clock for Moved {
    fn now(&self) -> SystemTime {
        *self.0.lock().unwrap()
    }
}

#[test]
fn a_value_is_set_behind_without_a_posted_event() {
    let (home, fake) = (home("computer-behind-set"), behind(true));
    let core = core(&home, &fake);
    grant(&core, APP, control(None));
    let done = set(&core, APP, "12,400").unwrap();
    assert_eq!(done["element"]["value"], "12,400", "{done}");
    assert!(fake.posted().is_empty(), "no key or pointer event");
    let sets: Vec<_> = (fake.calls().into_iter())
        .filter(|call| matches!(call, Call::Set(..)))
        .collect();
    let expected = Call::Set(
        ElementRef::new(TEXTEDIT_PID, vec![0, 0]).expecting("AXTextField"),
        Setting::Value("12,400".to_owned()),
    );
    assert_eq!(sets, vec![expected]);
    let forward = (fake.calls().into_iter())
        .any(|call| matches!(call, Call::App(..) | Call::Launch(..) | Call::Window(..)));
    assert!(!forward, "no app or window was brought forward");
}

#[test]
fn an_agents_click_while_the_person_works_asks_to_borrow_their_hands() {
    let (home, fake) = (home("computer-behind-borrow"), behind(false));
    let core = core(&home, &fake);
    let deliveries = core.events().subscribe_addressed();
    grant(&core, MIRA, control(None));
    fake.touch();
    let (approval, denied) = held(&core, &deliveries, "deny", || {
        click(&core, MIRA, 800.0, control(None))
    });
    let preview = approval.data()["preview"]["text"]
        .as_str()
        .unwrap()
        .to_owned();
    assert!(
        preview.starts_with("borrow your mouse and keyboard: click left at (800, 100)"),
        "{preview}"
    );
    assert_eq!(denied.unwrap_err().code, ErrorCode::PermissionDenied);
    assert!(fake.posted().is_empty(), "a refused borrow posts nothing");
}

#[test]
fn a_lent_hand_covers_the_next_acts_for_a_while() {
    let (home, fake) = (home("computer-behind-lent"), behind(false));
    let clock = Moved::new();
    let core = core(&home, &fake).with_clock(Arc::new(clock.clone()));
    let deliveries = core.events().subscribe_addressed();
    grant(&core, MIRA, control(None));
    fake.touch();
    let (_, first) = held(&core, &deliveries, "once", || {
        click(&core, MIRA, 800.0, control(None))
    });
    first.unwrap();
    let after_first = fake.posted().len();
    assert!(after_first > 0);

    // Ten seconds on, the person still typing: her next click borrows nothing; only the app's own
    // approval stands, as it does for any act. (Their key comes well after her last event, which the
    // hands rule would otherwise take for the desk's own.)
    clock.advance(Duration::from_secs(10));
    std::thread::sleep(Duration::from_millis(150));
    fake.touch();
    let (approval, next) = held(&core, &deliveries, "once", || {
        click(&core, MIRA, 800.0, control(None))
    });
    let preview = approval.data()["preview"]["text"].as_str().unwrap();
    assert!(!preview.starts_with("borrow"), "{preview}");
    next.unwrap();
    assert!(fake.posted().len() > after_first);

    // Twenty seconds after her last act the lend is over: the card comes back.
    clock.advance(Duration::from_secs(21));
    std::thread::sleep(Duration::from_millis(150));
    fake.touch();
    // Another spot: the first changed nothing twice, and is not sent a third time (ADR 0899).
    let (approval, again) = held(&core, &deliveries, "deny", || {
        click(&core, MIRA, 900.0, control(None))
    });
    let preview = approval.data()["preview"]["text"].as_str().unwrap();
    assert!(
        preview.starts_with("borrow your mouse and keyboard"),
        "{preview}"
    );
    assert!(again.is_err());
}

#[test]
fn an_act_in_an_app_behind_says_so() {
    let (home, fake) = (home("computer-behind-activity"), behind(false));
    let core = core(&home, &fake);
    let deliveries = core.events().subscribe_addressed();
    grant(&core, APP, control(None));
    click(&core, APP, 800.0, control(None)).unwrap();
    let behind: Vec<Value> = (sent(&deliveries).into_iter())
        .filter(|e| e.name() == "computer.activity")
        .map(|e| e.data()["behind"].clone())
        .collect();
    assert!(!behind.is_empty());
    assert!(behind.iter().all(|b| *b == json!(true)), "{behind:?}");

    click(&core, APP, 100.0, control(None)).unwrap();
    let front: Vec<Value> = (sent(&deliveries).into_iter())
        .filter(|e| e.name() == "computer.activity")
        .map(|e| e.data()["behind"].clone())
        .collect();
    assert!(front.iter().all(Value::is_null), "{front:?}");
}

#[test]
fn a_covered_window_is_pictured_for_the_runtime() {
    for covered in [true, false] {
        let name = format!("computer-behind-picture-{covered}");
        let (home, fake) = (home(&name), behind(covered));
        let core = core(&home, &fake);
        let deliveries = core.events().subscribe_addressed();
        grant(&core, MIRA, control(None));
        let (_, done) = held(&core, &deliveries, "once", || set(&core, MIRA, "31"));
        done.unwrap();
        let told = wait_for(&deliveries, "computer.behind");
        assert_eq!(told.to, Some(vec!["desk".to_owned()]), "the runtime alone");
        let data = told.data();
        assert_eq!(data["agent"], "mira");
        assert_eq!(data["app"], "TextEdit");
        assert_eq!(data["window"], 9);
        assert_eq!(data["covered"], covered);
        if covered {
            assert!(data["picture"].as_str().is_some_and(|p| !p.is_empty()));
            assert!(data["width"].as_u64().unwrap() <= 720);
        } else {
            assert!(data.get("picture").is_none(), "{data}");
        }
    }
}
