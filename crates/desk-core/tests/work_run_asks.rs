//! What a command line in the folder waits for the person for (ADR 0892), through turns with a
//! scripted brain: what cannot be taken back, and how far a yes goes.
#![cfg(unix)]

mod support;
mod work_desk;

use serde_json::json;
use support::*;
use work_desk::lines::*;
use work_desk::*;

#[test]
fn what_cannot_be_taken_back_waits_for_the_person_and_no_is_no() {
    let desk = working("run-deny", "");
    desk.person.will_say(&[false]);
    let gone = with("rm -rf src", json!({ "why": "빌드 결과를 지워요" }));
    let (said, failed) = desk.runs(RUN, gone);
    assert!(
        failed && said.contains("the person did not let this run"),
        "{said}"
    );
    assert!(desk.app().join("src/main.rs").exists());
    let asked = desk.person.asked();
    assert_eq!(asked.len(), 1, "{asked:?}");
    assert_eq!(asked[0].0["permission"], "fs:work");

    // The person's own rules: one they deny is not asked for, one they allow neither.
    let desk = working("run-rules", "deny rm\nallow sleep; ask echo secret");
    let (said, failed) = desk.runs(RUN, line("echo a && rm -rf src"));
    assert!(failed && said.contains("the person's own rules"), "{said}");
    assert!(desk.app().join("src/main.rs").exists());
    let (said, failed) = desk.runs(RUN, line("sleep 0"));
    assert!(!failed && desk.person.asked().is_empty(), "{said}");
    desk.runs(RUN, line("echo secret plan"));
    assert_eq!(desk.person.asked().len(), 1);
    // One written so that a person cannot read it is refused unasked.
    let (said, failed) = desk.runs(RUN, line("echo a \u{202e}fdp.exe"));
    assert!(failed && said.contains("cannot see"), "{said}");
}

#[test]
fn a_yes_for_the_conversation_holds_for_the_program_or_the_host_it_was_for() {
    let desk = working("run-yes", "");
    grant(&desk.core, "desk", manage());
    let events = desk.core.events().subscribe_addressed();
    let args = |more: &str| {
        let mut args = line(&format!("true; sleep 0{more}"));
        args["why"] = json!("잠깐 기다려요");
        if CONFINED {
            args["outside"] = json!({ "hosts": ["https://registry.npmjs.org/x"] });
        }
        args
    };
    let turn = desk.begin("해봐", vec![calls(RUN, args("")), says("끝.")]);
    let card = answer(&desk, &events, "task");
    desk.end_of(&turn);
    assert!(!desk.result().1);
    assert_eq!(
        (&card["action"], &card["caller"]),
        (&json!("proc.spawn"), &json!(ERIS))
    );
    assert_eq!(
        card["preview"],
        json!({ "kind": "command", "text": "true; sleep 0" })
    );
    let work = &card["work"];
    assert_eq!(
        (&work["folder"], &work["why"]),
        (&json!(APP), &json!("잠깐 기다려요"))
    );
    assert_eq!((&work["turnId"], &card["task"]), (&turn, &turn));
    if CONFINED {
        assert_eq!(work["waits"], json!(["outside"]));
        assert_eq!(work["hosts"], json!(["registry.npmjs.org"]));
    } else {
        assert_eq!(work["waits"], json!(["unconfined"]));
        assert_eq!(card["target"], "sleep");
    }
    // The same program again, in the next turn: nobody is asked, or this would wait for good.
    let (said, failed) = desk.runs(RUN, args(".01"));
    assert!(!failed, "{said}");

    // What cannot be taken back offers no such answer, and is asked for each time.
    for _ in 0..2 {
        let turn = desk.begin("지워", vec![calls(RUN, line("rm -rf gone")), says("끝.")]);
        let card = answer(&desk, &events, "once");
        desk.end_of(&turn);
        assert_eq!(card["work"]["waits"][0], "deletes");
        assert!(
            card.get("task").is_none() && card.get("always").is_none(),
            "{card}"
        );
    }
    desk.results();
    // Another folder forgets it.
    put(&desk.home, "Project/other/a.txt", "a");
    desk.give("~/Project/other", "edit");
    let turn = desk.begin("해봐", vec![calls(RUN, args("")), says("끝.")]);
    answer(&desk, &events, "deny");
    desk.end_of(&turn);
    assert!(desk.result().1);
}
