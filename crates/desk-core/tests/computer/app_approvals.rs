//! App approvals have a conversation lifetime, and pointer motion needs no card.

use std::path::Path;
use std::sync::Arc;
use std::sync::mpsc::Receiver;

use desk_brain::{Brain, ClientInfo, CreateSessionRequest};
use desk_brain_endue::HttpBrain;
use desk_bridge::ErrorCode;
use desk_computer::Rect;
use desk_computer::ax::{Element, Node};
use desk_computer::fake::FakeComputer;
use desk_core::{BrainOptions, Core, Delivery};
use serde_json::{Value, json};

use super::common::Echo;
use super::fake::*;
use super::support::*;

pub fn tool(method: &str, mut params: Value) -> String {
    params["scope"] = control(None);
    format!("tool computer.{method} as mira: {params}")
}

pub fn say(core: &Core, calls: Vec<String>) -> Value {
    call(
        core,
        "desk",
        "brain.say",
        json!({
            "text": calls.join("\n"), "scope": { "permission": "brain:converse" },
        }),
    )
    .unwrap()["turnId"]
        .clone()
}

pub fn complete(deliveries: &Receiver<Delivery>, turn: &Value) {
    loop {
        let seen = wait_for(deliveries, "brain.turn");
        if &seen.data()["turnId"] == turn && seen.data()["kind"] == "completed" {
            break;
        }
    }
}

fn status(core: &Core, caller: &str) -> Value {
    call(
        core,
        caller,
        "computer.permissions.status",
        json!({ "scope": see(None) }),
    )
    .unwrap()
}

fn click_at(x: f64) -> String {
    tool("input.click", json!({ "x": x, "y": 100.0 }))
}

#[test]
fn motion_is_free_and_an_app_allowance_survives_only_until_stop_or_a_new_conversation() {
    let echo = Echo::start();
    let (home, fake) = (home("computer-app-approval"), fake());
    let brain = Arc::new(HttpBrain::new(echo.url()).unwrap());
    let core = Arc::new(core(&home, &fake).with_brain(brain.clone(), BrainOptions::default()));
    core.route_tools();
    grant(&core, "desk", json!({ "permission": "brain:converse" }));
    grant(&core, "desk", control(None));
    grant(&core, MIRA, control(None));
    grant(&core, MIRA, see(None));
    grant(&core, APP, see(None));
    let deliveries = core.events().subscribe_addressed();

    let first = say(
        &core,
        vec![
            tool("input.move", json!({ "x": 100.0, "y": 100.0 })),
            tool("input.scroll", json!({ "dy": 2 })),
            click_at(100.0),
        ],
    );
    let card = wait_for(&deliveries, "perm.approval");
    assert_eq!(card.data()["action"], "computer.input.click");
    assert_eq!(card.data()["untilStopApp"], "Safari");
    assert_eq!(
        fake.posted().len(),
        2,
        "move and scroll happened before the first card"
    );
    approve_as_desk(&core, &card, "app");
    complete(&deliveries, &first);
    let now = status(&core, MIRA);
    assert_eq!(now["allowedApps"], json!([SAFARI]));
    assert_eq!(now["stopped"], false);
    assert!(now["accessibility"].is_boolean());
    assert!(now["screenRecording"].is_boolean());
    assert!(status(&core, APP).get("allowedApps").is_none());

    let second = say(
        &core,
        vec![
            click_at(120.0),
            click_at(900.0),
            tool(
                "input.drag",
                json!({ "from": { "x": 120.0, "y": 100.0 }, "to": { "x": 900.0, "y": 100.0 } }),
            ),
            tool("apps.quit", json!({ "pid": 412 })),
        ],
    );
    let other = wait_for(&deliveries, "perm.approval");
    assert_eq!(other.data()["untilStopApp"], "TextEdit");
    assert_eq!(fake.posted().len(), 8, "the next turn's Safari click ran");
    approve_as_desk(&core, &other, "deny");
    let drag = wait_for(&deliveries, "perm.approval");
    assert_eq!(drag.data()["action"], "computer.input.drag");
    assert_eq!(
        drag.data()["target"],
        "Safari (com.apple.Safari) to TextEdit (com.apple.TextEdit)"
    );
    assert!(drag.data()["untilStopApp"].is_null());
    assert!(drag.data()["task"].is_null());
    approve_as_desk(&core, &drag, "deny");
    let quit = wait_for(&deliveries, "perm.approval");
    assert_eq!(quit.data()["action"], "computer.apps.quit");
    assert!(quit.data()["untilStopApp"].is_null());
    assert!(quit.data()["task"].is_null());
    approve_as_desk(&core, &quit, "deny");
    complete(&deliveries, &second);
    assert_eq!(fake.running().len(), 2);

    call(
        &core,
        "desk",
        "computer.stop",
        json!({ "scope": control(None) }),
    )
    .unwrap();
    assert_eq!(status(&core, MIRA)["allowedApps"], json!([]));
    assert_eq!(status(&core, MIRA)["stopped"], true);
    let stopped = call(
        &core,
        MIRA,
        "computer.input.scroll",
        json!({ "dy": 2, "scope": control(None) }),
    );
    assert_eq!(stopped.unwrap_err().code, ErrorCode::Cancelled);
    core.resume_computer();
    let again = say(&core, vec![click_at(100.0)]);
    let fresh = wait_for(&deliveries, "perm.approval");
    assert_eq!(fresh.data()["untilStopApp"], "Safari");
    approve_as_desk(&core, &fresh, "app");
    complete(&deliveries, &again);

    let new = brain
        .create_session(&CreateSessionRequest {
            title: None,
            client: ClientInfo {
                name: "test".to_owned(),
                version: "0".to_owned(),
            },
        })
        .unwrap();
    core.open_session(&new.id).unwrap();
    assert_eq!(status(&core, MIRA)["allowedApps"], json!([]));
    let last = say(&core, vec![click_at(100.0)]);
    let fresh = wait_for(&deliveries, "perm.approval");
    assert_eq!(fresh.data()["untilStopApp"], "Safari");
    approve_as_desk(&core, &fresh, "deny");
    complete(&deliveries, &last);
}

#[test]
fn a_scroll_with_no_point_checks_the_real_pointer_app() {
    let (home, fake) = (home("computer-scroll-target"), fake());
    let core = core(&home, &fake);
    grant(&core, APP, control(None));
    grant(&core, MIRA, control(Some(&[SAFARI])));
    call(
        &core,
        APP,
        "computer.input.move",
        json!({
            "x": 900.0, "y": 100.0, "scope": control(None),
        }),
    )
    .unwrap();
    let before = fake.posted().len();
    let acted = call(
        &core,
        MIRA,
        "computer.input.scroll",
        json!({
            "dy": 2, "scope": control(Some(&[SAFARI])),
        }),
    );
    assert_eq!(acted.unwrap_err().code, ErrorCode::PermissionDenied);
    assert_eq!(fake.posted().len(), before);
}

/// A core with Mira on an echo brain that may act on the computer, for turns of its own.
fn in_turns(tag: &str, fake: &Arc<FakeComputer>, echo: &Echo) -> Arc<Core> {
    let brain = Arc::new(HttpBrain::new(echo.url()).unwrap());
    let core = Arc::new(core(&home(tag), fake).with_brain(brain, BrainOptions::default()));
    core.route_tools();
    grant(&core, "desk", json!({ "permission": "brain:converse" }));
    grant(&core, MIRA, control(None));
    grant(&core, MIRA, see(None));
    core
}

#[test]
fn an_app_allowed_until_stop_still_asks_before_a_costly_button() {
    let echo = Echo::start();
    let button = |title: &str| Element::new("AXButton").title(title);
    let fake = Arc::new(
        fake_computer()
            .with_hit(Rect::new(0.0, 50.0, 200.0, 100.0), button("삭제"))
            .with_hit(Rect::new(200.0, 50.0, 200.0, 100.0), button("새로 고침")),
    );
    let core = in_turns("computer-allowed-costly", &fake, &echo);
    let deliveries = core.events().subscribe_addressed();
    let turn = say(
        &core,
        vec![click_at(300.0), click_at(310.0), click_at(100.0)],
    );
    let card = wait_for(&deliveries, "perm.approval");
    assert_eq!(card.data()["untilStopApp"], "Safari");
    assert!(card.data().get("risk").is_none());
    approve_as_desk(&core, &card, "app");
    // The second click asks nothing; the one on 삭제 does, and no answer covers the next.
    let costly = wait_for(&deliveries, "perm.approval");
    assert_eq!(costly.data()["risk"], "delete");
    assert!(costly.data()["untilStopApp"].is_null() && costly.data()["task"].is_null());
    let ran = fake.posted().len();
    approve_as_desk(&core, &costly, "deny");
    complete(&deliveries, &turn);
    assert_eq!(
        (ran, fake.posted().len()),
        (6, 6),
        "two clicks, not the third"
    );
}

#[test]
fn what_an_agent_says_an_icon_costs_asks_under_an_allowance_and_takes_no_card_away() {
    let echo = Echo::start();
    let fake = Arc::new(
        fake_computer()
            .with_hit(Rect::new(0.0, 50.0, 200.0, 100.0), Element::new("AXButton"))
            .with_hit(
                Rect::new(200.0, 50.0, 200.0, 100.0),
                Element::new("AXButton").title("삭제"),
            ),
    );
    let core = in_turns("computer-allowed-icon", &fake, &echo);
    let deliveries = core.events().subscribe_addressed();
    let says = |x: f64, costs: &str| {
        let at = json!({ "x": x, "y": 100.0, "costs": costs });
        tool("input.click", at)
    };
    let calls = vec![
        click_at(100.0),
        click_at(110.0),
        says(120.0, "send"),
        says(300.0, "agree"),
    ];
    let turn = say(&core, calls);
    let card = wait_for(&deliveries, "perm.approval");
    assert!(card.data().get("risk").is_none(), "nothing says so yet");
    approve_as_desk(&core, &card, "app");
    let icon = wait_for(&deliveries, "perm.approval");
    assert_eq!(icon.data()["risk"], "send");
    assert!(icon.data()["untilStopApp"].is_null() && icon.data()["task"].is_null());
    let ran = fake.posted().len();
    approve_as_desk(&core, &icon, "deny");
    let dearer = wait_for(&deliveries, "perm.approval");
    assert_eq!(dearer.data()["risk"], "delete", "the button says more");
    approve_as_desk(&core, &dearer, "deny");
    complete(&deliveries, &turn);
    assert_eq!((ran, fake.posted().len()), (6, 6));
}

#[test]
fn an_app_allowed_until_stop_still_asks_before_it_is_quit_by_a_chord_or_its_menu() {
    let echo = Echo::start();
    let item = |title: &str| Node::new(Element::new("AXMenuItem").title(title));
    let menu =
        Node::new(Element::new("AXMenuBar")).with(vec![item("새로운 탭"), item("Safari 종료")]);
    let root = Node::new(Element::new("AXApplication").title("Safari")).with(vec![menu]);
    let fake = Arc::new(fake_computer().with_tree(412, root));
    let core = in_turns("computer-allowed-quit", &fake, &echo);
    let deliveries = core.events().subscribe_addressed();
    let keys = |chord: &str| tool("input.keys", json!({ "keys": [chord] }));
    let choose = |n: u32| {
        let element = json!({ "pid": 412, "path": [0, n], "role": "AXMenuItem" });
        tool(
            "ax.perform",
            json!({ "element": element, "action": "press" }),
        )
    };
    let calls = [
        keys("cmd+t"),
        choose(0),
        keys("cmd+q"),
        keys("alt+f4"),
        choose(1),
    ];
    let turn = say(&core, calls.to_vec());
    let card = wait_for(&deliveries, "perm.approval");
    approve_as_desk(&core, &card, "app");
    let mut ran = Vec::new();
    for shown in ["cmd+q", "option+f4", "Safari 종료"] {
        let card = wait_for(&deliveries, "perm.approval");
        ran.push(fake.posted().len());
        let text = card.data()["preview"]["text"].as_str().unwrap();
        assert!(text.contains(shown), "{text}");
        assert!(card.data()["untilStopApp"].is_null() && card.data()["task"].is_null());
        approve_as_desk(&core, &card, "deny");
    }
    complete(&deliveries, &turn);
    assert!(ran[0] > 0 && fake.posted().len() == ran[0], "cmd+t alone");
}

#[test]
fn choosing_one_window_takes_back_what_was_allowed_for_the_whole_computer() {
    const PAGE: &str = "endue.computer";
    let echo = Echo::start();
    let fake = fake();
    let core = in_turns("computer-allowed-only", &fake, &echo);
    let app = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/computer");
    assert!(core.install_app(&app, true).built_in);
    grant(&core, "desk", app_manage());
    set_enabled(&core, PAGE, true);
    grant(&core, PAGE, control(None));
    let deliveries = core.events().subscribe_addressed();
    let first = say(&core, vec![click_at(100.0)]);
    let card = wait_for(&deliveries, "perm.approval");
    approve_as_desk(&core, &card, "app");
    complete(&deliveries, &first);
    assert_eq!(status(&core, MIRA)["allowedApps"], json!([SAFARI]));
    let only = json!({ "window": 7, "scope": control(None) });
    call(&core, PAGE, "computer.only", only).unwrap();
    assert_eq!(status(&core, MIRA)["allowedApps"], json!([]));
    let again = say(&core, vec![click_at(101.0)]);
    let card = wait_for(&deliveries, "perm.approval");
    approve_as_desk(&core, &card, "deny");
    complete(&deliveries, &again);
}
