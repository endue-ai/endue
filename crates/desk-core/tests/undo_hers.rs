//! Acceptance tests of #1316 (JV-19, ADR 0655): what Eris does for one request lands on the undo
//! stack as one group named after it; brain.undo takes her last request back and names what cannot
//! be undone, brain.acts lists what she did; a hands-free "되돌려" goes to her when her act was last.
//! A protocol run's requests are taken back as one (#1395).

mod common;
#[allow(dead_code)]
#[path = "computer/fake.rs"]
mod fake;
#[path = "undo_hers/mod.rs"]
mod her;
mod support;

use common::Echo;
use desk_bridge::ErrorCode;
use desk_computer::input::Event;
use desk_computer::keys::Key;
use desk_core::Language;
use her::*;
use serde_json::{Value, json};
use support::*;

const LINE: &str = "Tidy my windows, send Mina the notes and go dark";

fn strings(value: &Value) -> Vec<String> {
    let items = value.as_array().cloned().unwrap_or_default();
    items
        .iter()
        .map(|v| v.as_str().unwrap().to_owned())
        .collect()
}

fn undo_stack(core: &desk_core::Core, redo: bool) -> Value {
    let method = if redo { "cmd.redo" } else { "cmd.undo" };
    let scope = json!({ "permission": "cmd:invoke", "ids": ["*"] });
    call(core, "desk", method, json!({ "scope": scope })).unwrap()
}

#[test]
fn her_turn_lands_on_the_stack_as_one_group_named_after_the_request() {
    let echo = Echo::start();
    let home = home("undo-hers-group");
    let brain = script(&echo, vec![vec![TILE, SEND, SHOW, PEEK, TINT]]);
    let (core, deliveries) = core_on(brain, &home, None);
    assert_eq!(
        ask(&core, &deliveries, LINE),
        [TILE, SEND, SHOW, PEEK, TINT]
    );

    let undone = undo_stack(&core, false);
    let entry = &undone["undone"];
    assert_eq!(entry["command"], TINT, "{undone}");
    assert_eq!(entry["caller"], "agent:eris");
    assert_eq!(entry["request"], LINE);
    assert!(entry["group"].is_string(), "{entry}");
    let inverses = answer_invoked(&core, &deliveries);
    let args: Vec<Value> = inverses.iter().map(|d| d["args"]["args"].clone()).collect();
    assert_eq!(
        inverses.iter().map(|d| d["id"].clone()).collect::<Vec<_>>(),
        [json!(RESTORE), json!(RESTORE)],
        "both undoable acts are undone by one cmd.undo"
    );
    assert_eq!(
        args,
        [json!({ "what": TINT }), json!({ "what": TILE })],
        "newest first"
    );

    undo_stack(&core, true);
    let redone = answer_invoked(&core, &deliveries);
    let ids: Vec<Value> = redone.iter().map(|d| d["id"].clone()).collect();
    assert_eq!(ids, [json!(TILE), json!(TINT)], "redone oldest first");
}

#[test]
fn undo_takes_back_her_last_request_and_names_what_cannot_be_undone() {
    let echo = Echo::start();
    let home = home("undo-hers-last");
    let brain = script(&echo, vec![vec![TINT], vec![TILE, SEND, TINT]]);
    let (core, deliveries) = core_on(brain, &home, None);
    ask(&core, &deliveries, "Go dark");
    ask(&core, &deliveries, LINE);

    let undone = undo_hers(&core, false);
    assert_eq!(undone["request"], LINE, "{undone}");
    assert_eq!(strings(&undone["done"]), ["Appearance", "Tile windows"]);
    assert_eq!(strings(&undone["kept"]), ["Send message"]);
    assert_eq!(strings(&undone["invocations"]).len(), 2);
    let inverses = answer_invoked(&core, &deliveries);
    assert_eq!(inverses.len(), 2);
    assert!(inverses.iter().all(|d| d["id"] == RESTORE));

    let redone = undo_hers(&core, true);
    assert_eq!(redone["request"], LINE);
    assert_eq!(strings(&redone["done"]), ["Tile windows", "Appearance"]);
    let again = answer_invoked(&core, &deliveries);
    let ids: Vec<Value> = again.iter().map(|d| d["id"].clone()).collect();
    assert_eq!(ids, [json!(TILE), json!(TINT)]);

    // Undone again, then once more: the second goes to her request before it.
    undo_hers(&core, false);
    answer_invoked(&core, &deliveries);
    let earlier = undo_hers(&core, false);
    assert_eq!(earlier["request"], "Go dark", "{earlier}");
    assert_eq!(strings(&earlier["done"]), ["Appearance"]);
    assert!(strings(&earlier["kept"]).is_empty());
    answer_invoked(&core, &deliveries);
    let nothing = undo_hers(&core, false);
    assert!(nothing.get("request").is_none(), "{nothing}");
    assert!(strings(&nothing["done"]).is_empty());
}

#[test]
fn a_protocol_run_is_taken_back_as_one_and_done_again_in_order() {
    let echo = Echo::start();
    let home = home("undo-hers-run");
    let brain = script(&echo, vec![vec![SEND], vec![TILE], vec![SHOW], vec![TINT]]);
    let (core, deliveries) = core_on(brain, &home, None);
    ask(&core, &deliveries, "Send Mina the notes");
    // The run's three steps: the middle one changes nothing lasting.
    ask(&core, &deliveries, "Tile my windows");
    ask(&core, &deliveries, "Show the notes");
    ask(&core, &deliveries, "Go dark");

    let undone = call(&core, "desk", "brain.undo", json!({ "requests": 3 })).unwrap();
    assert_eq!(undone["request"], "Go dark", "{undone}");
    assert_eq!(strings(&undone["done"]), ["Appearance", "Tile windows"]);
    assert!(
        strings(&undone["kept"]).is_empty(),
        "the request before the run is not part of it: {undone}"
    );
    let inverses = answer_invoked(&core, &deliveries);
    let args: Vec<Value> = inverses.iter().map(|d| d["args"]["args"].clone()).collect();
    assert_eq!(args, [json!({ "what": TINT }), json!({ "what": TILE })]);

    let redo = json!({ "redo": true, "requests": 3 });
    let redone = call(&core, "desk", "brain.undo", redo).unwrap();
    assert_eq!(strings(&redone["done"]), ["Tile windows", "Appearance"]);
    let again = answer_invoked(&core, &deliveries);
    let ids: Vec<Value> = again.iter().map(|d| d["id"].clone()).collect();
    assert_eq!(
        ids,
        [json!(TILE), json!(TINT)],
        "done again in the order it ran"
    );
}

#[test]
fn later_changes_of_others_stay_unless_they_touch_the_same_thing() {
    let echo = Echo::start();
    let home = home("undo-hers-after");
    let brain = script(&echo, vec![vec![TILE], vec![TILE]]);
    let (core, deliveries) = core_on(brain, &home, None);
    ask(&core, &deliveries, "Tile my windows");
    // The person changes the appearance themselves: another command, so hers is undone around it.
    run_as_person(&core, &deliveries, TINT, json!({ "what": "mine" }));
    let undone = undo_hers(&core, false);
    assert_eq!(strings(&undone["done"]), ["Tile windows"], "{undone}");
    assert!(undone.get("after").is_none());
    answer_invoked(&core, &deliveries);
    let theirs = undo_stack(&core, false);
    assert_eq!(
        theirs["undone"]["command"], TINT,
        "theirs is still on the stack"
    );
    assert_eq!(theirs["undone"]["caller"], "desk");
    answer_invoked(&core, &deliveries);

    // Now the person tiles after her: the same command, so she undoes nothing and says why.
    ask(&core, &deliveries, "Tile them again");
    run_as_person(&core, &deliveries, TILE, json!({ "what": "mine" }));
    let blocked = undo_hers(&core, false);
    assert_eq!(blocked["request"], "Tile them again", "{blocked}");
    assert!(strings(&blocked["done"]).is_empty());
    assert_eq!(strings(&blocked["after"]), ["Tile windows"]);
    assert!(named(&deliveries, "cmd.invoked").is_empty(), "nothing ran");
}

#[test]
fn her_acts_and_what_came_after_them_go_by_their_names_in_the_desks_language() {
    let echo = Echo::start();
    let home = home("undo-hers-korean");
    let (core, deliveries) = core_on(script(&echo, vec![vec![TILE, TINT]]), &home, None);
    core.set_system_language(Language::Ko);
    ask(&core, &deliveries, LINE);
    run_as_person(&core, &deliveries, TILE, json!({ "what": "mine" }));
    let done = acts(&core)["requests"][0]["acts"].clone();
    let titles = [&done[0]["title"], &done[1]["title"]];
    // The second has no Korean name: the one it came with.
    assert_eq!(titles, ["창 정렬", "Appearance"], "{done}");
    let blocked = undo_hers(&core, false);
    assert_eq!(strings(&blocked["after"]), ["창 정렬"], "{blocked}");
}

#[test]
fn only_the_desk_undoes_hers_or_reads_her_acts() {
    let echo = Echo::start();
    let home = home("undo-hers-callers");
    let (core, _deliveries) = core_on(script(&echo, vec![]), &home, None);
    for caller in [TIDY, "agent:eris", "cli"] {
        for method in ["brain.undo", "brain.acts"] {
            let refused = call(&core, caller, method, json!({})).unwrap_err();
            assert_eq!(
                refused.code,
                ErrorCode::PermissionDenied,
                "{caller} {method}"
            );
        }
    }
}

#[test]
fn what_she_did_lists_her_acts_newest_first() {
    let echo = Echo::start();
    let home = home("undo-hers-acts");
    let brain = script(
        &echo,
        vec![vec![TINT], vec![TILE, SEND, SHOW, PEEK], vec![TILE, TINT]],
    );
    let (core, deliveries) = core_on(brain, &home, None);
    ask(&core, &deliveries, "Go dark");
    ask(&core, &deliveries, LINE);

    let listed = acts(&core);
    let requests = listed["requests"].as_array().unwrap();
    assert_eq!(requests.len(), 2, "{listed}");
    assert_eq!(requests[0]["request"], LINE);
    assert_eq!(requests[1]["request"], "Go dark");
    assert!(requests[0]["at"].is_string());
    let kinds: Vec<(Value, Value)> = requests[0]["acts"]
        .as_array()
        .unwrap()
        .iter()
        .map(|a| (a["title"].clone(), a["undo"].clone()))
        .collect();
    assert_eq!(
        kinds,
        [
            (json!("Tile windows"), json!("can")),
            (json!("Send message"), json!("cannot")),
            (json!("Show mail"), json!("nothing")),
        ],
        "read-only commands are not acts"
    );
    undo_hers(&core, false);
    answer_invoked(&core, &deliveries);
    let after = acts(&core);
    assert_eq!(after["requests"][0]["acts"][0]["undo"], "undone");
    assert_eq!(after["requests"][0]["acts"][1]["undo"], "cannot");

    // A turn the halt stopped half way is marked so.
    let turn = say(&core, "Tile and tint");
    let first = wait_for(&deliveries, "cmd.invoked");
    answer(&core, first.data());
    wait_for(&deliveries, "cmd.invoked");
    call(&core, "desk", "brain.halt", json!({})).unwrap();
    let stopped = acts(&core);
    assert_eq!(
        stopped["requests"][0]["request"], "Tile and tint",
        "{stopped}"
    );
    assert_eq!(stopped["requests"][0]["stopped"], true);
    assert_eq!(stopped["requests"][0]["acts"][0]["undo"], "can");
    assert!(stopped["requests"][1].get("stopped").is_none());
    drop(turn);
}

fn cmd_z(fake: &desk_computer::fake::FakeComputer) -> usize {
    let pressed = fake.posted().into_iter().filter(|event| {
        matches!(event, Event::KeyDown { key: Key::Char('z'), modifiers } if modifiers.command)
    });
    pressed.count()
}

#[test]
fn hands_free_undo_goes_to_her_only_when_her_act_was_last() {
    let echo = Echo::start();
    let home = home("undo-hers-voice");
    let computer = fake::fake();
    let brain = script(&echo, vec![vec![TILE]]);
    let (core, deliveries) = core_on(brain, &home, Some(computer.clone()));
    let hear = |text: &str| {
        let params = json!({ "text": text, "final": true, "lang": "ko" });
        call(&core, "desk", "voice.hear", params).unwrap()
    };
    ask(&core, &deliveries, "Tile my windows");

    let heard = hear("되돌려");
    assert_eq!(heard["heard"], "eris", "her act was last: {heard}");
    assert_eq!(heard["text"], "되돌려");
    assert_eq!(cmd_z(&computer), 0, "no ⌘Z to the front app");

    // The person scrolls hands-free: their act is last now, so "되돌려" presses ⌘Z as before.
    assert_eq!(hear("아래로")["heard"], "shown");
    let heard = hear("되돌려");
    assert_eq!(heard["heard"], "shown", "{heard}");
    assert_eq!(cmd_z(&computer), 1);
}
