//! What the desk tells of one line (`TurnContext`, Desk ADR 0096) as one system message for the
//! model, put right before the line: that it was said aloud (Desk ADR 0881), the app she lives in and
//! the computer it runs on (Desk ADR 0795), the facts the desk keeps about the person, earlier
//! turns, the time, the apps that are on and the folder she works in (Desk ADR 0892, `work`). What
//! sets her up for every line leads the request instead (`rules`). It goes with its turn only
//! (`told`) and never joins the stored conversation.

use desk_brain::TurnContext;
use serde_json::{Value, json};

use crate::{rules, time, work};

/// The ids of the facts on how she speaks: here those of the line alone.
const SPEAK: &str = "desk.eris.";
/// The ids of the facts on the app and the computer.
const ABOUT: &str = "desk.about.";

/// The system message for `context` to a model whose window holds `window` tokens, or none when it
/// says nothing.
pub fn message(context: Option<&TurnContext>, window: Option<u64>) -> Option<Value> {
    let context = context?;
    let mut lines = vec!["Background from the desk, not the person's words:".to_owned()];
    let facts = context.facts.as_deref().unwrap_or_default();
    let own = facts.iter().filter(|fact| !rules::sets_up(fact));
    let (speak, rest): (Vec<_>, Vec<_>) = own.partition(|f| f.id.starts_with(SPEAK));
    let (about, known): (Vec<_>, Vec<_>) = rest.into_iter().partition(|f| f.id.starts_with(ABOUT));
    lines.extend(speak.iter().map(|fact| fact.text.clone()));
    if !about.is_empty() {
        lines.push("The app you live in and the computer it runs on:".to_owned());
        lines.extend(about.iter().map(|fact| format!("- {}", fact.text)));
    }
    if !known.is_empty() {
        lines.push("What you know about the person:".to_owned());
        lines.extend(known.iter().map(|fact| format!("- {}", fact.text)));
    }
    if let Some(episodes) = context.episodes.as_ref().filter(|e| !e.is_empty()) {
        lines.push("Earlier turns, newest first:".to_owned());
        lines.extend(episodes.iter().map(|episode| {
            format!(
                "- {}: the person asked \"{}\"; you answered \"{}\"",
                time::said(&episode.at),
                episode.asked,
                episode.answered
            )
        }));
    }
    if let Some(working) = &context.working {
        lines.push(format!(
            "It is {} now, by the person's clock.",
            time::said(&working.now)
        ));
        // The apps that are on (Desk ADR 0096): the windows open now are in the desk's own words.
        if let Some(surfaces) = working.surfaces.as_ref().filter(|s| !s.is_empty()) {
            lines.push(format!(
                "Apps on this desk that can open a window, open now or not: {}.",
                surfaces.join(", ")
            ));
        }
        if let Some(commands) = working.commands.as_ref().filter(|c| !c.is_empty()) {
            lines.push(format!("Commands run last: {}.", commands.join(", ")));
        }
    }
    if let Some(folder) = &context.work {
        lines.extend(work::lines(folder, window));
    }
    (lines.len() > 1).then(|| json!({ "role": "system", "content": lines.join("\n") }))
}
