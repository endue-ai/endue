//! An agent is told what its act changed (ADR 0897) and is stopped when it gets nowhere (ADR 0899):
//! the outcome and its line are on the answer, the run's step and the replay; the same act that did
//! nothing twice is refused before a card, and five acts in vain wait for a look.

use std::sync::Arc;

use desk_bridge::ErrorCode;
use desk_computer::ax::{Element, Node};
use desk_computer::fake::{Call, FakeComputer};
use desk_core::Core;
use serde_json::{Value, json};

use super::fake::*;
use super::support::*;

const ERIS: &str = "agent:eris";

fn page(elements: Vec<Element>) -> Node {
    let window = Node::new(Element::new("AXWindow").title("설정"));
    Node::new(Element::new("AXApplication").title("Safari")).with(vec![
        window.with(elements.into_iter().map(Node::new).collect()),
    ])
}

fn checkbox(value: &str) -> Element {
    Element::new("AXCheckBox")
        .title("알림 받기")
        .value(value)
        .actions(&["AXPress"])
}

/// Eris, whose acts wait for no card.
fn eris(tag: &str, fake: &Arc<FakeComputer>) -> Core {
    let core = core(&home(tag), fake);
    grant(&core, ERIS, control(None));
    grant(&core, ERIS, see(None));
    let never = json!({ "key": "eris.approvals", "value": "never" });
    call(&core, "desk", "settings.set", never).unwrap();
    core
}

fn press(core: &Core) -> Result<Value, desk_bridge::BridgeError> {
    let element = json!({ "pid": 412, "path": [0, 0], "role": "AXCheckBox" });
    let params = json!({ "element": element, "action": "press", "scope": control(None) });
    call(core, ERIS, "computer.ax.perform", params)
}

fn keys(core: &Core, chord: &str) -> Result<Value, desk_bridge::BridgeError> {
    let params = json!({ "keys": [chord], "scope": control(None) });
    call(core, ERIS, "computer.input.keys", params)
}

#[test]
fn a_press_says_the_checkbox_is_on_and_the_run_keeps_it() {
    let fake = Arc::new(
        fake_computer()
            .with_tree(412, page(vec![checkbox("0")]))
            .with_after(412, page(vec![checkbox("1")])),
    );
    let core = eris("computer-outcome", &fake);
    let done = press(&core).unwrap();
    assert_eq!(done["outcome"], "changed");
    assert_eq!(done["note"], "it is on");
    let run = runs(&core)
        .into_iter()
        .find(|run| run["id"] == done["runId"])
        .unwrap();
    let step = &run["raw"]["computer"]["steps"][0];
    assert_eq!(step["outcome"], "changed");
    assert_eq!(step["note"], "it is on");
    assert!(step["ms"].is_u64(), "how long it took: {step}");
}

#[test]
fn an_app_that_is_no_agents_is_told_no_outcome() {
    let fake = fake();
    let core = core(&home("computer-outcome-app"), &fake);
    grant(&core, APP, control(None));
    let done = click(&core, APP, 100.0, control(None)).unwrap();
    assert!(
        done.get("outcome").is_none() && done.get("note").is_none(),
        "{done}"
    );
}

#[test]
fn the_same_act_in_vain_is_not_sent_a_third_time() {
    let fake = Arc::new(fake_computer().with_tree(412, page(vec![checkbox("0")])));
    let core = eris("computer-vain", &fake);
    for _ in 0..2 {
        let done = press(&core).unwrap();
        assert_eq!(done["outcome"], "same");
        assert_eq!(done["note"], "it is still off");
    }
    let sent = fake.acts().len();
    let refused = press(&core).unwrap_err();
    assert_eq!(refused.code, ErrorCode::Cancelled);
    assert!(refused.message.contains("twice"), "{}", refused.message);
    assert_eq!(fake.acts().len(), sent, "it was not sent");
    // Another act may, and once something changed so may this one.
    fake.show(412, page(vec![checkbox("0")]));
    let fake = fake.as_ref();
    keys(&core, "down").unwrap();
    assert!(press(&core).is_ok(), "another act came between");
    assert!(fake.acts().len() > sent);
}

#[test]
fn five_acts_in_vain_wait_for_a_look() {
    let fake = Arc::new(fake_computer().with_tree(412, page(vec![checkbox("0")])));
    let core = eris("computer-idle", &fake);
    for chord in ["up", "down", "left", "right", "home"] {
        assert_eq!(keys(&core, chord).unwrap()["outcome"], "same");
    }
    let refused = keys(&core, "tab").unwrap_err();
    assert_eq!(refused.code, ErrorCode::Cancelled);
    assert!(
        refused.message.contains("look at the app"),
        "{}",
        refused.message
    );
    let look = json!({ "root": { "pid": 412, "path": [] }, "scope": see(None) });
    call(&core, ERIS, "computer.ax.tree", look).unwrap();
    keys(&core, "tab").unwrap();
}

#[test]
fn a_change_between_two_tries_starts_the_count_again() {
    let fake = Arc::new(fake_computer().with_tree(412, page(vec![checkbox("0")])));
    let core = eris("computer-vain-again", &fake);
    press(&core).unwrap();
    // The page changes with the next act.
    let shown = fake.tree_of(412).unwrap();
    fake.after(412, page(vec![checkbox("1")]));
    assert_eq!(keys(&core, "space").unwrap()["outcome"], "changed");
    fake.show(412, shown);
    for _ in 0..2 {
        assert_eq!(press(&core).unwrap()["outcome"], "same");
    }
    assert!(press(&core).is_err());
}

/// The readings of an app among `calls`: whether each left out what the elements offer.
fn bare(calls: &[Call]) -> Vec<bool> {
    let of = |call: &Call| match call {
        Call::Tree(_, budget) | Call::Find(_, _, budget) => Some(budget.bare),
        _ => None,
    };
    calls.iter().filter_map(of).collect()
}

#[test]
fn an_act_never_asks_what_each_control_offers_and_a_look_tells_it() {
    let fake = Arc::new(
        fake_computer()
            .with_tree(412, page(vec![checkbox("0")]))
            .with_after(412, page(vec![checkbox("1")])),
    );
    let core = eris("computer-bare", &fake);
    assert_eq!(press(&core).unwrap()["outcome"], "changed");
    let act = fake.calls();
    // Before it, and after it until the app stands still (ADR 0980).
    let read = bare(&act);
    assert!(read.len() > 2 && !read.contains(&false), "{read:?}");
    for (method, params) in [
        (
            "computer.ax.tree",
            json!({ "root": { "pid": 412, "path": [] } }),
        ),
        ("computer.ax.find", json!({ "title": "알림 받기" })),
    ] {
        let mut params = params;
        params["scope"] = see(None);
        let so_far = fake.calls().len();
        let told = call(&core, ERIS, method, params).unwrap();
        assert!(told.to_string().contains("AXPress"), "{told}");
        assert!(bare(&fake.calls()[so_far..]).contains(&false), "{method}");
    }
}
