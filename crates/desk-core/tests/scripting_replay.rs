//! Acceptance tests of the app scripts' part of ADR 0960: what Eris does in Mail through the desk's
//! scripts is in the replay of her turn, as an act there is: a read with one picture, a write with
//! one before and one after, and what they show of addresses hidden. Nothing is kept where Mail has
//! no window on the screen, where its text cannot be read, or while the person records nothing.

mod common;
mod layer;

use std::sync::Arc;
use std::time::Duration;

use common::Echo;
use desk_brain::Brain;
use desk_brain_endue::HttpBrain;
use desk_computer::Rect;
use desk_computer::apps::App;
use desk_computer::ax::{Element, Node};
use desk_computer::fake::FakeComputer;
use desk_computer::screen::{Screenshot, Target, Window};
use desk_core::{BrainOptions, RefuseAll};
use desk_sys::scripting::fake::FakeScripting;
use desk_sys::scripting::{MAIL_DRAFT, MAIL_FIND};
use layer::Desk;
use serde_json::{Value, json};

const FIND: &str = "desk.apple-mail.find";
const DRAFT: &str = "desk.apple-mail.draft";
const PID: i32 = 610;

/// A computer whose Mail shows a message from an address, in a window or in none.
fn mail(window: bool, readable: bool) -> FakeComputer {
    let app = App {
        pid: PID,
        name: "Mail".into(),
        bundle_id: Some("com.apple.mail".into()),
        path: None,
        active: false,
        hidden: false,
        regular: true,
    };
    let frame = Rect::new(100.0, 50.0, 800.0, 600.0);
    let shot = Screenshot::solid(frame, 1.0, [230, 230, 230, 255]).unwrap();
    let from = Element::new("AXStaticText")
        .value("mina@ledger.example")
        .frame(Rect::new(140.0, 90.0, 200.0, 18.0));
    let tree = Node::new(Element::new("AXApplication").title("Mail")).with(vec![
        Node::new(Element::new("AXWindow").title("Inbox")).with(vec![Node::new(from)]),
    ]);
    let shown = Window {
        id: 21,
        pid: PID,
        app: "Mail".into(),
        bundle_id: Some("com.apple.mail".into()),
        title: Some("Inbox".into()),
        bounds: frame,
        layer: 0,
        on_screen: true,
        alpha: 1.0,
    };
    let screen = Screenshot::solid(Rect::new(0.0, 0.0, 1440.0, 900.0), 0.1, [9, 9, 9, 255]);
    let fake = FakeComputer::new()
        .with_apps(vec![app])
        .with_windows(if window { vec![shown] } else { Vec::new() })
        .with_screenshot(Target::MainDisplay, screen.unwrap())
        .with_screenshot(Target::Window(21), shot);
    if readable {
        fake.with_tree(PID, tree)
    } else {
        fake
    }
}

/// A desk with brain-echo, Mail's scripts and `computer`.
fn desk(tag: &str, echo: &Echo, computer: FakeComputer) -> Desk {
    let brain: Arc<dyn Brain> = Arc::new(HttpBrain::new(echo.url()).unwrap());
    let scripts = FakeScripting::new()
        .answering(&MAIL_FIND, json!({ "messages": [], "more": 0 }))
        .answering(&MAIL_DRAFT, json!({ "opened": true, "sent": false }));
    let desk = Desk::built(tag, |core, data| {
        let options = BrainOptions {
            retry: Duration::from_millis(50),
            ..BrainOptions::default()
        };
        core.with_scripting(Arc::new(scripts))
            .with_prompter(RefuseAll)
            .with_computer(Arc::new(computer))
            .with_computer_shots(data.join("shots"))
            .with_brain(brain, options)
    });
    desk.core.route_tools();
    for permission in ["brain:converse", "computer:see", "perm:manage"] {
        desk.grant("desk", json!({ "permission": permission }));
    }
    desk
}

/// The turn in which Eris runs `command`, ended.
fn turn(desk: &Desk, command: &str, args: Value) -> String {
    let call = json!({ "command": command, "args": args });
    let params = json!({ "text": format!("tool desk-run as eris: {call}"),
        "scope": { "permission": "brain:converse" } });
    let turn = desk.ok("desk", "brain.say", params)["turnId"].clone();
    loop {
        let (_, data) = desk.wait_for("brain.turn");
        let ended = ["completed", "error"].contains(&data["kind"].as_str().unwrap_or_default());
        if data["turnId"] == turn && ended {
            assert_eq!(data["kind"], "completed", "{data}");
            return turn.as_str().unwrap().to_owned();
        }
    }
}

/// The replay of `turn`, once its last step is written; none when there is none.
fn replay(desk: &Desk, turn: &str) -> Option<Value> {
    let params = json!({ "id": turn, "scope": { "permission": "computer:see" } });
    (0..20).find_map(|_| {
        let got = desk.call("desk", "computer.replays.get", params.clone());
        got.map_err(|_| std::thread::sleep(Duration::from_millis(25)))
            .ok()
    })
}

#[test]
fn what_she_does_in_mail_is_in_the_replay_of_her_turn() {
    let echo = Echo::start();
    let desk = desk("scripting-replay", &echo, mail(true, true));
    let found = turn(&desk, FIND, json!({ "unread": true }));
    let kept = replay(&desk, &found).expect("a replay of the read");
    assert_eq!(kept["replay"]["agent"], "eris");
    assert_eq!(kept["replay"]["apps"], json!(["Mail"]));
    let step = &kept["steps"][0];
    assert_eq!(step["action"], "find messages in Mail");
    assert_eq!(step["ok"], true);
    assert_eq!(step["frames"], json!([0]), "a read changes nothing to see");
    assert_eq!(kept["frames"][0]["when"], "after");
    let hidden = json!([{ "x": 40, "y": 40, "width": 200, "height": 18 }]);
    assert_eq!(kept["frames"][0]["masks"], hidden);

    let args = json!({ "to": ["mina@ledger.example"], "subject": "Quote", "body": "Attached." });
    let core = desk.core.clone();
    let yes = desk.core.events().subscribe_addressed();
    let person = std::thread::spawn(move || {
        while let Ok(delivery) = yes.recv_timeout(Duration::from_secs(10)) {
            let told = serde_json::to_value(&delivery.event).unwrap();
            if told["event"] == "perm.approval" {
                let params = json!({ "approvalId": told["data"]["approvalId"], "answer": "once",
                    "scope": { "permission": "perm:manage" } });
                layer::call(&core, "desk", "perm.approve", params).unwrap();
                return;
            }
        }
    });
    let wrote = turn(&desk, DRAFT, args);
    person.join().unwrap();
    let kept = replay(&desk, &wrote).expect("a replay of the draft");
    assert_eq!(kept["steps"][0]["action"], "write a message in Mail");
    assert_eq!(kept["steps"][0]["frames"], json!([0, 1]));
    assert_eq!(kept["frames"][0]["when"], "before");
}

#[test]
fn nothing_is_kept_without_a_window_or_a_text_to_hide_from() {
    let echo = Echo::start();
    for (tag, computer) in [
        ("scripting-replay-closed", mail(false, true)),
        ("scripting-replay-blind", mail(true, false)),
    ] {
        let desk = desk(tag, &echo, computer);
        let found = turn(&desk, FIND, json!({}));
        assert!(replay(&desk, &found).is_none(), "{tag}");
    }
}
