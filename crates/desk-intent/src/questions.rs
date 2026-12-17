//! The questions one line asks the decision model, at most four at once: `action` (which row, or
//! `chat`), `app` (which running app, by key) and `on` (on or off), the last two only when a row
//! needs them. The model sees the line and the apps' names, never which key is which app's id.

use std::collections::BTreeMap;

use crate::catalogue::{Catalogue, Need};
use crate::wire::{ChoiceQuestion, DecisionRequest};

pub const ACTION: &str = "action";
pub const APP: &str = "app";
pub const ON: &str = "on";
pub const CHAT: &str = "chat";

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
    DecisionRequest {
        text: line.to_owned(),
        context: None,
        questions: asked,
    }
}
