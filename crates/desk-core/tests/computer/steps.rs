//! A task kept as steps by app, role and title (ADR 0851): Eris's acts in a turn are its trail,
//! the person shown once between computer.watch.start and .stop is steps (never a secure field's
//! value), and computer.steps.run does kept steps again as her acts, with her approvals, saying
//! which step's element is gone. Only the desk calls them.

use std::sync::Arc;
use std::time::{Duration, Instant};

use desk_brain_endue::HttpBrain;
use desk_bridge::ErrorCode;
use desk_computer::ax::{Element, Node, Setting};
use desk_computer::fake::{Call, FakeComputer};
use desk_computer::{Point, Rect};
use desk_core::{BrainOptions, Core};
use serde_json::{Value, json};

use super::common::Echo;
use super::fake::*;
use super::support::*;

const ERIS: &str = "agent:eris";

/// Safari's window: a Reload button, an Address field, a Go button and a password field.
fn safari() -> Node {
    let window = Node::new(Element::new("AXWindow").title("Start Page")).with(vec![
        Node::new(Element::new("AXButton").title("Reload")),
        Node::new(Element::new("AXTextField").description("Address")),
        Node::new(Element::new("AXButton").title("Go")),
        Node::new(
            Element::new("AXTextField")
                .subrole("AXSecureTextField")
                .title("Password"),
        ),
    ]);
    Node::new(Element::new("AXApplication").title("Safari")).with(vec![window])
}

const GO: Rect = Rect {
    x: 300.0,
    y: 40.0,
    width: 60.0,
    height: 30.0,
};
const ADDRESS: Rect = Rect {
    x: 20.0,
    y: 40.0,
    width: 260.0,
    height: 30.0,
};

fn safari_fake() -> Arc<FakeComputer> {
    Arc::new(
        fake_computer()
            .with_tree(412, safari())
            .with_hit(GO, Element::new("AXButton").title("Go"))
            .with_hit(ADDRESS, Element::new("AXTextField").description("Address"))
            .with_focus(Some(vec![0]), Some(vec![0, 1])),
    )
}

fn grants(core: &Core) {
    grant(core, "desk", see(None));
    grant(core, "desk", control(None));
    grant(core, ERIS, see(None));
    grant(core, ERIS, control(None));
}

/// Her stricter level, at which each of her acts waits on a card.
fn asks_every_time(core: &Core) {
    let every = json!({ "key": "eris.approvals", "value": "every" });
    call(core, "desk", "settings.set", every).unwrap();
}

fn step(act: &str, extra: Value) -> Value {
    let mut step = json!({ "act": act, "app": SAFARI, "name": "Safari" });
    if let (Some(step), Some(extra)) = (step.as_object_mut(), extra.as_object()) {
        step.extend(extra.clone());
    }
    step
}

/// How many times a watch looked at the focus so far.
fn looks(fake: &FakeComputer) -> usize {
    fake.calls()
        .iter()
        .filter(|call| matches!(call, Call::Focused))
        .count()
}

/// Wait until the watch has looked twice more, so it saw what changed.
fn looked(fake: &FakeComputer) {
    let (from, until) = (looks(fake), Instant::now() + Duration::from_secs(10));
    while looks(fake) < from + 2 {
        assert!(
            Instant::now() < until,
            "the watch did not look again within 10 s"
        );
        std::thread::sleep(Duration::from_millis(20));
    }
}

#[test]
fn erises_acts_in_a_turn_are_its_trail_of_steps_by_app_role_and_title() {
    let echo = Echo::start();
    let (home, fake) = (home("computer-trail"), safari_fake());
    let brain = Arc::new(HttpBrain::new(echo.url()).unwrap());
    let core = Arc::new(core(&home, &fake).with_brain(brain, BrainOptions::default()));
    core.route_tools();
    grant(&core, "desk", json!({ "permission": "brain:converse" }));
    grants(&core);
    let deliveries = core.events().subscribe_addressed();
    let tool = |method: &str, mut params: Value| {
        params["scope"] = control(None);
        format!("tool computer.{method} as eris: {params}")
    };
    let reload = json!({ "element": { "pid": 412, "path": [0, 0], "role": "AXButton" },
        "action": "press" });
    let calls = [
        tool("ax.perform", reload),
        tool("input.click", json!({ "x": 50.0, "y": 50.0 })),
        tool("input.type", json!({ "text": "endue.ai" })),
        tool("input.keys", json!({ "keys": ["return"] })),
    ];
    let said = json!({ "text": calls.join("\n"), "scope": { "permission": "brain:converse" } });
    let turn = call(&core, "desk", "brain.say", said).unwrap()["turnId"].clone();
    // They are small, so none waits for the person (ADR 0974).
    loop {
        let seen = wait_for(&deliveries, "brain.turn");
        if seen.data()["turnId"] == turn && seen.data()["kind"] == "completed" {
            break;
        }
    }
    let trail = |turn: &Value| {
        let params = json!({ "turn": turn, "scope": see(None) });
        call(&core, "desk", "computer.steps.trail", params).unwrap()
    };
    assert_eq!(
        trail(&turn),
        json!({ "steps": [
            step("open", json!({})),
            step("press", json!({ "role": "AXButton", "title": "Reload" })),
            step("set", json!({ "role": "AXTextField", "title": "Address", "value": "endue.ai" })),
            step("keys", json!({ "keys": ["return"] })),
        ], "left": 0 }),
        "the click into the field and the typing are one set; no step names a point"
    );
    assert_eq!(trail(&json!("t-none")), json!({ "steps": [], "left": 0 }));
    let refused = call(
        &core,
        ERIS,
        "computer.steps.trail",
        json!({ "turn": turn, "scope": see(None) }),
    );
    assert_eq!(refused.unwrap_err().code, ErrorCode::PermissionDenied);
}

#[test]
fn the_person_shown_once_is_steps_on_done_and_a_secure_value_is_never_kept() {
    let (home, fake) = (home("computer-watch"), safari_fake());
    let core = core(&home, &fake);
    grants(&core);
    fake.move_focus(Some(vec![0]), None);
    let deliveries = core.events().subscribe_addressed();
    let started = call(
        &core,
        "desk",
        "computer.watch.start",
        json!({ "scope": see(None) }),
    );
    assert_eq!(started.unwrap(), json!({ "watching": true }));
    assert_eq!(
        wait_for(&deliveries, "computer.activity").data()["state"],
        "watching"
    );
    assert!(core.computer_watching());
    looked(&fake);
    fake.move_focus(Some(vec![0]), Some(vec![0, 1]));
    looked(&fake);
    fake.type_into(412, &[0, 1], "endue.ai");
    looked(&fake);
    fake.press_at(Point::new(320.0, 50.0));
    looked(&fake);
    fake.move_focus(Some(vec![0]), Some(vec![0, 3]));
    looked(&fake);
    fake.type_into(412, &[0, 3], "hunter2");
    looked(&fake);
    fake.move_focus(Some(vec![0]), None);
    looked(&fake);

    let stop = json!({ "scope": see(None) });
    let watched = call(&core, "desk", "computer.watch.stop", stop.clone()).unwrap();
    assert_eq!(
        watched["steps"],
        json!([
            step("open", json!({})),
            step(
                "set",
                json!({ "role": "AXTextField", "title": "Address", "value": "endue.ai" })
            ),
            step("press", json!({ "role": "AXButton", "title": "Go" })),
        ])
    );
    assert_eq!(watched["left"], 1, "the password field is left");
    assert!(!watched.to_string().contains("hunter2"), "{watched}");
    let told = wait_for(&deliveries, "computer.watched");
    assert_eq!(told.data()["steps"], watched["steps"]);
    assert!(!told.event.to_string().contains("hunter2"));
    assert!(!core.computer_watching());
    let again = call(&core, "desk", "computer.watch.stop", stop).unwrap();
    assert_eq!(again["steps"], json!([]), "nothing is watched now");
    assert!(fake.acts().is_empty(), "watching acts on nothing");

    let refused = call(
        &core,
        ERIS,
        "computer.watch.start",
        json!({ "scope": see(None) }),
    );
    assert_eq!(refused.unwrap_err().code, ErrorCode::PermissionDenied);
}

#[test]
fn kept_steps_run_again_as_her_acts_and_a_gone_element_is_said() {
    let (home, fake) = (home("computer-steps-run"), safari_fake());
    let core = core(&home, &fake);
    grants(&core);
    asks_every_time(&core);
    let deliveries = core.events().subscribe_addressed();
    let steps = json!([
        step("open", json!({})),
        step("press", json!({ "role": "AXButton", "title": "Reload" })),
        step(
            "set",
            json!({ "role": "AXTextField", "title": "Address", "value": "endue.ai" })
        ),
    ]);
    let run = |steps: &Value| {
        let params = json!({ "steps": steps, "task": "skill-1", "scope": control(None) });
        call(&core, "desk", "computer.steps.run", params)
    };
    // Outside a turn of hers no app is offered; the run is one task, so its card's "Allow for
    // this task" covers the later steps.
    let (card, done) = held(&core, &deliveries, "task", || run(&steps));
    assert_eq!(card.data()["caller"], ERIS, "her act, on her card");
    assert_eq!(done.unwrap(), json!({ "done": 3 }));
    let acts = fake.acts();
    assert!(
        acts.iter()
            .any(|a| matches!(a, Call::Perform(e, _) if e.path == [0, 0])),
        "{acts:?}"
    );
    let set = Call::Set(
        desk_computer::ax::ElementRef::new(412, vec![0, 1]).expecting("AXTextField"),
        Setting::Value("endue.ai".to_owned()),
    );
    assert!(acts.contains(&set), "{acts:?}");
    assert!(
        runs(&core).iter().all(|r| r["agent"] == "eris"),
        "each act is a run of hers"
    );

    let before = fake.acts().len();
    let gone = run(&json!([step(
        "press",
        json!({ "role": "AXButton", "title": "Export" })
    )]));
    let failed = &gone.unwrap()["failed"];
    assert_eq!(failed["at"], 0);
    assert_eq!(failed["gone"], true);
    assert_eq!(failed["code"], "not_found");
    assert_eq!(
        fake.acts().len(),
        before,
        "nothing was pressed in its place"
    );

    let refused = call(
        &core,
        ERIS,
        "computer.steps.run",
        json!({ "steps": steps, "scope": control(None) }),
    );
    assert_eq!(refused.unwrap_err().code, ErrorCode::PermissionDenied);
}

#[test]
fn a_press_on_a_field_gives_it_the_keys_and_never_presses_what_is_round_it() {
    let row = Element::new("AXGroup").title("새 메시지");
    let field = Element::new("AXTextField").title("받는 사람");
    let field = field.actions(&["AXShowMenu", "AXConfirm"]);
    let row = Node::new(row.actions(&["AXPress"])).with(vec![Node::new(field)]);
    let window = Node::new(Element::new("AXWindow").title("메시지")).with(vec![row]);
    let page = Node::new(Element::new("AXApplication").title("Safari")).with(vec![window]);
    let (home, fake) = (home("computer-steps-field"), safari_fake());
    fake.show(412, page);
    let core = core(&home, &fake);
    grants(&core);
    asks_every_time(&core);
    let deliveries = core.events().subscribe_addressed();
    let steps = json!([step(
        "press",
        json!({ "role": "AXTextField", "title": "받는 사람" })
    )]);
    let (_, done) = held(&core, &deliveries, "once", || {
        let params = json!({ "steps": steps, "task": "skill-2", "scope": control(None) });
        call(&core, "desk", "computer.steps.run", params)
    });
    assert_eq!(done.unwrap(), json!({ "done": 1 }));
    let acts = fake.acts();
    let at = |path: &[u32]| {
        let on = |act: &&Call| match act {
            Call::Perform(element, _) => element.path == path,
            Call::Set(element, setting) => {
                element.path == path && *setting == Setting::Focused(true)
            }
            _ => false,
        };
        acts.iter().filter(on).count()
    };
    assert_eq!((at(&[0, 0]), at(&[0, 0, 0])), (0, 2), "{acts:?}");
}
