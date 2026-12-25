//! The closing words of a turn (ADR 0991, ADR 0993) by the calls of one answer and what came of them:
//! which words may end it, when they do, and what the brain reads where they do not.

use desk_brain::{Closes, ToolCall, ToolDefinition};
use serde_json::{Value, json};

use super::{CHECK, Closing, NOT_SAID, PROGRESS, STEPS, WORDS};
use crate::eris_lines::CHECK_COMMAND;

const MOVE: &str = "endue_files_move";
const LOOK: &str = "endue_computer_look";

/// A turn of a brain that gives them `with` its check, or with its acts too.
fn a_turn(with: Closes) -> Closing {
    Closing {
        with,
        ..Closing::default()
    }
}
fn on() -> Closing {
    a_turn(Closes::WithActs)
}

fn call(id: &str, name: &str, arguments: Value) -> (String, ToolCall) {
    let call = json!({ "callId": id, "name": name, "arguments": arguments });
    ("turn1".to_owned(), serde_json::from_value(call).unwrap())
}

/// Steps that came with `words`.
fn steps(id: &str, words: impl Into<Value>) -> (String, ToolCall) {
    let steps = json!({ "steps": [{ "press": "저장" }], WORDS: words.into() });
    call(id, STEPS, steps)
}

/// A check that came with `words`.
fn check(id: &str, words: impl Into<Value>) -> (String, ToolCall) {
    let parts = json!({ "parts": [{ "part": "저장", "state": "met" }], WORDS: words.into() });
    call(id, CHECK, parts)
}

/// The words each of `calls` brings, when they answer `outputs` (with whether each failed), and what
/// the brain reads of them.
fn run(
    closing: &mut Closing,
    calls: Vec<(String, ToolCall)>,
    outputs: &[(Value, bool)],
) -> Vec<(Option<String>, Value)> {
    let calls = closing.takes(calls, |call| call.name != LOOK);
    assert_eq!(calls.len(), outputs.len());
    let outputs = outputs.iter().cloned();
    let ran = calls.iter().zip(outputs).map(|((_, call), out)| {
        assert!(!call.arguments.contains_key(WORDS), "{call:?}");
        let (mut output, failed) = out;
        (closing.ran(call, &mut output, failed), output)
    });
    ran.collect()
}

fn settled() -> (Value, bool) {
    (json!({ "about": "all steps done", "settled": true }), false)
}
fn unsettled() -> (Value, bool) {
    (
        json!({ "about": "all steps done", "outcome": "same" }),
        false,
    )
}
fn told(output: &Value) -> bool {
    output[WORDS] == json!(NOT_SAID)
}
/// What the runtime's check answers for `parts` parts, those of `missing` not done.
fn checked(parts: usize, missing: &[&str]) -> (Value, bool) {
    let say = "Every part is met. Say what you did.";
    (
        json!({ "parts": parts, "missing": missing, "say": say }),
        false,
    )
}

#[test]
fn her_check_and_the_steps_take_the_words_where_they_may_end_the_turn() {
    assert_eq!(CHECK, CHECK_COMMAND.replace('.', "_"));
    let schema = json!({ "type": "object", "properties": { "steps": {} }, "required": ["steps"] });
    let tool = |name: &str| ToolDefinition {
        name: name.to_owned(),
        description: "Does it.".to_owned(),
        schema: schema.as_object().cloned().unwrap(),
    };
    let tools = [tool(LOOK), tool(STEPS), tool(CHECK)];
    for (with, taking) in [
        (Closes::Never, vec![]),
        (Closes::WithCheck, vec![CHECK]),
        (Closes::WithActs, vec![STEPS, CHECK]),
    ] {
        let offered = a_turn(with).offered(Some(tools.to_vec())).unwrap();
        for (tool, was) in offered.iter().zip(&tools) {
            if !taking.contains(&was.name.as_str()) {
                assert_eq!(tool, was, "{with:?}");
                continue;
            }
            assert!(tool.description.starts_with("Does it. With thenSay"));
            assert_eq!(tool.schema["properties"][WORDS]["type"], "string");
            // They are never needed, and a brain comes to them last, once it wrote what they tell of.
            assert_eq!(tool.schema["required"], json!(["steps"]));
            assert!([WORDS] > ["steps"] && [WORDS] > ["parts"]);
        }
    }
    assert_eq!(on().offered(None), None);
}

#[test]
fn words_are_said_once_what_was_done_stands() {
    let mut closing = on();
    let ran = run(
        &mut closing,
        vec![steps("a", " 저장했어요. ")],
        &[settled()],
    );
    assert_eq!(ran[0].0.as_deref(), Some("저장했어요."));
    assert_eq!(ran[0].1, settled().0, "nothing is said of them");
    // The next answer of the turn begins anew.
    let ran = run(&mut closing, vec![steps("b", Value::Null)], &[settled()]);
    assert_eq!(ran, [(None, settled().0)]);
}

#[test]
fn words_are_not_said_where_it_does_not_and_the_brain_is_told() {
    let odd = (json!({ "settled": "true" }), false);
    let failed = (
        json!({ "error": { "message": "no" }, "settled": true }),
        true,
    );
    for out in [unsettled(), odd, failed] {
        let [(words, output)] = &run(&mut on(), vec![steps("a", "저장했어요.")], &[out])[..]
        else {
            panic!("one call");
        };
        assert_eq!((words, told(output)), (&None, true), "{output}");
    }
    // An output that is no object stays what it is.
    let ran = run(
        &mut on(),
        vec![steps("a", "했어요.")],
        &[(json!("done"), false)],
    );
    assert_eq!(ran, [(None, json!("done"))]);
}

#[test]
fn a_turn_the_words_may_not_end_never_says_them() {
    for with in [Closes::Never, Closes::WithCheck] {
        let given = vec![steps("a", "저장했어요.")];
        let ran = run(&mut a_turn(with), given, &[settled()]);
        assert_eq!((&ran[0].0, told(&ran[0].1)), (&None, true), "{with:?}");
    }
    let given = vec![check("a", "저장했어요.")];
    let ran = run(&mut Closing::default(), given, &[checked(1, &[])]);
    assert_eq!((&ran[0].0, told(&ran[0].1)), (&None, true));
}

#[test]
fn a_check_that_finds_nothing_missing_says_the_words_that_came_with_it() {
    for with in [Closes::WithCheck, Closes::WithActs] {
        let given = vec![check("a", " 저장했어요. 파일이 있는 걸 봤어요.\n")];
        let ran = run(&mut a_turn(with), given, &[checked(2, &[])]);
        let said = "저장했어요. 파일이 있는 걸 봤어요.".to_owned();
        assert_eq!(ran, [(Some(said), checked(2, &[]).0)], "{with:?}");
    }
    // Past the length asked for they are said whole: nobody cuts her answer.
    let long = "가".repeat(5_000);
    let ran = run(
        &mut on(),
        vec![check("a", long.as_str())],
        &[checked(1, &[])],
    );
    assert_eq!(ran[0].0.as_deref(), Some(long.as_str()));
}

#[test]
fn a_missing_part_is_told_once_and_her_words_name_it_the_next_time() {
    let mut turn = a_turn(Closes::WithCheck);
    let given = || vec![check("a", "저장했어요. 보내기는 못 했어요.")];
    let gap = || [checked(2, &["보내기"])];
    let ran = run(&mut turn, given(), &gap());
    assert_eq!((&ran[0].0, told(&ran[0].1)), (&None, true));
    assert_eq!(ran[0].1["missing"], json!(["보내기"]), "she reads which");
    let ran = run(&mut turn, given(), &gap());
    assert_eq!(ran[0].0.as_deref(), Some("저장했어요. 보내기는 못 했어요."));
    // As well where the first check came with no words.
    let mut turn = a_turn(Closes::WithCheck);
    let ran = run(&mut turn, vec![check("a", Value::Null)], &gap());
    assert_eq!(ran, [(None, checked(2, &["보내기"]).0)]);
    assert!(run(&mut turn, given(), &gap())[0].0.is_some());
}

#[test]
fn a_check_that_says_nothing_of_the_parts_bears_nothing_out() {
    let failed = (json!({ "error": { "message": "no" } }), true);
    let lied = (json!({ "parts": 1, "missing": [] }), true);
    for out in [
        checked(0, &[]),
        failed,
        lied,
        (json!({}), false),
        (json!({ "parts": 2 }), false),
        (json!({ "missing": [] }), false),
        (json!({ "parts": 1, "missing": 0 }), false),
        (json!({ "parts": "1", "missing": [] }), false),
    ] {
        let ran = run(&mut on(), vec![check("a", "했어요.")], &[out]);
        assert_eq!((&ran[0].0, told(&ran[0].1)), (&None, true), "{ran:?}");
    }
}

#[test]
fn a_check_beside_another_call_ends_nothing() {
    let moved = || (json!({ "moved": 1 }), false);
    let beside = [
        call("m", MOVE, json!({})),
        call("l", LOOK, json!({})),
        steps("s", Value::Null),
        check("c", Value::Null),
    ];
    for other in beside {
        for first in [true, false] {
            let mut calls = vec![other.clone(), check("a", "했어요.")];
            let mut outs = vec![moved(), checked(1, &[])];
            if first {
                calls.reverse();
                outs.reverse();
            }
            let ran = run(&mut on(), calls, &outs);
            assert!(ran.iter().all(|(words, _)| words.is_none()), "{ran:?}");
            assert!(told(&ran[usize::from(!first)].1), "{ran:?}");
        }
    }
    // One that came while another call of the answer still ran is beside it too.
    let mut turn = on();
    let calls = turn.takes(vec![call("m", MOVE, json!({}))], |_| true);
    let late = turn.takes(vec![check("a", "했어요.")], |_| true);
    let (mut out, mut last) = (moved().0, checked(1, &[]).0);
    assert_eq!(turn.ran(&calls[0].1, &mut out, false), None);
    assert_eq!(turn.ran(&late[0].1, &mut last, false), None);
    assert!(told(&last));
}

#[test]
fn what_is_no_words_is_none() {
    for words in [
        json!(""),
        json!(" \n"),
        json!(3),
        json!(["다 했어요"]),
        Value::Null,
    ] {
        let ran = run(&mut on(), vec![steps("a", words.clone())], &[settled()]);
        assert_eq!(ran, [(None, settled().0)], "{words}");
    }
    // Another command's own argument of that name is its own.
    let mine = call("a", MOVE, json!({ WORDS: "b.txt" }));
    let calls = on().takes(vec![mine.clone()], |_| true);
    assert_eq!(calls, [mine]);
}

#[test]
fn every_act_of_the_answer_has_to_stand() {
    let acts = || {
        vec![
            call("a", MOVE, json!({})),
            steps("b", Value::Null),
            steps("c", "두 곳 다 저장했어요."),
        ]
    };
    let moved = (json!({ "moved": 1 }), false);
    let ran = run(&mut on(), acts(), &[moved.clone(), settled(), settled()]);
    let said: Vec<_> = ran.iter().map(|(words, _)| words.as_deref()).collect();
    assert_eq!(said, [None, None, Some("두 곳 다 저장했어요.")]);
    let refused = (json!({ "error": "no" }), true);
    for outs in [
        [refused, settled(), settled()],
        [moved.clone(), unsettled(), settled()],
        [moved, settled(), unsettled()],
    ] {
        let ran = run(&mut on(), acts(), &outs);
        assert!(ran.iter().all(|(words, _)| words.is_none()), "{ran:?}");
        assert!(told(&ran[2].1) && !told(&ran[0].1) && !told(&ran[1].1));
    }
}

#[test]
fn words_with_an_act_that_is_not_the_last_are_not_said() {
    let calls = vec![steps("a", "하나 했어요."), steps("b", Value::Null)];
    let ran = run(&mut on(), calls, &[settled(), settled()]);
    assert_eq!((&ran[0].0, told(&ran[0].1)), (&None, true));
    assert_eq!((&ran[1].0, told(&ran[1].1)), (&None, false));
    // Of two that came with words the last one's are said.
    let calls = vec![steps("a", "하나 했어요."), steps("b", "둘 다 했어요.")];
    let ran = run(&mut on(), calls, &[settled(), settled()]);
    assert_eq!(ran[1].0.as_deref(), Some("둘 다 했어요."));
}

#[test]
fn a_brain_that_reads_beside_its_act_goes_on() {
    for calls in [
        vec![call("a", LOOK, json!({})), steps("b", "했어요.")],
        vec![steps("b", "했어요."), call("a", LOOK, json!({}))],
    ] {
        let ran = run(&mut on(), calls, &[settled(), settled()]);
        assert!(ran.iter().all(|(words, _)| words.is_none()), "{ran:?}");
        assert_eq!(ran.iter().filter(|(_, output)| told(output)).count(), 1);
    }
}

#[test]
fn a_word_on_the_way_changes_nothing() {
    let word = |id| call(id, PROGRESS, json!({ "text": "저장할게요" }));
    let (fine, lost) = ((json!({}), false), (json!({ "error": "no" }), true));
    for said in [fine, lost] {
        let calls = vec![word("a"), steps("b", "저장했어요."), word("c")];
        let ran = run(&mut on(), calls, &[said.clone(), settled(), said]);
        let words: Vec<_> = ran.iter().map(|(words, _)| words.as_deref()).collect();
        // They wait for the last result, as the brain does.
        assert_eq!(words, [None, None, Some("저장했어요.")]);
        assert!(!told(&ran[1].1), "they are still to be said");
    }
    let ran = run(&mut on(), vec![word("a")], &[(json!({}), false)]);
    assert_eq!(ran, [(None, json!({}))]);
    // Nor does it beside her check.
    let calls = vec![word("a"), check("b", "저장했어요."), word("c")];
    let outs = [
        (json!({}), false),
        checked(1, &[]),
        (json!({ "error": "no" }), true),
    ];
    let ran = run(&mut on(), calls, &outs);
    assert_eq!(ran[2].0.as_deref(), Some("저장했어요."));
    assert!(!told(&ran[1].1));
}
