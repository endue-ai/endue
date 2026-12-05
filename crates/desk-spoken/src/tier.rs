//! How much of the person's word an act needs. This table decides, never a model: most acts run
//! now, a few confirm with a word, and what leaves the computer or cannot be undone confirms with
//! the number on screen. What the table does not know confirms.

use serde::Deserialize;

use crate::text::normalize;
use crate::{Command, SystemOp};

/// What an act waits for before it runs.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Tier {
    /// Nothing: it runs, and "take that back" undoes it.
    Now,
    /// A spoken yes.
    Confirm,
    /// The number shown on screen, said aloud.
    Code,
}

/// What the caller knows about the computer that changes a tier.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Facts {
    /// Whether the app a quit reaches holds unsaved work; `None` when nobody looked.
    pub unsaved: Option<bool>,
}

/// The verbs every connector shares, each with its tier.
const VERBS: [(&str, Tier); 18] = [
    ("tab.new", Tier::Now),
    ("tab.close", Tier::Now),
    ("tab.next", Tier::Now),
    ("tab.previous", Tier::Now),
    ("back", Tier::Now),
    ("forward", Tier::Now),
    ("reload", Tier::Now),
    ("go", Tier::Now),
    ("find", Tier::Now),
    ("new", Tier::Now),
    ("reply", Tier::Now),
    ("send", Tier::Code),
    ("mute", Tier::Now),
    ("camera", Tier::Now),
    ("leave", Tier::Now),
    ("play", Tier::Now),
    ("next", Tier::Now),
    ("previous", Tier::Now),
];

/// Words on a control that sends, pays, publishes or destroys. Pressing one takes the number,
/// whoever presses and however it was found (by name or by its number on screen).
const CRITICAL: [&str; 26] = [
    "보내",
    "전송",
    "결제",
    "구매",
    "주문",
    "송금",
    "이체",
    "게시",
    "올리기",
    "삭제",
    "지우기",
    "비우기",
    "초기화",
    "send",
    "pay",
    "buy",
    "purchase",
    "order",
    "transfer",
    "post",
    "publish",
    "delete",
    "erase",
    "empty trash",
    "reset",
    "submit",
];

/// The tier of pressing a control with this title.
pub fn press_tier(title: &str) -> Tier {
    let title = normalize(title);
    let hit = CRITICAL.iter().any(|word| {
        if word.is_ascii() {
            // A whole word: "Post" but not "Postpone".
            let spaced = format!(" {title} ");
            spaced.contains(&format!(" {word} "))
        } else {
            title.contains(word)
        }
    });
    if hit { Tier::Code } else { Tier::Now }
}

/// The tier of a shared verb, or `None` for a verb only a connector knows.
pub fn verb_tier(verb: &str) -> Option<Tier> {
    VERBS
        .iter()
        .find(|(name, _)| *name == verb)
        .map(|(_, tier)| *tier)
}

/// The tier of one command. A learned phrase confirms until its steps are read: use [`tier_all`]
/// on what it expands to. A pick by number runs now here; its caller asks [`press_tier`] with the
/// title of what the number stands on.
pub fn tier(command: &Command, facts: Facts) -> Tier {
    match command {
        Command::QuitApp(_) => match facts.unsaved {
            Some(false) => Tier::Now,
            _ => Tier::Confirm,
        },
        Command::System(SystemOp::Restart | SystemOp::LogOut) => Tier::Confirm,
        Command::Verb(verb, _) => verb_tier(verb).unwrap_or(Tier::Confirm),
        Command::Learned(..) => Tier::Confirm,
        Command::Press(title) => press_tier(title),
        _ => Tier::Now,
    }
}

/// The tier of a run of commands: its most careful step's.
pub fn tier_all(commands: &[Command], facts: Facts) -> Tier {
    commands
        .iter()
        .map(|command| tier(command, facts))
        .max()
        .unwrap_or(Tier::Now)
}
