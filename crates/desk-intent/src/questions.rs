//! The questions one line asks the decision model, at most five at once: `action` (which row, or
//! `chat`), `app` (which running app, by key) and `on` (on or off), the two only when a row needs
//! them, then `way` (words alone, or the desk's things) and `depth` (how much work) for a line the
//! brain takes (ADR 0799). The model sees the line and the apps' names, never which key is which
//! app's id.

use std::collections::BTreeMap;

use crate::catalogue::{Catalogue, Need};
use crate::wire::{ChoiceQuestion, DecisionRequest};

pub const ACTION: &str = "action";
pub const APP: &str = "app";
pub const ON: &str = "on";
pub const CHAT: &str = "chat";
pub const WAY: &str = "way";
pub const DEPTH: &str = "depth";
/// The `way` of a line answered in words alone.
pub const WORDS: &str = "words";
/// The `way` of a line that needs the desk's things.
pub const THINGS: &str = "desk";
/// The `depth` keys, least work first.
pub const DEPTHS: [&str; 3] = ["light", "normal", "deep"];

/// The most running apps a question lists (the relay takes 64 criteria).
pub const MOST_APPS: usize = 60;
/// The longest criterion the relay takes, in characters.
const MOST_CRITERION: usize = 200;

fn question(instructions: &str, criteria: BTreeMap<String, String>) -> ChoiceQuestion {
    ChoiceQuestion {
        instructions: instructions.to_owned(),
        criteria,
    }
}

/// What to ask about `line`, with the running `apps` by name (the `app` question's keys are `a1`,
/// `a2`, ... in this order). Names are cut at 200 characters; the caller leaves out empty ones.
pub fn questions(catalogue: &Catalogue, line: &str, apps: &[String]) -> DecisionRequest {
    let mut action: BTreeMap<String, String> = catalogue
        .rows
        .iter()
        .map(|row| (row.key.clone(), row.when.clone()))
        .collect();
    let chat = "Anything else: a question, a talk, or more than one request";
    action.insert(CHAT.to_owned(), chat.to_owned());
    let mut asked = BTreeMap::new();
    asked.insert(
        ACTION.to_owned(),
        question("What `message` asks this computer to do", action),
    );
    if catalogue.wants(Need::App { optional: true }) && !apps.is_empty() {
        let mut named: BTreeMap<String, String> = apps
            .iter()
            .take(MOST_APPS)
            .enumerate()
            .map(|(i, name)| {
                (
                    format!("a{}", i + 1),
                    name.chars().take(MOST_CRITERION).collect(),
                )
            })
            .collect();
        named.insert(
            "none".to_owned(),
            "`message` names none of these apps".to_owned(),
        );
        asked.insert(
            APP.to_owned(),
            question("Which running app `message` names", named),
        );
    }
    if catalogue.wants(Need::On) {
        let on = [
            ("on", "`message` asks to turn something on"),
            ("off", "`message` asks to turn something off"),
            ("none", "`message` says neither"),
        ];
        let on = on
            .iter()
            .map(|(k, v)| ((*k).to_owned(), (*v).to_owned()))
            .collect();
        asked.insert(
            ON.to_owned(),
            question("Whether `message` turns something on or off", on),
        );
    }
    asked.insert(
        WAY.to_owned(),
        question("How `message` can be answered", way()),
    );
    asked.insert(
        DEPTH.to_owned(),
        question("How much work `message` asks for", depth()),
    );
    DecisionRequest {
        text: line.to_owned(),
        context: None,
        questions: asked,
    }
}

fn criteria(pairs: &[(&str, &str)]) -> BTreeMap<String, String> {
    pairs
        .iter()
        .map(|(k, v)| ((*k).to_owned(), (*v).to_owned()))
        .collect()
}

/// Words alone, or the desk's things: a brain that answers in words only takes the first.
fn way() -> BTreeMap<String, String> {
    criteria(&[
        (
            WORDS,
            "A greeting, a chat, an opinion, or a question answered from general knowledge or \
             from what was said before: no app, file, window, setting, memory, web page, message \
             or agent is needed",
        ),
        (
            THINGS,
            "Needs this computer or the person's own things: an app, a file, a window or a \
             setting, their calendar, mail, notes or memory, the web, a message to someone, or an \
             agent",
        ),
    ])
}

fn depth() -> BTreeMap<String, String> {
    criteria(&[
        (DEPTHS[0], "One quick step or a short answer"),
        (DEPTHS[1], "A few steps, or a short piece of writing"),
        (
            DEPTHS[2],
            "Research, many steps, a long piece of writing, or code",
        ),
    ])
}
