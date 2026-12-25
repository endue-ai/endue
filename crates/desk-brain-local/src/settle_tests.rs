use serde_json::json;

use super::*;

fn person(text: &str) -> Value {
    json!({ "role": "user", "content": text })
}

fn at(minute: u32, text: &str) -> Value {
    json!({ "role": "user", "content": text, "at": format!("2026-12-25T10:{minute:02}:00.000+09:00") })
}

fn answer(tool: &str) -> [Value; 2] {
    let call = json!({ "function": { "name": tool, "arguments": {} } });
    [
        json!({ "role": "assistant", "content": "", "tool_calls": [call] }),
        json!({ "role": "tool", "tool_name": tool, "content": "ok" }),
    ]
}

#[test]
fn a_talk_has_a_window_of_its_own_unless_its_models_is_smaller() {
    let talk = [person("메일 보여줘"), answer("mail")[1].clone()];
    for (holds, window) in [
        (1_000_000, TALK),
        (200_000, TALK),
        (TALK, TALK),
        (8_192, 8_192),
        (0, 0),
    ] {
        assert_eq!(own_window(&talk, holds), window, "{holds}");
        assert_eq!(own_window(&[], holds), window, "{holds}");
    }
}

#[test]
fn one_that_worked_in_a_folder_lately_has_a_larger_one() {
    let mut stored = vec![at(0, "fix the test")];
    stored.extend(answer("desk_work_run"));
    stored.push(json!({ "role": "assistant", "content": "It passes." }));
    // The desk asks the line again to have it checked: still the same turn.
    stored.push(at(0, "fix the test"));
    stored.push(json!({ "role": "assistant", "content": "It does." }));
    assert_eq!(own_window(&stored, 1_000_000), WORK);
    assert_eq!(own_window(&stored, 100_000), 100_000);
    // The person who says the same again later begins another one.
    for (minute, window) in [(1, WORK), (2, WORK), (3, TALK)] {
        stored.push(at(minute, "다음"));
        stored.extend(answer("music"));
        assert_eq!(own_window(&stored, 1_000_000), window, "{minute}");
    }
    // What notes tell of is past: they are no line, and no work.
    let mut stored = notes::written("You fixed the test.", 1_000).to_vec();
    stored.push(person("고마워"));
    assert_eq!(own_window(&stored, 1_000_000), TALK);
}
