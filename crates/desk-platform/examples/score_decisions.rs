//! Scoring (ADR 0462, ADR 0472): asks endue AI's decision relay about every example of desk-intent's
//! catalogue, then prints the thresholds to commit as `crates/desk-intent/thresholds.json` and the
//! recorded answers. A signed-in person runs it; no test does.
//!
//! ```bash
//! DESK_ENDUE_TOKEN=<access token> cargo run -p desk-platform --example score_decisions > out.json
//! ```
//!
//! `DESK_ENDUE_PLATFORM_URL` chooses the platform, as the desk's own does. Each example is waited
//! for up to [`SCORING_WAIT`], not the desk's 600 ms, so the scoring is of what the model picks;
//! how long each took is printed beside it, and how many came within the desk's wait at the end.

use std::collections::BTreeMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

use desk_intent::{CHAT, Catalogue, Decision, Recorded, Scored, questions, score};
use desk_platform::{DECISION_WAIT, Platform, Tokens};
use serde_json::json;

/// How long each example is waited for.
const SCORING_WAIT: Duration = Duration::from_secs(5);

struct Token(String);

impl Tokens for Token {
    fn token(&self) -> Option<String> {
        Some(self.0.clone())
    }

    fn refresh(&self, _: &str) -> Option<String> {
        None
    }
}

fn main() {
    let Some(token) = std::env::var("DESK_ENDUE_TOKEN")
        .ok()
        .filter(|t| !t.is_empty())
    else {
        eprintln!("set DESK_ENDUE_TOKEN to an endue ID access token");
        std::process::exit(2);
    };
    let platform = match Platform::from_env(Arc::new(Token(token))) {
        Ok(platform) => platform,
        Err(error) => {
            eprintln!("{error}");
            std::process::exit(2);
        }
    };
    let catalogue = Catalogue::builtin();
    // Each example is asked as the desk asks: with the apps it names running beside two others.
    let mut lines = Vec::new();
    for row in &catalogue.rows {
        for example in &row.examples {
            lines.push((example.clone(), row.key.clone()));
        }
    }
    for example in &catalogue.chat {
        lines.push((example.clone(), CHAT.to_owned()));
    }
    let mut recorded = Vec::new();
    let mut took = Vec::new();
    for (example, expect) in lines {
        let mut apps = vec!["Notes".to_owned(), "Calendar".to_owned()];
        if let Some(app) = example.app.clone().filter(|a| !apps.contains(a)) {
            apps.insert(0, app);
        }
        let request = questions(&catalogue, &example.line, &apps);
        let start = Instant::now();
        let answer = platform
            .decide_within(&request, SCORING_WAIT)
            .unwrap_or_else(|error| Decision::undecided(&format!("error: {error}")));
        let ms = start.elapsed().as_millis();
        took.push(ms);
        eprintln!(
            "{} {:?} {ms} ms -> {}",
            example.lang,
            example.line,
            json!(answer)
        );
        recorded.push(Recorded {
            lang: example.lang,
            line: example.line,
            expect,
            on: example.on,
            answer,
        });
    }
    let thresholds: BTreeMap<String, Option<Scored>> = ["en", "ko"]
        .into_iter()
        .map(|lang| (lang.to_owned(), score(lang, &recorded)))
        .collect();
    took.sort_unstable();
    let at = |share: usize| {
        took.get(took.len() * share / 100)
            .copied()
            .unwrap_or_default()
    };
    let within = took
        .iter()
        .filter(|ms| **ms <= DECISION_WAIT.as_millis())
        .count();
    eprintln!(
        "took: median {} ms, 90% {} ms; {within} of {} within the desk's {} ms",
        at(50),
        at(90),
        took.len(),
        DECISION_WAIT.as_millis()
    );
    let out = json!({ "thresholds": thresholds, "recorded": recorded });
    println!("{}", serde_json::to_string_pretty(&out).unwrap_or_default());
}
