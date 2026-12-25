//! Scoring (ADR 0462, ADR 0472): asks endue AI's decision relay about every example of desk-intent's
//! catalogue, then prints the thresholds to commit as `crates/desk-intent/thresholds.json` and the
//! recorded answers. A signed-in person runs it; no test does.
//!
//! ```bash
//! DESK_ENDUE_TOKEN=<access token> cargo run -p desk-platform --example score_decisions > out.json
//! ```
//!
//! `DESK_ENDUE_PLATFORM_URL` chooses the platform, as the desk's own does. Each example is waited
//! for longer than the desk's 600 ms, so the scoring is of what the model picks; how long each took
//! is printed beside it, and how many came within the desk's wait at the end, with every line of which
//! the desk would do the wrong thing.

mod scoring;

use std::collections::BTreeMap;

use desk_intent::{CHAT, Catalogue, Recorded, Scored, questions, score};
use scoring::Relay;
use serde_json::json;

fn main() {
    let mut relay = Relay::from_env();
    let catalogue = Catalogue::builtin();
    // Each example is asked as the desk asks: with the app it names running beside two others.
    let of_rows = catalogue.rows.iter();
    let of_rows = of_rows.flat_map(|row| row.examples.iter().map(|example| (&row.key, example)));
    let chat = CHAT.to_owned();
    let lines = of_rows.chain(catalogue.chat.iter().map(|example| (&chat, example)));
    let mut recorded = Vec::new();
    for (expect, example) in lines {
        let said = format!("{} {:?}", example.lang, example.line);
        let request = questions(&catalogue, &example.line, &example.there());
        recorded.push(Recorded {
            expect: expect.clone(),
            example: example.clone(),
            answer: relay.ask(&said, &request),
        });
    }
    for its in &recorded {
        if let Some(act) = its.act(&catalogue).filter(|act| act.wrong) {
            let (line, expect, sure) = (&its.example.line, &its.expect, act.sure);
            let done = json!([act.pick.key, act.pick.args]);
            eprintln!("wrong up to {sure}: {line:?} expects {expect}, not {done}");
        }
    }
    let thresholds: BTreeMap<String, Option<Scored>> = ["en", "ko"]
        .into_iter()
        .map(|lang| (lang.to_owned(), score(lang, &catalogue, &recorded)))
        .collect();
    relay.sum_up();
    let out = json!({ "thresholds": thresholds, "recorded": recorded });
    println!("{}", serde_json::to_string_pretty(&out).unwrap_or_default());
}
