//! What is kept of an act comes once it is answered (ADR 0979): the replay's picture after it, the
//! screenshot on its run and how the window with the keys looks. An agent's next act waits until
//! they are there, two seconds at most, and whoever reads the records finds all of them. The system
//! here gives those pictures only once the test says so.

use std::sync::Arc;
use std::sync::mpsc::{self, RecvTimeoutError};
use std::time::{Duration, Instant};

use desk_bridge::{BridgeError, ErrorCode};
use desk_computer::ax::{Element, Node};
use desk_computer::fake::{Call, FakeComputer};
use desk_computer::screen::{Screenshot, Target};
use desk_computer::{Rect, SystemClock};
use desk_core::Core;
use serde_json::{Value, json};

use super::fake::*;
use super::support::*;

/// Longer than anything here takes, for what must come.
const COMES: Duration = Duration::from_secs(20);
/// How long what must not come is waited for.
const NOT: Duration = Duration::from_millis(150);
/// The person's hands are still after this.
const STILL: Duration = Duration::from_millis(1_050);
/// The person's own input is told from the act's when it comes this long after it.
const THEIRS: Duration = Duration::from_millis(400);

const WINDOW: Rect = Rect {
    x: 0.0,
    y: 0.0,
    width: 700.0,
    height: 800.0,
};

/// Safari showing `words` and an address, which a shared replay hides.
fn page(words: &str) -> Node {
    let lines = [(words, 40.0), ("minsu.kim@hanbit.example", 100.0)].map(|(words, y)| {
        let at = Rect::new(20.0, y, 300.0, 20.0);
        Node::new(Element::new("AXStaticText").value(words).frame(at))
    });
    let window = Node::new(Element::new("AXWindow").title("Safari").frame(WINDOW));
    Node::new(Element::new("AXApplication").title("Safari")).with(vec![window.with(lines.to_vec())])
}

fn painted(fake: &FakeComputer, color: [u8; 4]) {
    let picture = Screenshot::solid(WINDOW, 0.5, color).unwrap();
    fake.paint(Target::Window(7), picture);
}

/// Safari in front, with a white window.
fn safari() -> Arc<FakeComputer> {
    let fake = fake_computer()
        .with_tree(412, page("받은 편지함"))
        .with_settle(Duration::from_secs(5))
        .with_clock(Arc::new(SystemClock::new()));
    painted(&fake, [255; 4]);
    Arc::new(fake)
}

/// A core that its threads share, as the app's do, with an agent that may look and act.
fn shared(tag: &str, fake: &Arc<FakeComputer>) -> Arc<Core> {
    let home = home(tag);
    let core = Arc::new(core(&home, fake));
    core.start_connectors();
    computer_app(&core, &home);
    grant(&core, "desk", see(None));
    grant(&core, MIRA, see(None));
    grant(&core, MIRA, control(None));
    core
}

/// The person says yes to `act`. It is answered while the pictures held after it are on their way.
fn acts(
    core: &Core,
    fake: &FakeComputer,
    act: impl FnOnce() -> Result<Value, BridgeError> + Send,
) -> Value {
    let deliveries = core.events().subscribe_addressed();
    let (answered, waited) = mpsc::channel::<()>();
    std::thread::scope(|scope| {
        // Should it wait for them, they come in the end and the test says so.
        let late = scope.spawn(move || {
            let late = waited.recv_timeout(COMES) == Err(RecvTimeoutError::Timeout);
            if late {
                fake.develop();
            }
            late
        });
        let done = approved_once(core, &deliveries, act);
        drop(answered);
        assert!(!late.join().unwrap(), "it waited for the pictures after it");
        done.unwrap()
    })
}

/// A click of the agent's that leads Safari to show `words`.
fn click_to(core: &Core, fake: &FakeComputer, words: &str) -> Value {
    fake.after(412, page(words));
    acts(core, fake, || click(core, MIRA, 100.0, control(None)))
}

fn is_picture(call: &Call) -> bool {
    matches!(call, Call::Screenshot(_))
}

/// Wait until `there`.
fn until(what: &str, there: impl Fn() -> bool) {
    let until = Instant::now() + COMES;
    while !there() {
        assert!(Instant::now() < until, "{what} did not come");
        std::thread::sleep(Duration::from_millis(5));
    }
}

/// Wait until `count` pictures were asked for in all.
fn asked(fake: &FakeComputer, count: usize) {
    let so_far = || fake.calls().iter().filter(|call| is_picture(call)).count();
    until(&format!("picture {count}"), || so_far() >= count);
}

/// The replay of the act that answered `done`.
fn replay(core: &Core, done: &Value) -> Value {
    let params = json!({ "id": done["runId"], "scope": see(None) });
    call(core, "desk", "computer.replays.get", params).unwrap()
}

/// The moment of each picture of a replay with the step it is of.
fn moments(replay: &Value) -> Vec<(u64, String)> {
    let frames = replay["frames"].as_array().unwrap().iter();
    frames
        .map(|f| {
            let when = f["when"].as_str().unwrap().to_owned();
            (f["step"].as_u64().unwrap(), when)
        })
        .collect()
}

fn both(step: u64) -> [(u64, String); 2] {
    ["before", "after"].map(|when| (step, when.to_owned()))
}

/// The run of the act that answered `done`.
fn run(core: &Core, done: &Value) -> Value {
    let found = runs(core).into_iter().find(|r| r["id"] == done["runId"]);
    found.unwrap()
}

fn typing(core: &Core) -> Result<Value, BridgeError> {
    let params = json!({ "text": "곧 갈게요", "scope": control(None) });
    call(core, MIRA, "computer.input.type", params)
}

/// The address on the page, in the pixels of a picture of the window.
fn address() -> Value {
    json!([{ "x": 10, "y": 50, "width": 150, "height": 10 }])
}

#[test]
fn an_act_is_answered_before_its_pictures_are_there() {
    let fake = safari();
    let core = shared("after-answered", &fake);
    fake.hold_pictures(2);
    let done = click_to(&core, &fake, "보낸 편지함");
    assert_eq!(done["outcome"], "changed");
    let so_far = run(&core, &done);
    let step = &so_far["raw"]["computer"]["steps"][0];
    assert_eq!(
        (&step["ok"], &step["outcome"]),
        (&json!(true), &json!("changed"))
    );
    assert_eq!(so_far["state"], "done");
    for pictured in [&step["screenshot"], &so_far["deepLink"]] {
        assert!(pictured.is_null(), "its picture is not there: {pictured}");
    }
    // One picture before it is both the replay's and the one a change is told by.
    let calls = fake.calls();
    let before = calls.iter().take_while(|call| !call.is_act());
    assert_eq!(before.filter(|call| is_picture(call)).count(), 1);

    fake.develop();
    // Whoever reads the replays finds all that is kept of the act.
    let replay = replay(&core, &done);
    assert_eq!(moments(&replay), both(1));
    for frame in replay["frames"].as_array().unwrap() {
        assert_eq!(frame["masks"], address());
    }
    let whole = run(&core, &done);
    let step = &whole["raw"]["computer"]["steps"][0];
    let url = step["screenshot"].as_str().unwrap();
    assert!(url.starts_with("file://"), "{url}");
    assert_eq!(whole["deepLink"], url);
    assert!(whole["body"].as_str().unwrap().contains(url));
}

#[test]
fn the_next_act_waits_until_the_last_one_is_pictured() {
    let fake = safari();
    let core = shared("after-next", &fake);
    let ids = json!({ "permission": "cmd:invoke", "ids": ["example.computer.click"] });
    grant(&core, MIRA, ids.clone());
    let deliveries = core.events().subscribe_addressed();
    let invoke = json!({ "id": "example.computer.click", "args": {}, "scope": ids });
    call(&core, MIRA, "cmd.invoke", invoke).unwrap();
    let invocation = wait_for(&deliveries, "cmd.invoked").data()["invocationId"].clone();
    // Both clicks are of one command, so they are steps of one replay and of one run.
    let clicks = |words: &str| {
        fake.after(412, page(words));
        let params = json!({ "x": 100.0, "y": 100.0, "invocationId": invocation,
            "scope": control(None) });
        acts(&core, &fake, || {
            call(&core, APP, "computer.input.click", params)
        })
    };

    fake.hold_pictures(2);
    clicks("보낸 편지함");
    asked(&fake, 3);
    let sent = fake.posted().len();
    let done = std::thread::scope(|scope| {
        let next = scope.spawn(|| clicks("휴지통"));
        // Its own picture before it is there, and then it waits.
        asked(&fake, 4);
        std::thread::sleep(NOT);
        let now = fake.posted().len();
        fake.develop();
        assert_eq!(now, sent, "it went on before the last one was pictured");
        next.join().unwrap()
    });
    assert_eq!(fake.posted().len(), 2 * sent);
    let replay = replay(&core, &done);
    assert_eq!(moments(&replay), [both(1), both(2)].concat());
    let steps = run(&core, &done)["raw"]["computer"]["steps"].clone();
    let urls: Vec<_> = (steps.as_array().unwrap().iter())
        .map(|step| step["screenshot"].as_str().unwrap().to_owned())
        .collect();
    assert_eq!(urls.len(), 2);
    assert_ne!(urls[0], urls[1], "each step has its own");
}

#[test]
fn a_system_that_gives_no_picture_holds_the_next_act_up_for_two_seconds() {
    let fake = safari();
    let core = shared("after-hangs", &fake);
    fake.hold_pictures(2);
    let first = click_to(&core, &fake, "보낸 편지함");
    asked(&fake, 3);
    let from = Instant::now();
    let second = click_to(&core, &fake, "휴지통");
    let took = from.elapsed();
    assert!(took >= Duration::from_millis(1_900), "it waited {took:?}");

    fake.develop();
    // What the screen shows by then is not what the first act left: it keeps the picture before it,
    // and as nobody can say where the address was there, all of it is hidden when it is shared.
    let late = replay(&core, &first);
    assert_eq!(moments(&late), [(1, "before".to_owned())]);
    let whole = json!([{ "x": 0, "y": 0, "width": 350, "height": 400 }]);
    assert_eq!(late["frames"][0]["masks"], whole);
    let step = run(&core, &first)["raw"]["computer"]["steps"][0].clone();
    assert_eq!(
        (&step["ok"], &step["screenshot"]),
        (&json!(true), &Value::Null)
    );
    // The second one is whole.
    let on_time = replay(&core, &second);
    assert_eq!(moments(&on_time), both(1));
    assert_eq!(on_time["frames"][1]["masks"], address());
    assert!(run(&core, &second)["deepLink"].is_string());
}

#[test]
fn what_is_forgotten_is_not_written_after_all() {
    let fake = safari();
    let core = shared("after-forgotten", &fake);
    fake.hold_pictures(2);
    click_to(&core, &fake, "보낸 편지함");
    let all = json!({ "scope": see(None) });
    let forgot = std::thread::scope(|scope| {
        let forgets = scope.spawn(|| call(&core, "desk", "computer.replays.forget", all.clone()));
        std::thread::sleep(NOT);
        fake.develop();
        forgets.join().unwrap()
    });
    assert_eq!(forgot.unwrap()["forgot"], 1);
    let left = call(&core, "desk", "computer.replays.list", all).unwrap();
    assert_eq!(left["replays"], json!([]));
}

#[test]
fn keys_are_held_to_how_the_window_looked_when_the_act_ended() {
    let fake = safari();
    let core = shared("after-face", &fake);
    fake.hold_pictures(3);
    std::thread::scope(|scope| {
        scope.spawn(|| {
            until("the click", || !fake.posted().is_empty());
            // The person is at the computer, so how the window looks is kept too.
            std::thread::sleep(THEIRS);
            fake.touch();
            fake.show(412, page("지우와 나눈 대화"));
        });
        acts(&core, &fake, || click(&core, MIRA, 100.0, control(None)));
    });
    asked(&fake, 4);
    // They turn it to another conversation while its picture is on the way.
    fake.touch();
    painted(&fake, [30, 90, 200, 255]);
    std::thread::sleep(STILL);
    let refused = std::thread::scope(|scope| {
        let typed = scope.spawn(|| typing(&core));
        std::thread::sleep(NOT);
        fake.develop();
        typed.join().unwrap()
    });
    let refused = refused.unwrap_err();
    assert_eq!(refused.code, ErrorCode::NotFound, "{}", refused.message);
    let why = "the person used the computer";
    assert!(refused.message.contains(why), "{}", refused.message);
    assert_eq!(fake.typed(), "");
}
