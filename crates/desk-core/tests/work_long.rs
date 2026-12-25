//! Long work in a folder (ADR 0893): a request there may take as many calls and tokens as the person
//! set, she reads shortly before the end that little is left, and at the end she says how far she
//! got, without tools.

mod support;
mod work_desk;

use desk_core::MAX_STEPS;
use serde_json::{Value, json};
use support::*;
use work_desk::*;

const SO_FAR: &str = "I read some of it. The rest is left; say so and I go on.";

fn set(desk: &Desk, key: &str, value: Value) {
    let params = json!({ "key": key, "value": value });
    call(&desk.core, "desk", "settings.set", params).unwrap();
}

/// `count` calls, each of its own, one answer after another.
fn reads(count: usize) -> Vec<Move> {
    let read = |n| calls("desk_work_read", json!({ "path": "README.md", "from": n }));
    (1..=count).map(read).collect()
}

fn then(mut moves: Vec<Move>, last: Move) -> Vec<Move> {
    moves.push(last);
    moves
}

/// The words of a turn's steps, joined.
fn words(steps: &[Value]) -> String {
    steps.iter().filter_map(|s| s["text"].as_str()).collect()
}

/// Which of the results name what is left, and what they say of it.
fn warned(desk: &Desk) -> (usize, Vec<(usize, String)>) {
    let results = desk.results();
    let mut said = Vec::new();
    for (at, result) in results.iter().enumerate() {
        let text = result.output.as_str().unwrap_or_default();
        if let Some(found) = text.find("[This request has") {
            said.push((at + 1, text[found..].to_owned()));
        }
    }
    (results.len(), said)
}

/// What her last request to the brain said before the person's line, which came without tools.
fn last_words(desk: &Desk) -> String {
    let turns = desk.brain.turns.lock().unwrap();
    let last = turns.last().unwrap();
    assert_eq!(last.tools, None);
    assert_eq!(last.message.content.last().unwrap().text, "go through it");
    last.message.content[0].text.clone()
}

#[test]
fn a_request_in_a_folder_ends_at_the_calls_the_person_set() {
    let desk = desk("work-long-steps");
    desk.give(APP, "read");
    set(&desk, "eris.work-steps", json!(MAX_STEPS + 10));
    let moves = then(reads(MAX_STEPS + 11), says(SO_FAR));
    let steps = desk.say("go through it", moves);
    assert_eq!(steps.last().unwrap()["kind"], "completed");
    assert_eq!(words(&steps), SO_FAR);
    let (made, said) = warned(&desk);
    assert_eq!(made, MAX_STEPS + 10);
    // Once, at nine tenths, and never again.
    assert_eq!(said.len(), 1, "{said:?}");
    assert_eq!(said[0].0, 54);
    assert!(said[0].1.contains("6 more calls"), "{}", said[0].1);
    let asked = last_words(&desk);
    assert!(
        asked.contains("no more tools") && asked.contains("60 calls"),
        "{asked}"
    );

    // Told to go on, she has them all again.
    let steps = desk.say("go on", then(reads(MAX_STEPS + 5), says("Done.")));
    assert_eq!(words(&steps), "Done.");
    assert_eq!(desk.results().len(), MAX_STEPS + 5);
}

#[test]
fn a_number_the_person_never_set_is_the_usual_one() {
    let desk = desk("work-long-usual");
    desk.give(APP, "read");
    // What the setting refuses, or an old file holds, does not end her work at once.
    set(&desk, "eris.work-steps", json!("many"));
    let steps = desk.say("go through it", then(reads(120), says("Done.")));
    assert_eq!(words(&steps), "Done.");
    assert_eq!(warned(&desk), (120, Vec::new()));
    set(&desk, "eris.work-steps", json!(1));
    desk.say("go through it", then(reads(11), says(SO_FAR)));
    assert_eq!(warned(&desk).0, 10, "ten is the least");
}

#[test]
fn a_request_ends_at_the_tokens_the_person_set_when_the_brain_counts_them() {
    let desk = desk("work-long-tokens");
    desk.give(APP, "read");
    *desk.brain.takes.lock().unwrap() = Some((2_900, 100));
    // No limit unless they set one.
    desk.say("go through it", then(reads(20), says("Done.")));
    assert_eq!(warned(&desk), (20, Vec::new()));

    set(&desk, "eris.work-tokens", json!(12_000));
    let steps = desk.say("go through it", then(reads(4), says(SO_FAR)));
    assert_eq!(words(&steps), SO_FAR);
    // The first answer and each after a result took 3,000: the fourth call is one too many.
    let (made, said) = warned(&desk);
    assert_eq!(made, 3);
    assert!(
        said.is_empty(),
        "9,000 of 12,000 is no nine tenths: {said:?}"
    );
    let asked = last_words(&desk);
    assert!(asked.contains("12000 tokens"), "{asked}");

    // A brain that does not say what it took is held by the calls and the minutes alone.
    *desk.brain.takes.lock().unwrap() = None;
    let steps = desk.say("go through it", then(reads(20), says("Done.")));
    assert_eq!(words(&steps), "Done.");
}

#[test]
fn a_folder_opened_in_the_middle_brings_its_limits_and_one_taken_back_leaves_them() {
    let desk = desk("work-long-opened");
    set(&desk, "eris.work-steps", json!(80));
    let open = calls("desk_work_open", json!({ "folder": APP }));
    let mut moves = vec![open];
    moves.extend(reads(80));
    let steps = desk.say("go through it", then(moves, says(SO_FAR)));
    assert_eq!(words(&steps), SO_FAR);
    assert_eq!(warned(&desk).0, 80);
    assert!(last_words(&desk).contains("80 calls"));

    // The person takes it back while she reads: what she did in it does not end her turn at once.
    let mut moves = reads(60);
    moves.push(calls("desk_work_read", json!({ "path": ".env" })));
    moves.extend(reads(5));
    put(&desk.app(), ".env", "KEY=1\n");
    let turn = desk.begin("go through it", then(moves, says("Done.")));
    while desk.brain.results.lock().unwrap().len() < 55 {
        std::thread::sleep(std::time::Duration::from_millis(5));
    }
    desk.ask("work.clear", json!({})).unwrap();
    let steps = desk.end_of(&turn);
    assert_eq!(words(&steps), "Done.");
    assert_eq!(desk.results().len(), 66);
}

#[test]
fn a_request_in_no_folder_ends_as_it_always_has() {
    let desk = desk("work-long-none");
    set(&desk, "eris.work-steps", json!(80));
    let list = |n| calls("desk-tools", json!({ "query": format!("mail {n}") }));
    let moves = then((0..=MAX_STEPS).map(list).collect(), says(SO_FAR));
    let steps = desk.say("go through it", moves);
    assert_eq!(words(&steps), SO_FAR);
    assert_eq!(warned(&desk), (MAX_STEPS, Vec::new()));
    let asked = last_words(&desk);
    assert!(
        asked.contains("no more tools") && !asked.contains("50"),
        "{asked}"
    );
}
