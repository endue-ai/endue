//! Scoring: asks endue AI's decision relay which tool of the app in front each line of desk-intent's
//! `tools.json` means, then prints the thresholds and the recorded answers. The Korean lines are asked
//! about once more for as much of them as is heard after one second and after two, which says what may
//! be made ready while the person still speaks. A signed-in person runs it; no test does.
//!
//! ```bash
//! DESK_ENDUE_TOKEN=<access token> cargo run -p desk-platform --example score_tools > out.json
//! ```
//!
//! `DESK_ENDUE_PLATFORM_URL` chooses the platform, as the desk's own does.

mod scoring;

use std::collections::BTreeMap;
use std::path::Path;

use desk_intent::{RecordedTool, Scored, Tool, ToolExample, ToolSet, score_tools, which_tool};
use scoring::Relay;
use serde_json::json;

/// How many syllables of Korean are said in a second.
const SYLLABLES: usize = 5;

/// The tools the app in the folder `app` offers agents.
fn offered_by(app: &str) -> Vec<Tool> {
    let apps = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps");
    let manifest = std::fs::read_to_string(apps.join(app).join("app.json")).unwrap_or_default();
    Tool::offered_by(&serde_json::from_str(&manifest).unwrap_or_default())
}

/// `example` as far as it is heard after `seconds`; `None` where all of it was said by then.
fn heard(example: &ToolExample, seconds: usize) -> Option<ToolExample> {
    let mut said = example
        .line
        .char_indices()
        .filter(|(_, c)| c.is_alphanumeric());
    let (next, _) = said.nth(seconds * SYLLABLES)?;
    let line = example.line[..next].trim_end().to_owned();
    (example.lang == "ko").then(|| ToolExample {
        line,
        ..example.clone()
    })
}

/// How the answers came out, in one line: of the lines that ask for a tool, of those that ask for none,
/// and of the tools picked with a confidence of `sure` or more, which the desk would run.
fn told(of: &[&RecordedTool], sure: f64) -> String {
    let asks = |its: &&&RecordedTool| !its.example.expect.is_empty();
    let (tool, none): (Vec<_>, Vec<_>) = of.iter().copied().partition(|its| asks(&its));
    let count = |of: &[&RecordedTool], right: Option<bool>| {
        of.iter().filter(|its| its.right() == right).count()
    };
    let near = |its: &&&RecordedTool| its.likely.iter().any(|id| its.example.expect.contains(id));
    let run = |its: &&RecordedTool| its.picked.as_ref().is_some_and(|(_, by)| *by >= sure);
    let run: Vec<&RecordedTool> = of.iter().copied().filter(run).collect();
    format!(
        "{} for a tool: {} right, {} wrong, {} missed, {} among the likeliest; {} for none: {} taken \
         for a tool; run from {sure:.2} on: {} right, {} wrong",
        tool.len(),
        count(&tool, Some(true)),
        count(&tool, Some(false)),
        count(&tool, None),
        tool.iter().filter(near).count(),
        none.len(),
        count(&none, Some(false)),
        count(&run, Some(true)),
        count(&run, Some(false)),
    )
}

fn main() {
    let mut relay = Relay::from_env();
    let set = ToolSet::builtin();
    let mut ask = |example: &ToolExample| {
        let window = set.window(example)?;
        let tools: Vec<Tool> = window.apps.iter().flat_map(|app| offered_by(app)).collect();
        let said = format!("{} {:?} in {}", example.lang, example.line, example.window);
        let answer = relay.ask(&said, &which_tool(&example.line, &window.around, &tools));
        Some(RecordedTool::of(example, &tools, answer))
    };
    let whole: Vec<RecordedTool> = set.examples.iter().filter_map(&mut ask).collect();
    let mut after = [1, 2].map(|seconds| {
        let part = set.examples.iter().filter_map(|its| heard(its, seconds));
        part.filter_map(|its| ask(&its)).collect::<Vec<_>>()
    });
    relay.sum_up();

    let thresholds: BTreeMap<&str, Option<Scored>> = ["en", "ko"]
        .into_iter()
        .map(|lang| (lang, score_tools(lang, &whole)))
        .collect();
    for its in whole.iter().filter(|its| its.right() == Some(false)) {
        let ToolExample {
            line,
            window,
            expect,
            ..
        } = &its.example;
        let (id, sure) = its.picked.clone().unwrap_or_default();
        eprintln!("wrong: {line:?} in {window} expects {expect:?}, not {id} ({sure:.2})");
    }
    for (lang, scored) in &thresholds {
        let sure = scored.as_ref().map_or(1.0, |scored| scored.threshold);
        let of = |all: &[RecordedTool]| -> String {
            let of: Vec<&RecordedTool> =
                all.iter().filter(|its| its.example.lang == *lang).collect();
            told(&of, sure)
        };
        eprintln!("{lang}, {}", of(&whole));
        for (part, seconds) in after.iter().zip(1..).filter(|_| *lang == "ko") {
            eprintln!("{lang} after {seconds} s, {}", of(part));
        }
        for window in set.windows.keys() {
            let of = whole.iter().filter(|its| its.example.window == *window);
            let of: Vec<&RecordedTool> = of.filter(|its| its.example.lang == *lang).collect();
            if !of.is_empty() {
                eprintln!("  {window}: {}", told(&of, sure));
            }
        }
    }
    let [one, two] = &mut after;
    let out =
        json!({ "thresholds": thresholds, "recorded": whole, "after_1s": one, "after_2s": two });
    println!("{}", serde_json::to_string_pretty(&out).unwrap_or_default());
}
