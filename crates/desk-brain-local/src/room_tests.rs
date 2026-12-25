use super::*;
use serde_json::json;

/// 8,192 tokens: 24,576 bytes, of which 19,660 may be sent, 12,288 are the goal, 6,144 the recent
/// part and 3,072 the notes'.
const WINDOW: u64 = 8_192;

fn person(text: &str) -> Value {
    json!({ "role": "user", "content": text })
}

fn said(text: &str) -> Value {
    json!({ "role": "assistant", "content": text })
}

/// A call of `name` and what it answered.
fn step(name: &str, n: usize, answer: &str) -> [Value; 2] {
    let call = json!({ "function": { "name": name, "arguments": { "n": n } } });
    [
        json!({ "role": "assistant", "content": "", "tool_calls": [call] }),
        json!({ "role": "tool", "tool_name": name, "content": answer }),
    ]
}

fn page(n: usize) -> String {
    format!("page {n}\n{}", "z".repeat(2_000))
}

fn steps(all: std::ops::Range<usize>) -> Vec<Value> {
    all.flat_map(|n| step("read", n, &page(n))).collect()
}

fn short(message: &Value) -> bool {
    let content = message["content"].as_str().unwrap();
    content.starts_with("(Shortened")
}

#[test]
fn what_fits_stays_as_it_is() {
    let mut stored = vec![person("read them")];
    stored.extend(steps(0..8));
    let next = steps(8..9);
    assert_eq!(plan(&stored, &next, 0, WINDOW, When::Full), None);
    // What goes with it counts too: its tools, the folder's instructions.
    assert!(plan(&stored, &next, 2_000, WINDOW, When::Full).is_some());
}

#[test]
fn older_results_are_shortened_first_and_the_recent_ones_stay() {
    let mut stored = vec![person("read them")];
    stored.extend(steps(0..9));
    let next = steps(9..10);
    let Some(Plan::Short(shorter)) = plan(&stored, &next, 0, WINDOW, When::Full) else {
        panic!("the digests are enough");
    };
    assert_eq!(shorter.len(), stored.len());
    assert_eq!(shorter[0], stored[0]);
    let results: Vec<bool> = shorter[1..].iter().skip(1).step_by(2).map(short).collect();
    // The last quarter of the window holds this answer's result and one more.
    assert_eq!(results, [[true; 8].as_slice(), &[false]].concat());
    assert!(total(&shorter) + total(&next) <= 12_288);
    // It is not shortened anew at the next step.
    let mut more = shorter.clone();
    more.extend(next);
    assert_eq!(plan(&more, &steps(10..11), 0, WINDOW, When::Full), None);
}

#[test]
fn when_that_is_not_enough_notes_stand_in_for_all_but_the_line_and_the_last_steps() {
    // What she wrote herself has no digest.
    let mut stored = vec![person("before"), said("Done."), person("write them")];
    for n in 0..9 {
        let [mut call, result] = step("write", n, "ok");
        call["tool_calls"][0]["function"]["arguments"]["text"] = page(n).into();
        stored.extend([call, result]);
    }
    let next = step("write", 9, "ok").to_vec();
    let Some(Plan::Notes { older, kept }) = plan(&stored, &next, 500, WINDOW, When::Full) else {
        panic!("only notes make room");
    };
    assert_eq!(older, stored[..stored.len() - 4]);
    assert_eq!(kept[0], person("write them"), "the line goes word for word");
    assert_eq!(kept[1..], stored[stored.len() - 4..]);
    assert_eq!(kept[1]["role"], "assistant");
}

#[test]
fn whole_turns_stay_when_the_recent_part_holds_them() {
    let long = "a long answer. ".repeat(500);
    let stored = vec![
        person("one"),
        said(&long),
        person("two"),
        said(&long),
        person("three"),
        said("Short."),
        person("four"),
        said("Short too."),
    ];
    let next = vec![person("five")];
    let Some(Plan::Notes { older, kept }) = plan(&stored, &next, 5_000, WINDOW, When::Full) else {
        panic!("notes");
    };
    assert_eq!((older.as_slice(), kept.as_slice()), stored.split_at(4));
    // A turn that is over is not parted, however long it is.
    let stored = vec![person("one"), said(&long), person("two"), said(&long)];
    let Some(Plan::Notes { older, kept }) = plan(&stored, &[], 0, WINDOW, When::Over) else {
        panic!("notes");
    };
    assert_eq!((older.as_slice(), kept.as_slice()), stored.split_at(2));
    assert_eq!(plan(&stored[2..], &[], 0, 4_096, When::Over), None);
}

/// Line `text`, said at minute `minute`.
fn at(minute: usize, text: &str) -> Value {
    json!({ "role": "user", "content": text, "at": format!("2026-12-25T10:{minute:02}:00.000+09:00") })
}

#[test]
fn a_turn_the_desk_had_checked_stays_whole_with_its_older_results_as_digests() {
    let mut stored = vec![at(0, "one"), said(&"a long answer. ".repeat(500))];
    let last = stored.len();
    stored.push(at(1, "two"));
    // What she wrote has no digest, so the notes are needed.
    for n in 0..5 {
        let [mut call, result] = step("write", n, &page(n));
        call["tool_calls"][0]["function"]["arguments"]["text"] = page(n).into();
        stored.extend([call, result]);
    }
    stored.push(said("Done."));
    stored.extend([at(1, "two"), said("Checked.")]);
    assert_eq!(turns(&stored), [0, last]);
    let Some(Plan::Notes { older, kept }) = plan(&stored, &[], 0, WINDOW, When::Over) else {
        panic!("notes");
    };
    assert_eq!(older, stored[..last], "the turn is not parted at its check");
    assert_eq!((kept.len(), &kept[0]), (stored.len() - last, &stored[last]));
    let results: Vec<bool> = (kept.iter().filter(|m| m["role"] == "tool"))
        .map(short)
        .collect();
    assert_eq!(results, [true, true, true, true, false]);

    // The same words said again later are a turn of their own.
    let mut again = stored.clone();
    again.extend([at(2, "two"), said("Yes.")]);
    let planned = plan(&again, &[], 0, WINDOW, When::Over);
    let Some(Plan::Notes { older, kept }) = planned else {
        panic!("notes: {planned:?}");
    };
    assert_eq!(kept, [at(2, "two"), said("Yes.")]);
    assert_eq!(older.len(), stored.len());
}

#[test]
fn notes_are_written_anew_from_the_old_ones_but_not_from_nothing_new() {
    let mut stored = notes::written("They want a parser.", 1_000).to_vec();
    stored.push(person("go on"));
    let next = steps(0..1);
    let small = 1_024;
    // Only the old notes and the line: the request is what is long, and `fit` sees to that.
    assert_eq!(plan(&stored, &next, 4_000, small, When::Refused), None);
    stored.extend(step("write", 0, &"x".repeat(900)));
    let planned = plan(&stored, &next, 4_000, small, When::Refused);
    let Some(Plan::Notes { older, kept }) = planned else {
        panic!("notes: {planned:?}");
    };
    assert!(notes::are_notes(&older[0]) && older.len() == 5);
    assert_eq!(kept, [person("go on")]);
}

#[test]
fn a_turn_with_nobodys_line_is_shortened_all_the_same() {
    // Older sessions may begin with anything.
    let stored = steps(0..12);
    let next = steps(12..13);
    let planned = plan(&stored, &next, 0, WINDOW, When::Full);
    assert!(matches!(planned, Some(Plan::Short(_))), "{planned:?}");
    assert_eq!(plan(&[], &next, 90_000, WINDOW, When::Full), None);
}
