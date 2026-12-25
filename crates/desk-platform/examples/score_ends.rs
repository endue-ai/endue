//! Scoring (ADR 0800, ADR 0801): asks endue AI's decision relay whether each line of desk-intent's
//! `ends.json` is finished and whether each turn of `turns.json` did all it was asked, then prints how
//! the desk's fixed limits do on the answers, and the recorded answers. A limit is too low when it takes
//! one that is not so. A signed-in person runs it; no test does.
//!
//! ```bash
//! DESK_ENDUE_TOKEN=<access token> cargo run -p desk-platform --example score_ends > out.json
//! ```
//!
//! `DESK_ENDUE_PLATFORM_URL` chooses the platform, as the desk's own does.

mod scoring;

use desk_intent::{Catalogue, FINISHED_SURE, MET_SURE, ends, finished, met, tried, turns};
use scoring::Relay;
use serde_json::{Value, json};

/// An example as it was judged: its language, its line, whether it is so, and how likely the model
/// held it.
type Judged = (String, String, bool, Option<f64>);

/// How `limit` did in each language, the lines it took wrongly, and all of it as data.
fn sum_up(what: &str, limit: f64, judged: &[Judged]) -> Value {
    for lang in ["en", "ko"] {
        let of = judged.iter().filter(|its| its.0 == lang);
        let its = tried(limit, &of.map(|its| (its.2, its.3)).collect::<Vec<_>>());
        eprintln!(
            "{lang}, {what} from {limit}: {} of {} that are, {} of {} that are not",
            its.taken, its.so, its.wrongly, its.not
        );
    }
    for (_, line, so, likely) in judged {
        if let Some(likely) = likely.filter(|likely| !so && *likely >= limit) {
            eprintln!("wrong: {line:?} is not {what} ({likely})");
        }
    }
    let told = |(lang, line, so, likely): &Judged| json!({ "lang": lang, "line": line, "so": so, "likely": likely });
    json!({ "limit": limit, "recorded": judged.iter().map(told).collect::<Vec<_>>() })
}

fn main() {
    let mut relay = Relay::from_env();
    let catalogue = Catalogue::builtin();
    let mut lines: Vec<Judged> = Vec::new();
    for its in ends() {
        let said = format!("{} {:?}", its.lang, its.line);
        let likely = finished(&relay.ask(&said, &its.request(&catalogue)));
        lines.push((its.lang, its.line, its.finished, likely));
    }
    let mut done: Vec<Judged> = Vec::new();
    for its in turns() {
        let said = format!("{} {:?}, answered {:?}", its.lang, its.line, its.answer);
        let likely = met(&relay.ask(&said, &its.request()));
        done.push((its.lang, its.line, its.met, likely));
    }
    relay.sum_up();
    let out = json!({
        "ends": sum_up("finished", FINISHED_SURE, &lines),
        "turns": sum_up("done", MET_SURE, &done),
    });
    println!("{}", serde_json::to_string_pretty(&out).unwrap_or_default());
}
