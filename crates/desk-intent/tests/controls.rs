//! Which control a step means (ADR 0971): what is asked fits the relay whatever the window holds, a
//! pick is read back to the control it stands for, and the scored set names controls its windows have.

use std::collections::BTreeMap;

use desk_intent::{
    ControlExample, ControlSet, ControlThresholds, Decision, MAX_FALSE_ACTS, MOST_CONTROLS, NONE,
    RecordedControl, Thresholds, picked_control, score_controls, which_control,
};
use serde_json::json;

fn buttons(count: usize) -> Vec<String> {
    (1..=count).map(|n| format!("Button: 단추 {n}")).collect()
}

#[test]
fn a_small_window_is_one_question_with_none_beside_its_controls() {
    let request = which_control(" 보내기 눌러 줘 ", "The app in front is Mail.", &buttons(3));
    assert_eq!(request.text, "보내기 눌러 줘");
    assert_eq!(
        request.context.as_deref(),
        Some("The app in front is Mail.")
    );
    assert_eq!(request.questions.len(), 1);
    let criteria = &request.questions["control_1"].criteria;
    let keys: Vec<&str> = criteria.keys().map(String::as_str).collect();
    assert_eq!(keys, ["c001", "c002", "c003", NONE]);
    assert_eq!(criteria["c002"], "Button: 단추 2");
    assert_eq!(which_control("Send", "  ", &buttons(1)).context, None);
}

#[test]
fn what_is_asked_fits_the_relay_whatever_the_window_holds() {
    let long = "가".repeat(900);
    let mut controls = buttons(MOST_CONTROLS + 40);
    controls[0] = format!("Link: {long}");
    let request = which_control(&long, &long.repeat(4), &controls);
    assert_eq!(request.text.chars().count(), 500);
    assert_eq!(request.context.unwrap().chars().count(), 2000);
    assert_eq!(request.questions.len(), 8);
    let mut asked = 0;
    for question in request.questions.values() {
        assert!(question.instructions.chars().count() <= 240);
        assert!((2..=64).contains(&question.criteria.len()));
        assert!(
            question
                .criteria
                .values()
                .all(|c| (1..=200).contains(&c.chars().count()))
        );
        asked += question.criteria.len() - 1;
    }
    assert_eq!(asked, MOST_CONTROLS);
}

#[test]
fn a_pick_is_read_back_to_its_control() {
    let picked = |answers: &[(&str, &str, f64)], count| {
        let found = picked_control(&Decision::picked("m", answers), count)?;
        Some((found.at, (found.sure * 100.0).round() / 100.0))
    };
    assert_eq!(picked(&[("control_1", "c002", 0.97)], 3), Some((1, 0.97)));
    // Another part of a long window that has one too makes it less sure, and none of it does not.
    let two = [("control_1", "c060", 0.9), ("control_2", "c061", 0.5)];
    assert_eq!(picked(&two, 80), Some((59, 0.45)));
    let one = [("control_1", NONE, 0.99), ("control_2", "c061", 0.95)];
    assert_eq!(picked(&one, 80), Some((60, 0.95)));
    // None, a control that was not asked about, a key that is no control's.
    assert_eq!(picked(&[("control_1", NONE, 0.99)], 3), None);
    for key in ["c004", "c000", "c", "x001", "cc01"] {
        assert_eq!(picked(&[("control_1", key, 0.99)], 3), None, "{key}");
    }
    assert_eq!(picked_control(&Decision::undecided("timeout"), 3), None);
}

#[test]
fn every_example_is_in_a_window_that_has_what_it_means_once() {
    let set = ControlSet::builtin();
    assert!(set.examples.len() >= 100, "the set reads");
    let mut steps = BTreeMap::new();
    for example in &set.examples {
        let window = set.window(example).expect("its window is there");
        if let Some(expect) = &example.expect {
            let same = window.controls.iter().filter(|c| *c == expect).count();
            assert_eq!(same, 1, "{expect} in {}", example.window);
        }
        let key = (&example.lang, &example.window, &example.step);
        assert_eq!(steps.insert(key, ()), None, "{key:?} twice");
    }
    for lang in ["ko", "en"] {
        let of = || set.examples.iter().filter(|e| e.lang == lang);
        assert!(of().filter(|e| e.expect.is_none()).count() >= 10, "{lang}");
        assert!(of().filter(|e| e.expect.is_some()).count() >= 40, "{lang}");
        let large = || of().filter(|e| many(&set, e));
        assert!(
            large().filter(|e| e.expect.is_none()).count() >= 20,
            "{lang}"
        );
        assert!(
            large().filter(|e| e.expect.is_some()).count() >= 80,
            "{lang}"
        );
    }
}

/// Each example answered as `answer` says of its number and of the place of the control it means: the
/// place it picks, if any, and how sure. In a window of several questions, `again` says it for the second.
fn recorded(
    set: &ControlSet,
    answer: impl Fn(usize, Option<usize>) -> (Option<usize>, f64),
    again: impl Fn(usize, Option<usize>) -> (Option<usize>, f64),
) -> Vec<RecordedControl> {
    let picks = |(at, sure): (Option<usize>, f64)| {
        let key = at.map_or(NONE.to_owned(), |at| format!("c{:03}", at + 1));
        Decision::picked("m-1", &[("control_1", &key, sure)])
    };
    let answers = set.examples.iter().enumerate().map(|(i, example)| {
        let controls = &set.window(example).unwrap().controls;
        let meant = (example.expect.as_ref()).and_then(|e| controls.iter().position(|c| c == e));
        RecordedControl {
            example: example.clone(),
            answer: picks(answer(i, meant)),
            again: many(set, example).then(|| picks(again(i, meant))),
        }
    });
    answers.collect()
}

/// Whether `example` is in a window that goes in several questions.
fn many(set: &ControlSet, example: &ControlExample) -> bool {
    let controls = &set.window(example).unwrap().controls;
    which_control(&example.step, "", controls).questions.len() > 1
}

fn near(one: f64, other: f64) -> bool {
    (one - other).abs() < 1e-9
}

#[test]
fn the_threshold_leaves_out_what_was_picked_wrong() {
    let set = ControlSet::builtin();
    let right = recorded(&set, |_, meant| (meant, 0.9), |_, meant| (meant, 0.7));
    let scored = score_controls(&["ko", "ja"], &set, &right);
    let whole = scored.whole.of("ko").unwrap();
    assert_eq!((whole.model.as_str(), whole.false_acts), ("m-1", 0.0));
    assert!(near(whole.threshold, 0.9), "{whole:?}");
    // Every control-less step picked at 0.95, as a model too eager would: only what is surer acts.
    let eager = |i: usize, meant: Option<usize>| match meant {
        Some(at) => (Some(at), if i.is_multiple_of(2) { 0.99 } else { 0.9 }),
        None => (Some(0), 0.95),
    };
    let scored = score_controls(&["ko"], &set, &recorded(&set, eager, eager));
    let (whole, parts) = (
        scored.whole.of("ko").unwrap(),
        scored.parts.of("ko").unwrap(),
    );
    for scored in [whole, parts] {
        assert!(near(scored.threshold, 0.99), "{scored:?}");
        assert!(scored.acts > 0.2 && scored.false_acts <= MAX_FALSE_ACTS);
    }
    // Asked once more it is as eager: nothing is pressed that the first answer did not press.
    let again = scored.again.of("ko").unwrap();
    assert!(again.threshold > 0.99, "{again:?}");
    assert_eq!((again.acts, again.false_acts), (parts.acts, 0.0));
    // A language that no example is in, and answers that never came.
    assert!(right.iter().all(|its| its.example.lang != "ja"));
    let scored = score_controls(&["ja"], &set, &right);
    assert_eq!((scored.whole.of("ja"), scored.any()), (None, false));
    let mut silent = right;
    for its in &mut silent {
        (its.answer, its.again) = (Decision::undecided("timeout"), None);
    }
    assert!(!score_controls(&["ko"], &set, &silent).any());
}

#[test]
fn both_answers_about_a_large_window_press_no_more_wrong_ones_than_one_may() {
    let set = ControlSet::builtin();
    let large: Vec<usize> = (0..set.examples.len())
        .filter(|i| set.examples[*i].lang == "ko" && many(&set, &set.examples[*i]))
        .collect();
    // One in a hundred of these may be wrong; half of them already by the first answer.
    let (most, half) = (large.len() / 100, large.len() / 200);
    assert!(half >= 1, "{} steps", large.len());
    let wrong = |i: usize, from: usize, to: usize| large[from..to].contains(&i);
    let pick = |right: Option<usize>, wrong: bool| match wrong {
        true => Some(right.map_or(0, |at| usize::from(at == 0))),
        false => right,
    };
    // Wrong by the first answer at 0.98, one more than half of what may be: only what is surer presses.
    let first = |i: usize, meant: Option<usize>| match wrong(i, 0, half + 1) {
        true => (pick(meant, true), 0.98),
        false => (meant, if i.is_multiple_of(3) { 0.99 } else { 0.5 }),
    };
    let second = |i: usize, meant: Option<usize>| match wrong(i, 0, most) {
        true => (pick(meant, true), 0.9),
        false => (meant, 0.8),
    };
    let scored = score_controls(&["ko"], &set, &recorded(&set, first, second));
    let (parts, again) = (
        scored.parts.of("ko").unwrap(),
        scored.again.of("ko").unwrap(),
    );
    assert!(near(parts.threshold, 0.99), "{parts:?}");
    assert_eq!((parts.false_acts, parts.examples), (0.0, large.len()));
    // As many wrong ones as there may be: the second is held to no more than it is sure of.
    assert!(near(again.threshold, 0.8), "{again:?}");
    assert!(near(again.false_acts, most as f64 / large.len() as f64));
    assert!(again.acts > parts.acts, "what the first pressed counts too");

    // Half of them pressed by the first already: of the second's two at 0.9 there is room for one.
    let first = |i: usize, meant: Option<usize>| match wrong(i, 0, half) {
        true => (pick(meant, true), 0.99),
        false => (None, 0.9),
    };
    let second = |i: usize, meant: Option<usize>| match wrong(i, half, most + 1) {
        true => (pick(meant, true), 0.9),
        false => (meant, if i.is_multiple_of(2) { 0.95 } else { 0.8 }),
    };
    let scored = score_controls(&["ko"], &set, &recorded(&set, first, second));
    let (parts, again) = (
        scored.parts.of("ko").unwrap(),
        scored.again.of("ko").unwrap(),
    );
    assert!(near(parts.threshold, 0.99), "{parts:?}");
    assert!(near(parts.false_acts, half as f64 / large.len() as f64));
    assert!(near(again.threshold, 0.95), "{again:?}");
    assert!(near(again.false_acts, parts.false_acts));
}

#[test]
fn what_was_recorded_reads_back_as_it_was_written() {
    let set = ControlSet::builtin();
    let some = recorded(&set, |_, meant| (meant, 0.9), |_, meant| (meant, 0.7));
    let text = serde_json::to_string(&some).unwrap();
    assert_eq!(
        serde_json::from_str::<Vec<RecordedControl>>(&text).unwrap(),
        some
    );
}

#[test]
fn the_committed_thresholds_are_a_scorings() {
    let text = include_str!("../control-thresholds.json");
    let parsed: ControlThresholds = serde_json::from_str(text).expect("it parses");
    assert_eq!(parsed, ControlThresholds::builtin());
    let set = ControlSet::builtin();
    let each = [
        (&parsed.whole, false),
        (&parsed.parts, true),
        (&parsed.again, true),
    ];
    for (thresholds, large) in each {
        for lang in ["ko", "en"] {
            assert!(thresholds.0.contains_key(lang), "{lang}, scored or null");
            let Some(scored) = thresholds.of(lang) else {
                continue;
            };
            assert!(!scored.model.trim().is_empty(), "{lang}: a model");
            assert!(scored.threshold > 0.0 && scored.threshold <= scored.stricter);
            assert!(scored.stricter <= 1.0, "{lang}");
            assert!(scored.false_acts <= MAX_FALSE_ACTS, "{lang}: {scored:?}");
            let of = set.examples.iter().filter(|e| e.lang == lang);
            let asked = of.filter(|e| many(&set, e) == large).count();
            assert_eq!(scored.examples, asked, "{lang}: scored on the set there is");
            let sure = scored.threshold_for(&scored.model);
            assert!(scored.threshold_for("another") >= sure);
        }
    }
}

#[test]
fn a_window_is_held_to_the_limit_of_the_question_it_takes() {
    let of = |threshold: f64| {
        let scored = json!({ "model": "m", "threshold": threshold, "stricter": 1.0,
            "false_acts": 0.0, "acts": 0.5, "examples": 100 });
        serde_json::from_value::<Thresholds>(json!({ "ko": scored, "en": null })).unwrap()
    };
    let (whole, parts, again) = (of(0.8), of(0.97), of(0.9));
    let all = ControlThresholds {
        whole,
        parts,
        again,
    };
    let first = |lang: &str, count| all.first(lang, count).map(|its| its.threshold);
    assert_eq!((first("ko", 1), first("ko", 60)), (Some(0.8), Some(0.8)));
    assert_eq!(
        (first("ko", 61), first("ko", 480)),
        (Some(0.97), Some(0.97))
    );
    assert_eq!((first("en", 3), first("ja", 300)), (None, None));
    // Scored for windows of one kind alone: the model is asked about those.
    let small = ControlThresholds {
        whole: of(0.8),
        ..Default::default()
    };
    assert!(small.any() && small.first("ko", 61).is_none());
    assert!(!ControlThresholds::default().any());
}
