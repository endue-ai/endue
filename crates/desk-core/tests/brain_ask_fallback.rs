//! brain.ask when its brain cannot answer (ADR 0405): the ask goes to the next brain in the desk's
//! order, and an ask no brain answers says `offline` once and ends with `no_brain`, or says at once
//! what would fix the brain chosen (ADR 0902), as brain.say does.

mod common;
#[path = "eris_brain/planned.rs"]
mod planned;
mod support;

use std::sync::Arc;
use std::time::{Duration, Instant};

use common::{Echo, free_port};
use desk_brain::Unavailable;
use desk_brain_endue::HttpBrain;
use desk_core::{BrainOptions, Brains, Core, FALLBACK_LINE, Language, SIGN_IN_LINE};
use serde_json::{Value, json};
use support::*;

use planned::{Planned, away};

/// Ask on `brains` and gather the turn's brain.turn data, up to its completed or error.
fn asked(name: &str, brains: Brains) -> Vec<Value> {
    asked_in(name, brains, Language::En)
}

/// `asked`, on a desk in `language`.
fn asked_in(name: &str, brains: Brains, language: Language) -> Vec<Value> {
    let options = BrainOptions {
        ttl_seconds: 3600,
        retry: Duration::from_millis(20),
        max_retry: Duration::from_millis(20),
        give_up: Duration::from_millis(100),
        ..BrainOptions::default()
    };
    let core = Core::new(roots(&home(name))).with_brains(brains.with_options(options));
    core.set_system_language(language);
    grant(&core, "desk", json!({ "permission": "brain:ask" }));
    let deliveries = core.events().subscribe_addressed();
    let params = json!({
        "prompt": "amber terminal at night",
        "tool": { "name": "propose_theme", "description": "A theme.", "schema": { "type": "object" } },
        "scope": { "permission": "brain:ask" },
    });
    let turn = call(&core, "desk", "brain.ask", params).unwrap()["turnId"].clone();
    let mut seen = Vec::new();
    loop {
        let delivery = deliveries
            .recv_timeout(Duration::from_secs(10))
            .unwrap_or_else(|_| panic!("no brain.turn within 10 s; saw {seen:?}"));
        let event = serde_json::to_value(&delivery.event).unwrap();
        if event["event"] != "brain.turn" || event["data"]["turnId"] != turn {
            continue;
        }
        seen.push(event["data"].clone());
        assert!(seen.len() < 100, "the ask does not end; saw {seen:?}");
        if ["completed", "error"].contains(&event["data"]["kind"].as_str().unwrap()) {
            return seen;
        }
    }
}

#[test]
fn an_ask_its_brain_cannot_answer_goes_to_the_next_one() {
    let echo = Echo::start();
    let (endue, claude) = (Planned::new(&echo, [away()]), Planned::new(&echo, [None]));
    let brains = Brains::default()
        .with_endue(endue.clone())
        .with_claude(claude.clone());
    let seen = asked("brain-ask-next", brains);
    assert_eq!(seen[0]["kind"], "started", "{seen:?}");
    let done = seen.last().unwrap();
    assert_eq!(done["kind"], "completed", "{seen:?}");
    assert_eq!(done["structured"]["name"], "Amber Night Terminal");
    assert_eq!((endue.turns(), claude.turns()), (1, 1));
}

#[test]
fn an_ask_no_brain_answers_says_so_once_and_ends() {
    let echo = Echo::start();
    let gone = HttpBrain::new(&format!("http://127.0.0.1:{}/v0", free_port())).unwrap();
    let brains = Brains::default()
        .with_endue(Planned::new(&echo, [away()]))
        .with_claude(Arc::new(gone));
    let seen = asked("brain-ask-none", brains);
    let said: Vec<_> = seen
        .iter()
        .map(|data| (&data["kind"], &data["reason"]))
        .collect();
    let no_brain = json!("no_brain");
    assert_eq!(
        said,
        [(&json!("offline"), &no_brain), (&json!("error"), &no_brain)]
    );
}

#[test]
fn an_ask_signed_in_nowhere_says_at_once_what_would_fix_it() {
    let echo = Echo::start();
    for (tag, language, line) in [
        ("brain-ask-signed-out", Language::En, SIGN_IN_LINE),
        ("brain-ask-signed-out-ko", Language::Ko, "로그인"),
    ] {
        let endue = Planned::new(&echo, [Some(Unavailable::SignedOut.failure())]);
        let codex = Planned::new(&echo, [Some(Unavailable::CodexSignedOut.failure())]);
        let brains = Brains::default()
            .with_endue(endue.clone())
            .with_codex(codex.clone());
        let started = Instant::now();
        let seen = asked_in(tag, brains, language);
        assert_eq!(seen.len(), 1, "{seen:?}");
        assert_eq!(seen[0]["kind"], "error");
        assert_eq!(seen[0]["reason"], "signed_out");
        let said = seen[0]["text"].as_str().unwrap();
        assert!(said.contains(line), "{said}");
        assert!(started.elapsed() < Duration::from_secs(5));
        assert_eq!((endue.turns(), codex.turns()), (1, 1));
    }
}

#[test]
fn an_ask_waits_for_the_brain_chosen_not_for_one_nobody_is_signed_in_to() {
    let echo = Echo::start();
    let codex = Planned::new(&echo, [Some(Unavailable::CodexSignedOut.failure())]);
    let brains = Brains::default()
        .with_endue(Planned::new(&echo, [away(), away(), None]))
        .with_codex(codex.clone());
    let seen = asked("brain-ask-back", brains);
    let kinds: Vec<_> = seen.iter().map(|data| data["kind"].clone()).collect();
    assert_eq!(kinds[..3], ["offline", "online", "started"], "{seen:?}");
    let done = seen.last().unwrap();
    assert_eq!(done["kind"], "completed", "{seen:?}");
    assert_eq!(done["structured"]["name"], "Amber Night Terminal");
    assert_eq!(codex.turns(), 1);
    assert!(!json!(seen).to_string().contains(FALLBACK_LINE));
}
