//! What is kept out of a line's words is kept out of where her acts led too, and nothing is read for an act
//! that leads nowhere.

use std::cell::Cell;

use desk_core::CHECK_COMMAND;
use serde_json::{Value, json};

use super::closing_desk::{COMPUTER, LINE, core_with, play, until_over};
use super::common::Echo;
use super::fan_brain::{Fan, fan_out};
use super::page_desk::{CHROME, CHROMES, SLACK, SLACKS, computer, me, running};
use super::rig::*;
use super::support::*;

const VAULTS: i32 = 503;

#[test]
fn nothing_is_told_of_an_act_that_led_nowhere() {
    let named = |pid: i32| Ok(reached(pid));
    let mut undone = reached(CHROMES);
    undone["done"] = json!(false);
    let page = || open("url", KORAIL);
    let rows = [
        ("look", look(), named(CHROMES)),
        ("undone", does("go", KORAIL), Ok(undone)),
        ("failed", page(), Err("no browser")),
        ("no-app", page(), Ok(json!({ "summary": "done" }))),
        ("words", page(), Ok(json!("done"))),
        ("unknown", page(), named(0)),
        ("gone", page(), named(999)),
        ("desk", switch(), named(me())),
        // An app that the desk does not know as a browser cannot tell when a page has come.
        ("no-browser", page(), named(SLACKS)),
    ];
    for (tag, act, answer) in rows {
        let eris = Eris::on(&format!("led-nowhere-{tag}"), vec![vec![act]]);
        let calls = Cell::new(0);
        eris.plays(&|_| {
            calls.set(eris.fake.calls().len());
            answer.clone()
        });
        let told = eris.read(0);
        assert!(told.get("shows").is_none(), "{tag}: {told}");
        assert!(eris.read_since(calls.get()).is_empty(), "{tag}");
    }
}

/// Eris beside a password manager, with a switch to an app to make.
fn beside_a_vault(tag: &str) -> Eris {
    let fake = computer(CHROMES, SLACKS).with_apps(vec![
        running(CHROMES, CHROMES, "Google Chrome", CHROME),
        running(CHROMES, SLACKS, "Slack", SLACK),
        running(CHROMES, VAULTS, "1Password", "com.1password.1password"),
    ]);
    Eris::with(tag, vec![vec![switch()]], fake)
}

/// Her switch to the app `pid` is told nothing of, whose window is not even read.
fn kept_out(eris: &Eris, pid: i32) {
    let told = eris.led(pid, vec![shows("secret plans", "")]);
    assert_eq!(told["outcome"], "changed");
    assert!(told.get("shows").is_none(), "{told}");
    assert!(!eris.read_since(0).contains(&pid));
}

#[test]
fn what_a_line_does_not_tell_of_is_kept_out_of_it_too() {
    let eris = beside_a_vault("led-vault");
    kept_out(&eris, VAULTS);
    // An app the person keeps out.
    let eris = beside_a_vault("led-skipped");
    eris.set("eris.context-skip", json!("com.example.other, slack"));
    kept_out(&eris, SLACKS);
    // The switch off.
    let eris = beside_a_vault("led-off");
    eris.set("eris.context", json!(false));
    kept_out(&eris, SLACKS);
    // Agents are kept to a window of Chrome's.
    let eris = beside_a_vault("led-one-window");
    let control = json!({ "permission": "computer:control" });
    grant(&eris.desk.0, COMPUTER, control.clone());
    let only = json!({ "window": 1, "scope": control });
    call(&eris.desk.0, COMPUTER, "computer.only", only).unwrap();
    kept_out(&eris, SLACKS);
}

/// The tools of the first request that say that they tell where they led.
fn saying(brain: &Fan) -> Vec<String> {
    let asked = brain.asked.lock().unwrap();
    let tools = asked[0].tools.iter().flatten();
    let saying = tools.filter(|tool| tool.description.contains(SAYS_SO));
    let mut names: Vec<String> = saying.map(|tool| tool.name.clone()).collect();
    names.sort();
    names
}

#[test]
fn the_tools_say_so_where_it_is_told() {
    let none: [&str; 0] = [];
    let eris = Eris::on("led-tools", vec![vec![switch()]]);
    eris.led(SLACKS, vec![shows("general", "")]);
    let all = ["do", "open", "switch"].map(|id| format!("endue_computer_{id}"));
    assert_eq!(saying(&eris.brain), all);

    let eris = Eris::on("led-tools-off", vec![vec![switch()]]);
    eris.set("eris.context", json!(false));
    eris.led(SLACKS, vec![shows("general", "")]);
    assert_eq!(saying(&eris.brain), none);

    // A desk with no computer.
    let echo = Echo::start();
    let brain = fan_out(&echo, vec![vec![switch()]]);
    let desk = core_with(brain.clone(), &home("led-none"), &COMMANDS, |core| core);
    play(&desk, &|id, args| match id {
        CHECK_COMMAND => Ok(checked(args)),
        _ => Ok(reached(SLACKS)),
    });
    assert_eq!(saying(&brain), none);
    let told: Value = brain.results.lock().unwrap()[0].1.clone();
    assert!(told.get("shows").is_none(), "{told}");
}

#[test]
fn a_line_that_an_app_says_is_told_nothing() {
    const ROUTINES: &str = "example.routines";
    let eris = Eris::on("led-app-line", vec![vec![switch()]]);
    let (core, deliveries) = &eris.desk;
    let scope = json!({ "permission": "brain:converse" });
    grant(core, ROUTINES, scope.clone());
    let said = json!({ "text": LINE, "scope": scope });
    let said = call(core, ROUTINES, "brain.say", said).unwrap();
    until_over((core, deliveries), &said, &|_, _| Ok(reached(SLACKS)));
    let told = eris.read(0);
    assert_eq!(told["outcome"], "changed");
    assert!(told.get("shows").is_none(), "{told}");
    // The tool is offered as ever.
    let asked = eris.brain.asked.lock().unwrap();
    let mut tools = asked[0].tools.iter().flatten();
    let offered = tools.find(|tool| tool.name == switch().0).unwrap();
    assert!(!offered.description.contains(SAYS_SO));
}
