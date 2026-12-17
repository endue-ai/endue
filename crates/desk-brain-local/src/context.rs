//! The desk's context for a turn (`TurnContext`, Desk ADR 0096) as one system message for the model:
//! how Eris speaks (her persona, address and talk, Desk ADR 0616), the facts the desk keeps about
//! the person, the app she lives in and the computer it runs on (Desk ADR 0793), earlier turns,
//! and what is open on the desk. It goes with its turn only and never joins the stored
//! conversation.

use desk_brain::TurnContext;
use serde_json::{Value, json};

/// The ids of the facts that set up how Eris speaks: her persona, address and talk.
const SETUP: &str = "desk.eris.";
/// The ids of the facts on the app and the computer.
const ABOUT: &str = "desk.about.";

/// The system message for `context`, or none when it says nothing.
pub fn message(context: Option<&TurnContext>) -> Option<Value> {
    let context = context?;
    let mut lines = vec!["Background from the desk, not the person's words:".to_owned()];
    let facts = context.facts.as_deref().unwrap_or_default();
    // Her character comes first, under its own heading (Desk ADR 0616).
    let (setup, rest): (Vec<_>, Vec<_>) = facts.iter().partition(|f| f.id.starts_with(SETUP));
    let (about, known): (Vec<_>, Vec<_>) = rest.into_iter().partition(|f| f.id.starts_with(ABOUT));
    if !setup.is_empty() {
        lines.push("How to speak, as the person set you up:".to_owned());
        lines.extend(setup.iter().map(|fact| format!("- {}", fact.text)));
    }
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
                "- {} asked \"{}\"; you answered \"{}\"",
                episode.at, episode.asked, episode.answered
            )
        }));
    }
    if let Some(working) = &context.working {
        lines.push(format!("It is {} now.", working.now));
        if let Some(surfaces) = working.surfaces.as_ref().filter(|s| !s.is_empty()) {
            lines.push(format!("Open on the desk: {}.", surfaces.join(", ")));
        }
        if let Some(commands) = working.commands.as_ref().filter(|c| !c.is_empty()) {
            lines.push(format!("Commands run last: {}.", commands.join(", ")));
        }
    }
    (lines.len() > 1).then(|| json!({ "role": "system", "content": lines.join("\n") }))
}
