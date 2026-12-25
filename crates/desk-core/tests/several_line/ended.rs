//! Where the person ends it: they stop the turn, or say no to one of its acts. Nothing of the line
//! follows then, and the brain does not hear it.

use std::thread;
use std::time::{Duration, Instant};

use desk_computer::ax::{Element, Node};
use serde_json::{Value, json};

use super::desk::{COMPUTER, failed};
use super::page_desk::CHROMES;
use super::quick_desk::set_desk;
use super::rig::*;
use super::support::*;

#[test]
fn a_stop_ends_it_there_and_nothing_follows() {
    let stop = |rig: &Rig, invoked: &Value| {
        let params =
            json!({ "turnId": invoked["turn"], "scope": { "permission": "brain:converse" } });
        let stopped = call(&rig.desk.core, "desk", "brain.stop", params).unwrap();
        assert_eq!(stopped["stopped"], true);
    };
    // While an act is made, hers or the person's own, whatever it answers.
    for (at, (line, act, answer)) in [
        (
            "뒤로 가고 와이파이 꺼 줘",
            "do 501 back",
            failed("the person stopped this"),
        ),
        (
            "뒤로 가고 와이파이 꺼 줘",
            "do 501 back",
            json!({ "result": { "outcome": "changed" } }),
        ),
        (
            "와이파이 끄고 뒤로 가 줘",
            "wifi false",
            failed("the person stopped this"),
        ),
        (
            "와이파이 끄고 뒤로 가 줘",
            "wifi false",
            json!({ "result": { "done": true } }),
        ),
        // While what was opened is waited for.
        (
            "사파리 열고 새 탭 열어 줘",
            "open com.apple.Safari",
            json!({ "result": { "done": true } }),
        ),
    ]
    .into_iter()
    .enumerate()
    {
        let rig = Rig::new(&format!("several-stop-{at}"));
        let started = Instant::now();
        let turn = rig.say_but(line, &mut |_, invoked| {
            stop(&rig, invoked);
            Some(answer.clone())
        });
        assert_eq!(ran(&turn), act, "{line}: {turn:?}");
        assert!(!turn.completed && turn.said.is_empty(), "{line}: {turn:?}");
        thread::sleep(Duration::from_millis(200));
        let after = named(&rig.desk.deliveries, "brain.turn");
        assert!(
            after.is_empty(),
            "{line}: nothing follows the stop: {after:?}"
        );
        assert_eq!(rig.desk.turns(), 0, "{line}");
        assert!(started.elapsed() < Duration::from_secs(3), "{line}");
    }
}

/// An act of hers in Chrome that the person is asked about, and answers so.
fn asked(rig: &Rig, invoked: &Value, answer: &str) -> bool {
    let core = &rig.desk.core;
    let act = json!({ "element": { "pid": CHROMES, "path": [0, 0] }, "action": "press",
        "invocationId": invoked["invocationId"], "scope": { "permission": "computer:control" } });
    let press = || call(core, COMPUTER, "computer.ax.perform", act);
    held(core, &rig.desk.deliveries, answer, press).1.is_ok()
}

#[test]
fn a_no_ends_it_there() {
    let rig = Rig::new("several-no");
    let core = &rig.desk.core;
    grant(core, COMPUTER, json!({ "permission": "computer:control" }));
    set_desk(core, "eris.approvals", json!("every"));
    let node = |role: &str| Node::new(Element::new(role).title("로그인"));
    let page = node("AXWindow").with(vec![node("AXButton")]);
    rig.desk
        .computer
        .show(CHROMES, node("AXApplication").with(vec![page]));

    for (line, act, expected, said) in [
        // The first one of all: she says what she says of one alone.
        (
            "뒤로 가고 와이파이 꺼 줘",
            "do",
            "do 501 back",
            "하지 않았어요.",
        ),
        (
            "와이파이 끄고 뒤로 가고 새 탭 열어 줘",
            "do",
            "wifi false; do 501 back",
            "거기까지만 했어요.",
        ),
        (
            "와이파이 끄고 뒤로 가 줘",
            "do",
            "wifi false; do 501 back",
            "거기까지만 했어요.",
        ),
    ] {
        let turn = rig.say_but(line, &mut |command, invoked| {
            (command == act).then(|| {
                assert!(!asked(&rig, invoked, "deny"));
                failed("the person said no")
            })
        });
        assert_eq!(ran(&turn), expected, "{line}: {turn:?}");
        assert_eq!((turn.said.as_str(), turn.completed), (said, true), "{line}");
    }
    // The first of two presses in one call is made, and the second is not.
    for (done, said) in [
        (
            json!(["1 pressed Button “로그인”, changed"]),
            "거기까지만 했어요.",
        ),
        (json!([]), "누르지 않았어요."),
    ] {
        let turn = rig.say_but("로그인 누르고 결제하기 눌러 줘", &mut |_, invoked| {
            assert!(!asked(&rig, invoked, "deny"));
            let stopped = json!({ "at": 2, "why": "the person said no" });
            Some(json!({ "result": { "about": "stopped", "done": done.clone(), "stopped": stopped } }))
        });
        assert_eq!(
            (turn.said.as_str(), turn.completed),
            (said, true),
            "{turn:?}"
        );
    }
    assert_eq!(rig.desk.turns(), 0, "no turn of hers follows a no");
}
