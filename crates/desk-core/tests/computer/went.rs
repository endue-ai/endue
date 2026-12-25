//! What the Computer page is told of acts made so far (ADR 0900): how long each kind took, and how
//! agents' acts went in each app, with how often the person was asked first.

use std::sync::Arc;

use desk_bridge::{BridgeError, ErrorCode};
use desk_computer::ax::{Element, Node};
use desk_computer::fake::FakeComputer;
use desk_core::Core;
use serde_json::{Value, json};

use super::fake::*;
use super::reading::{PAGE, check, paged};
use super::support::*;

/// A person's app that tells nothing of its controls, by its own Korean name.
const GAME: (i32, &str) = (640, "바둑");

fn settings(on: &str) -> Node {
    let switch = Element::new("AXCheckBox")
        .title("알림 받기")
        .value(on)
        .actions(&["AXPress"]);
    let window = Node::new(Element::new("AXWindow").title("설정")).with(vec![Node::new(switch)]);
    Node::new(Element::new("AXApplication").title("Safari")).with(vec![window])
}

fn press(core: &Core, who: &str, role: &str) -> Result<Value, BridgeError> {
    let element = json!({ "pid": 412, "path": [0, 0], "role": role });
    let params = json!({ "element": element, "action": "press", "scope": control(None) });
    call(core, who, "computer.ax.perform", params)
}

/// Each app's counts, as `app: sent changed same, kept back, failed, asked allowed`.
fn apps(core: &Core) -> Vec<String> {
    let answer = check(core, PAGE).unwrap();
    let told = answer["apps"].as_array().unwrap();
    let line = |acts: &Value| {
        let n = |name: &str| acts[name].as_u64().unwrap();
        format!(
            "{}: {} {} {}, {}, {}, {} {}",
            acts["app"].as_str().unwrap(),
            n("sent"),
            n("changed"),
            n("same"),
            n("keptBack"),
            n("failed"),
            n("asked"),
            n("allowed"),
        )
    };
    told.iter().map(line).collect()
}

#[test]
fn how_long_each_kind_of_act_takes_is_told() {
    let fake = fake();
    let core = paged("computer-check-times", &fake);
    assert_eq!(check(&core, PAGE).unwrap()["times"], json!([]));
    for x in [100.0, 101.0, 102.0] {
        click(&core, APP, x, control(None)).unwrap();
    }
    let times = check(&core, PAGE).unwrap()["times"].clone();
    assert_eq!(times[0]["method"], "computer.input.click");
    assert_eq!(times[0]["count"], 3);
    assert!(times[0]["middle"].as_u64() <= times[0]["slow"].as_u64());
    // The times alone try nothing, and are told to the same page alone.
    let alone = |who: &str| {
        let params = json!({ "timesOnly": true, "scope": control(None) });
        call(&core, who, "computer.check", params).map_err(|e| e.code)
    };
    let sent = fake.posted().len();
    // An act that is no agent's is timed, and is nobody's success.
    let told = json!({ "checks": [], "times": times.clone(), "apps": [] });
    assert_eq!(alone(PAGE), Ok(told));
    assert_eq!(fake.posted().len(), sent);
    assert_eq!(alone(MIRA), Err(ErrorCode::PermissionDenied));
}

#[test]
fn what_an_agents_acts_came_to_is_counted_in_each_app() {
    let fake = Arc::new(
        fake_computer()
            .with_tree(412, settings("0"))
            .with_after(412, settings("1")),
    );
    let core = paged("computer-went", &fake);
    let deliveries = core.events().subscribe_addressed();
    let answered = |answer: &str| {
        let (_, came_to) = held(&core, &deliveries, answer, || {
            press(&core, MIRA, "AXCheckBox")
        });
        came_to
    };
    assert_eq!(answered("once").unwrap()["outcome"], "changed");
    assert_eq!(answered("once").unwrap()["outcome"], "same");
    assert_eq!(apps(&core), ["Safari: 2 1 1, 0, 0, 2 2"]);
    // A no is the person's, and not an act that failed.
    answered("deny").unwrap_err();
    assert_eq!(apps(&core), ["Safari: 2 1 1, 0, 0, 3 2"]);
    // Another control is there now: nothing goes out, and no one is asked.
    let gone = press(&core, MIRA, "AXSlider").unwrap_err();
    assert_eq!(gone.code, ErrorCode::NotFound);
    assert_eq!(apps(&core), ["Safari: 2 1 1, 1, 0, 3 2"]);
    // Nor does it count that everything is stopped.
    let stop = json!({ "scope": control(None) });
    call(&core, PAGE, "computer.stop", stop).unwrap();
    press(&core, MIRA, "AXCheckBox").unwrap_err();
    assert_eq!(apps(&core), ["Safari: 2 1 1, 1, 0, 3 2"]);
}

#[test]
fn an_act_whose_end_nothing_tells_is_sent_and_no_more() {
    let (pid, name) = GAME;
    let front = |active: &str| {
        vec![
            app(412, "Safari", SAFARI, active == "Safari"),
            app(pid, name, "kr.example.baduk", active == name),
        ]
    };
    let game = FakeComputer::new()
        .with_apps(front(name))
        .with_windows(vec![window(3, pid, name, "kr.example.baduk", 0.0)]);
    let core = paged("computer-went-unsure", &Arc::new(game));
    let never = json!({ "key": "eris.approvals", "value": "never" });
    call(&core, "desk", "settings.set", never).unwrap();
    grant(&core, "agent:eris", control(None));
    let done = click(&core, "agent:eris", 100.0, control(None)).unwrap();
    assert_eq!(done["outcome"], "unsure");
    // No card was up, so nobody was asked.
    assert_eq!(apps(&core), ["바둑: 1 0 0, 0, 0, 0 0"]);
}
