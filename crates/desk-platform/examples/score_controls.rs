//! Scoring (ADR 0971): asks endue AI's decision relay which control each step of desk-intent's
//! `controls.json` means, and in a window of several questions once more among the likeliest (ADR 1007),
//! then prints the thresholds to commit as `crates/desk-intent/control-thresholds.json` and the recorded
//! answers. A signed-in person runs it; no test does.
//!
//! ```bash
//! DESK_ENDUE_TOKEN=<access token> cargo run -p desk-platform --example score_controls > out.json
//! ```
//!
//! `DESK_ENDUE_PLATFORM_URL` chooses the platform, as the desk's own does.

mod scoring;

use desk_intent::{
    ControlSet, RecordedControl, score_controls, which_control, which_control_again,
};
use scoring::Relay;
use serde_json::json;

fn main() {
    let mut relay = Relay::from_env();
    let set = ControlSet::builtin();
    let mut recorded = Vec::new();
    for example in &set.examples {
        let Some(window) = set.window(example) else {
            continue;
        };
        let said = format!("{} {:?} in {}", example.lang, example.step, example.window);
        let (step, around, controls) = (&example.step, &window.around, &window.controls);
        let answer = relay.ask(&said, &which_control(step, around, controls));
        let again = which_control_again(step, around, controls, &answer);
        recorded.push(RecordedControl {
            example: example.clone(),
            again: again.map(|request| relay.ask(&format!("{said}, once more"), &request)),
            answer,
        });
    }
    let thresholds = score_controls(&["en", "ko"], &set, &recorded);
    relay.sum_up();
    let out = json!({ "thresholds": thresholds, "recorded": recorded });
    println!("{}", serde_json::to_string_pretty(&out).unwrap_or_default());
}
