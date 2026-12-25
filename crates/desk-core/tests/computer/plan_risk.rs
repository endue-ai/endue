//! A plan covers what its card said it costs and no more (ADR 0885, ADR 0896): the card carries the
//! dearest of its steps, and a listed step that would cost more by the time it comes asks again.

use std::sync::Arc;

use desk_computer::ax::{Element, Node};
use desk_computer::fake::FakeComputer;
use serde_json::{Value, json};

use super::fake::*;
use super::plan::{desk_with, play, tool};

const TERMINAL: &str = "com.apple.Terminal";

fn plan(pid: i32, steps: Value) -> String {
    tool("plan", json!({ "pid": pid, "steps": steps }))
}

fn keys(chord: &str) -> String {
    tool("input.keys", json!({ "keys": [chord] }))
}

#[test]
fn a_plan_that_runs_a_line_says_so_and_its_step_asks_no_more() {
    let fake = Arc::new(
        FakeComputer::new()
            .with_apps(vec![app(700, "Terminal", TERMINAL, true)])
            .with_windows(vec![window(3, 700, "Terminal", TERMINAL, 0.0)]),
    );
    let (_echo, core, deliveries) = desk_with(&fake, "plan-risk");
    let steps = json!([{ "text": "ls -la\n" }, { "keys": ["cmd+k"] }]);
    let lines = [
        plan(700, steps),
        tool("input.type", json!({ "text": "ls -la\n" })),
        keys("cmd+k"),
    ];
    let played = play(&core, &deliveries, &lines, |_| "once");
    assert_eq!(played.cards.len(), 1, "{:?}", played.cards);
    assert_eq!(played.cards[0]["risk"], "run");
    assert!(
        played.results.iter().all(|r| r["ok"] == true),
        "{:?}",
        played.results
    );
}

#[test]
fn a_listed_step_that_became_costly_asks_again() {
    let button = Element::new("AXButton").title("삭제");
    let window = Node::new(Element::new("AXWindow").title("Start Page"));
    let tree = Node::new(Element::new("AXApplication").title("Safari"))
        .with(vec![window.with(vec![Node::new(button)])]);
    let fake = Arc::new(fake_computer().with_tree(412, tree));
    let (_echo, core, deliveries) = desk_with(&fake, "plan-risk-more");
    let lines = [
        plan(412, json!([{ "keys": ["tab"] }, { "keys": ["return"] }])),
        keys("tab"),
        keys("return"),
    ];
    let focused = Arc::clone(&fake);
    let played = play(&core, &deliveries, &lines, |card| {
        if card["action"] == "computer.plan" {
            // Tab lands on a button that deletes, which this card knew nothing of.
            focused.move_focus(Some(vec![0]), Some(vec![0, 0]));
            "once"
        } else {
            "deny"
        }
    });
    let asked: Vec<&Value> = played.cards.iter().map(|card| &card["action"]).collect();
    assert_eq!(asked, ["computer.plan", "computer.input.keys"]);
    assert!(played.cards[0].get("risk").is_none());
    assert_eq!(played.cards[1]["risk"], "delete");
    assert_eq!(played.results[2]["ok"], false, "{:?}", played.results);
}
