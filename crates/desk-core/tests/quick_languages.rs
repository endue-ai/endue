//! Which language a short line is in (ADR 0983): the grammar reads it in each of the desk's six and
//! Eris answers in it, and the decision model is never asked about one it was not scored in.
//! English and Korean are scored here.

mod common;
mod quick_desk;
mod support;

use std::sync::Arc;
use std::sync::mpsc::Receiver;

use common::Echo;
use desk_core::{Core, Delivery, Language};
use desk_intent::Decision;
use desk_intent::fake::FakeDecisions;
use quick_desk::*;
use serde_json::json;
use support::*;

/// A desk that speaks `language`, whose decision model is sure of any line that it locks the screen.
fn desk_in_language(
    echo: &Echo,
    language: Language,
) -> (Arc<Core>, Receiver<Delivery>, Arc<FakeDecisions>) {
    let sure = Decision::picked(MODEL, &[("action", "system.lock", 0.99)]);
    let decisions = Arc::new(FakeDecisions::answering(sure));
    let tag = format!("quick-in-{}", language.code());
    let (core, deliveries) = desk(&tag, echo, Some(Arc::clone(&decisions)));
    core.set_system_language(language);
    (core, deliveries, decisions)
}

#[test]
fn the_grammar_reads_a_line_in_its_language_and_eris_answers_in_it() {
    let echo = Echo::start();
    let muted = [(format!("{SYSTEM}.mute"), json!({ "muted": true }))];
    // What tells these from English is a letter: they run on every desk.
    let told = [
        ("소리 꺼", "소리를 껐어요."),
        ("音を消して", "音を消しました。"),
        ("关掉声音", "已静音。"),
    ];
    let own = [
        (Language::Fr, "coupe le son", "J’ai coupé le son."),
        (Language::De, "Ton aus", "Ton ausgeschaltet."),
    ];
    for language in Language::ALL {
        let (core, deliveries, decisions) = desk_in_language(&echo, language);
        let mine = own.iter().filter(|(desk, ..)| *desk == language);
        let mine = mine.map(|(_, line, said)| (*line, *said));
        // English is read on every desk too.
        let lines = told.into_iter().chain([("sound off", "Muted the sound.")]);
        for (line, said) in lines.chain(mine) {
            let turn = say(&core, &deliveries, line, None);
            assert!(turn.completed, "{line} on {language:?}: {turn:?}");
            assert_eq!(turn.invoked, muted, "{line} on {language:?}");
            assert_eq!(turn.said, said, "{line} on {language:?}");
        }
        assert!(decisions.asked().is_empty(), "the grammar asks no model");
    }
}

#[test]
fn a_line_in_a_language_that_is_not_scored_goes_to_the_brain_unasked() {
    let echo = Echo::start();
    let (core, deliveries, decisions) = desk_in_language(&echo, Language::Ko);
    // None of them is a line of the grammar.
    for line in [
        "席を外すから画面を守っておいて",
        "我要离开一下，帮我锁一下",
        "заблокируй Mac, я ушёл",
        "اقفل الشاشة",
        "离开",
    ] {
        went_to_brain(&say(&core, &deliveries, line, None), line);
        let asked = foresee(&core, line);
        assert!(!asked, "nor while it is still said: {line}");
    }
    assert!(decisions.asked().is_empty(), "nobody is asked");

    // Scored ones are asked, also with a name in other letters.
    let locked = [(format!("{SYSTEM}.lock"), json!({}))];
    for (line, said) in [
        ("나 자리 비울게, 잠가 놔", "화면을 잠갔어요."),
        ("Mac 좀 지켜 줘", "화면을 잠갔어요."),
        ("I'm off, keep it safe", "Locked the screen."),
    ] {
        let turn = say(&core, &deliveries, line, None);
        assert_eq!(turn.invoked, locked, "{line}: {turn:?}");
        assert_eq!(turn.said, said, "{line}");
    }
    assert_eq!(decisions.asked().len(), 3);
}

#[test]
fn a_line_in_latin_letters_is_in_the_desks_own_language_where_it_is_written_with_them() {
    let echo = Echo::start();
    // A French desk cannot tell "verrouille tout" from English, and French is not scored.
    for (language, line) in [
        (Language::Fr, "je m'en vais, verrouille tout"),
        (Language::De, "ich bin weg, sperr alles ab"),
        (Language::Fr, "I'm off, keep it safe"),
    ] {
        let (core, deliveries, decisions) = desk_in_language(&echo, language);
        went_to_brain(&say(&core, &deliveries, line, None), line);
        assert!(!foresee(&core, line), "{line}");
        assert!(decisions.asked().is_empty(), "{line} on {language:?}");
    }
    // A Japanese desk takes it for English, whatever it is.
    let (core, deliveries, decisions) = desk_in_language(&echo, Language::Ja);
    let turn = say(&core, &deliveries, "I'm off, keep it safe", None);
    assert_eq!(turn.said, "Locked the screen.");
    assert_eq!(decisions.asked().len(), 1);
}

/// Whether the decision model is asked about `line` while the person still says it.
fn foresee(core: &Core, line: &str) -> bool {
    let answer = call(core, "desk", "brain.foresee", json!({ "text": line })).unwrap();
    answer["asked"].as_bool().unwrap()
}
