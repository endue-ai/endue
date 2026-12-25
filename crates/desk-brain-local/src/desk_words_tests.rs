use serde_json::json;

use super::*;
use crate::{claude_prompt, pictures};

const SNAPSHOT: &str = "[The desk]\nScreen 1440×900, 1 window(s):\n- 메모\n[The person says:]\n";

fn said(parts: &[&str]) -> Value {
    let parts: Vec<ContentPart> = parts.iter().map(|t| ContentPart::text(*t)).collect();
    pictures::user(&parts, true)
}

#[test]
fn the_desks_words_are_told_from_the_persons_by_their_part() {
    let line = said(&[SNAPSHOT, "창 나란히 정렬해줘"]);
    assert_eq!(line[DESK], SNAPSHOT.len());
    assert_eq!(
        own(&line),
        json!({ "role": "user", "content": "창 나란히 정렬해줘" })
    );
    // The person's own words stay whole, whatever they hold.
    for typed in [
        SNAPSHOT.to_owned(),
        format!("{SNAPSHOT}go on"),
        String::new(),
    ] {
        let line = said(&[&typed]);
        assert_eq!(line.get(DESK), None);
        assert_eq!(own(&line)["content"], typed);
    }
    // Two parts, the first of them no words of the desk's.
    let two = said(&["one ", "two"]);
    assert_eq!(own(&two)["content"], "one two");
}

#[test]
fn a_mark_that_does_not_fit_the_words_changes_nothing() {
    for bytes in [json!(1), json!(9_999), json!(-1), json!("a")] {
        let odd = json!({ "role": "user", "content": "가나", "desk": bytes });
        assert_eq!(own(&odd)["content"], "가나", "{odd}");
    }
}

#[test]
fn a_new_line_leaves_only_what_the_person_said_before_it() {
    let mut messages = vec![
        said(&[SNAPSHOT, "메모 열어"]),
        json!({ "role": "assistant", "content": "열었어요." }),
        said(&["지금 몇 시야"]),
        json!({ "role": "assistant", "content": "세 시예요." }),
        said(&[SNAPSHOT, "정렬해줘"]),
        json!({ "role": "tool", "tool_name": "x", "content": SNAPSHOT }),
    ];
    past(&mut messages, &said(&[SNAPSHOT, "고마워"]));
    let words: Vec<&str> = messages
        .iter()
        .map(|m| m["content"].as_str().unwrap())
        .collect();
    assert_eq!(words[0], "메모 열어");
    assert_eq!(words[2], "지금 몇 시야");
    assert_eq!(words[4], "정렬해줘");
    assert_eq!(
        words[5], SNAPSHOT,
        "what a tool answered is not the desk's words"
    );
    assert!(messages.iter().all(|m| m.get(DESK).is_none()));
}

#[test]
fn a_line_asked_again_keeps_the_desk_it_was_said_on() {
    let first = said(&[SNAPSHOT, "메모 열어"]);
    let line = said(&[SNAPSHOT, "정렬해줘"]);
    let mut messages = vec![
        first,
        json!({ "role": "assistant", "content": "" }),
        line.clone(),
    ];
    past(
        &mut messages,
        &said(&["[Check it.]\n[The person says:]\n", "정렬해줘"]),
    );
    assert_eq!(
        messages[0],
        json!({ "role": "user", "content": "메모 열어" })
    );
    assert_eq!(messages[2], line, "the check reads the same desk");
    // Then a line that is another one.
    past(&mut messages, &said(&["고마워"]));
    assert_eq!(messages[2]["content"], "정렬해줘");
}

/// The same, said at `at`.
fn said_at(at: &str, parts: &[&str]) -> Value {
    let context = json!({ "working": { "now": at } });
    said_now(said(parts), serde_json::from_value(context).ok().as_ref())
}

#[test]
fn an_earlier_line_begins_with_when_it_was_said() {
    let line = said_at("2026-12-25T22:10:41.500+09:00", &["백업해 줘"]);
    let then = dated(&line);
    assert_eq!(then["content"], "(Friday 2026-12-25 22:10) 백업해 줘");
    // The time is the desk's: to a program that has read the line it is the same one.
    assert_eq!(own(&then)["content"], "백업해 줘");
    assert_eq!(claude_prompt::key(&then), claude_prompt::key(&line));
    // Before the desk it was said on, where that is still there.
    let line = said_at("2026-12-25T22:10:41.500+09:00", &[SNAPSHOT, "정렬해줘"]);
    let then = dated(&line);
    let whole = format!("(Friday 2026-12-25 22:10) {SNAPSHOT}정렬해줘");
    assert_eq!(then["content"], whole);
    assert_eq!(own(&then), own(&line));
}

#[test]
fn a_line_with_no_time_or_an_odd_one_stays_as_it_is() {
    assert_eq!(said_now(said(&["네"]), None), said(&["네"]));
    let bare = serde_json::from_value(json!({})).ok();
    assert_eq!(said_now(said(&["네"]), bare.as_ref()), said(&["네"]));
    assert_eq!(dated(&said(&["네"])), said(&["네"]));
    for odd in [
        json!(null),
        json!(7),
        json!(""),
        json!("어제"),
        json!("2026-13-40T00:00:00Z"),
    ] {
        let mut line = said(&["네"]);
        line[AT] = odd;
        assert_eq!(dated(&line), line);
    }
    // A mark that does not fit the words leaves them whole behind the time.
    let mut line = said_at("2026-12-25T22:10:41.500+09:00", &["가나"]);
    line[DESK] = 1.into();
    assert_eq!(dated(&line)["content"], "(Friday 2026-12-25 22:10) 가나");
    assert_eq!(own(&dated(&line))["content"], "가나");
}

#[test]
fn a_line_asked_again_is_told_from_one_said_again() {
    let (then, later) = (
        "2026-12-25T22:10:41.500+09:00",
        "2026-12-25T22:11:00.000+09:00",
    );
    let messages = [
        said_at(then, &[SNAPSHOT, "다음"]),
        json!({ "role": "assistant", "content": "다음 곡이에요." }),
        said_at(then, &["[Check it.]\n[The person says:]\n", "다음"]),
        said_at(later, &["다음"]),
        said_at(later, &["그만"]),
        // Lines an older desk kept have no time to tell them by.
        said(&["다음"]),
        said(&["다음"]),
    ];
    let again: Vec<usize> = (0..messages.len())
        .filter(|at| messages[*at]["role"] == "user" && again(&messages, *at))
        .collect();
    assert_eq!(again, [2]);
}
