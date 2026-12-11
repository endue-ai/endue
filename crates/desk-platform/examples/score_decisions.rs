//! Scoring (ADR 0462, ADR 0472): asks endue AI's decision relay about every example of desk-intent's
//! catalogue, then prints the thresholds to commit as `crates/desk-intent/thresholds.json` and the
//! recorded answers. A signed-in person runs it; no test does.
//!
//! ```bash
//! DESK_ENDUE_TOKEN=<access token> cargo run -p desk-platform --example score_decisions > out.json
//! ```
//!
//! `DESK_ENDUE_PLATFORM_URL` chooses the platform, as the desk's own does.

use std::collections::BTreeMap;
use std::sync::Arc;

use desk_intent::{CHAT, Catalogue, Decision, Recorded, Scored, questions, score};
use desk_platform::{Platform, Tokens};
use serde_json::json;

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
    for (example, expect) in lines {
        let mut apps = vec!["Notes".to_owned(), "Calendar".to_owned()];
        if let Some(app) = example.app.clone().filter(|a| !apps.contains(a)) {
            apps.insert(0, app);
        }
        let request = questions(&catalogue, &example.line, &apps);
        let answer = platform
            .decide(&request)
            .unwrap_or_else(|error| Decision::undecided(&format!("error: {error}")));
        eprintln!("{} {:?} -> {}", example.lang, example.line, json!(answer));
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
    let out = json!({ "thresholds": thresholds, "recorded": recorded });
    println!("{}", serde_json::to_string_pretty(&out).unwrap_or_default());
}
