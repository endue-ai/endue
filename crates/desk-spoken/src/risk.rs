//! What a mistaken press would cost (ADR 0896): the one table that reads a control's name, for an
//! agent's act on the computer and for a spoken press. It decides, never a model: a word on the
//! button that pays, deletes, runs, sends, records, moves or agrees (`risk/words.txt`). A name in a
//! script with spaces matches whole words ("Post", not "Postpone"); one without matches anywhere
//! ("삭제하기"). A button that only says yes costs what the words over it ask for (`asked`).

use std::sync::LazyLock;

use crate::Tier;
use crate::text::normalize;

/// What an act may cost the person, the dearest first: a name that fits several is the first.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Risk {
    /// Money or an order.
    Pay,
    /// Something is gone, or put back to nothing.
    Delete,
    /// A command or a script runs.
    Run,
    /// It leaves the computer: to a person, or to everyone.
    Send,
    /// The microphone or the screen is recorded.
    Record,
    /// Something is moved, renamed or replaced.
    Move,
    /// A permission, a contract or an install.
    Agree,
}

/// What a word of the table says of the name it is in.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Kind {
    Costs(Risk),
    /// It only looks costly: taken out of a name first.
    Harmless,
    /// The whole name of a button that agrees to what stands over it.
    Yes,
    /// Of a button beside a field: it empties the field.
    Clears,
    /// Of a field: what is written there is a message, the text of a letter, or searched for.
    Message,
    Body,
    Search,
    /// Of a menu item: it quits the app, or ends the session.
    Quits,
    /// Of a name that moves something: it takes the place of what is there.
    Replaces,
}

impl Kind {
    const OTHERS: [(&str, Kind); 8] = [
        ("harmless", Kind::Harmless),
        ("yes", Kind::Yes),
        ("clears", Kind::Clears),
        ("message", Kind::Message),
        ("body", Kind::Body),
        ("search", Kind::Search),
        ("quits", Kind::Quits),
        ("replaces", Kind::Replaces),
    ];

    /// The kind a line of the table begins with.
    fn of(name: &str) -> Option<Self> {
        let costs = Risk::ALL.into_iter().find(|risk| risk.name() == name);
        let other = || Self::OTHERS.into_iter().find(|(other, _)| *other == name);
        costs
            .map(Kind::Costs)
            .or_else(|| other().map(|(_, kind)| kind))
    }
}

/// The table's words, each with its kind.
static WORDS: LazyLock<Vec<(Kind, &str)>> = LazyLock::new(|| {
    include_str!("risk/words.txt")
        .lines()
        .flat_map(read)
        .collect()
});

/// The words of one line, `kind | language | words`; one it cannot read has none, which the tests
/// refuse.
fn read(line: &'static str) -> Vec<(Kind, &'static str)> {
    let mut parts = line.splitn(3, '|').map(str::trim);
    let (Some(kind), Some(_), Some(words)) =
        (parts.next().and_then(Kind::of), parts.next(), parts.next())
    else {
        return Vec::new();
    };
    let words = words.split(',').map(str::trim);
    words.map(|word| (kind, word)).collect()
}

/// The words of `kind`.
fn words(kind: Kind) -> impl Iterator<Item = &'static str> {
    let of = move |(of, word): &(Kind, &'static str)| (*of == kind).then_some(*word);
    WORDS.iter().filter_map(of)
}

/// Whether `name` has a word of `kind`.
fn has(name: &str, kind: Kind) -> bool {
    let text = spaced(name);
    words(kind).any(|word| holds(&text, word))
}

/// Roles a click only opens or puts the caret in: their name costs nothing.
const OPENERS: [&str; 10] = [
    "menubutton",
    "popupbutton",
    "menubaritem",
    "combobox",
    "textfield",
    "textarea",
    "searchfield",
    "securetextfield",
    "scrollbar",
    "slider",
];

/// Roles that hold other controls: a click there reaches no control the name is of.
const HOLDERS: [&str; 13] = [
    "application",
    "window",
    "sheet",
    "drawer",
    "webarea",
    "scrollarea",
    "splitgroup",
    "group",
    "toolbar",
    "table",
    "outline",
    "list",
    "browser",
];

/// Roles pressed as buttons are, whose whole name is read however long it is.
const BUTTONS: [&str; 4] = ["button", "menuitem", "checkbox", "radiobutton"];

/// Names a file manager's Trash carries, lower case.
const TRASH: [&str; 7] = [
    "trash",
    "bin",
    "휴지통",
    "ゴミ箱",
    "废纸篓",
    "corbeille",
    "papierkorb",
];

/// The longest name of anything else that is read as a control's: more is a line of text.
const LINE: usize = 40;

/// The longest question or heading, and the longest plain sentence, read for what they ask.
const QUESTION: usize = 200;
const SENTENCE: usize = 80;

/// How a question ends in Korean, Japanese and Chinese where no mark says it is one.
const ASKS: [&str; 7] = ["습니까", "까요", "ますか", "ですか", "ませんか", "吗", "嗎"];

impl Risk {
    pub const ALL: [Risk; 7] = [
        Risk::Pay,
        Risk::Delete,
        Risk::Run,
        Risk::Send,
        Risk::Record,
        Risk::Move,
        Risk::Agree,
    ];

    /// Its name in the table and in the contract.
    pub fn name(self) -> &'static str {
        match self {
            Risk::Pay => "pay",
            Risk::Delete => "delete",
            Risk::Run => "run",
            Risk::Send => "send",
            Risk::Record => "record",
            Risk::Move => "move",
            Risk::Agree => "agree",
        }
    }

    /// What pressing a control named `name` may cost, or `None` when nothing in it says so.
    pub fn named(name: &str) -> Option<Risk> {
        let text = plain(name);
        let costly = |(kind, word): &(Kind, &str)| match kind {
            Kind::Costs(risk) if holds(&text, word) => Some(*risk),
            _ => None,
        };
        let found = WORDS.iter().filter_map(costly).min();
        // "Share…" and "Move to…" only open what asks for the rest. A payment or a delete is held
        // all the same: not every app asks again.
        found.filter(|risk| !opens_more(name) || matches!(risk, Risk::Pay | Risk::Delete))
    }

    /// What pressing the control with this accessibility `role` (`AXButton`, `button`) and `name`
    /// may cost: none for what only opens or holds others, and a long line of text is no name.
    pub fn control(role: &str, name: &str) -> Option<Risk> {
        let role = pressed(role)?;
        let read = BUTTONS.contains(&role.as_str()) || name.trim().chars().count() <= LINE;
        read.then(|| Self::named(name)).flatten()
    }

    /// Whether the control with this `role` and `name` only agrees ("OK", "확인"), so what it costs
    /// is in the words over it (`asked`).
    pub fn says_yes(role: &str, name: &str) -> bool {
        let name = normalize(name);
        pressed(role).is_some() && words(Kind::Yes).any(|word| word == name)
    }

    /// What saying yes to `text` may cost, a line of the dialog the button is in. A `heading` and a
    /// question ask for all they name; a plain sentence may only tell of it, so a short one counts,
    /// for what pays or deletes.
    pub fn asked(text: &str, heading: bool) -> Option<Risk> {
        let long = text.trim().chars().count();
        let asks =
            heading || text.contains(['?', '？']) || ASKS.iter().any(|end| text.contains(end));
        if long > if asks { QUESTION } else { SENTENCE } {
            return None;
        }
        Self::named(text).filter(|risk| asks || matches!(risk, Risk::Pay | Risk::Delete))
    }

    /// What a line break costs in the field named `name`, where the name says so: a message or a
    /// comment is sent, the body of a letter goes on.
    pub fn line_break(name: &str) -> Option<Risk> {
        let sends = has(name, Kind::Message) && !has(name, Kind::Body);
        (sends && !Self::searches(name)).then_some(Risk::Send)
    }

    /// Whether the field named `name` searches or opens an address: Return in it costs nothing.
    pub fn searches(name: &str) -> bool {
        has(name, Kind::Search)
    }

    /// Whether a button named `name` beside a field only empties it.
    pub fn clears(name: &str) -> bool {
        has(name, Kind::Clears)
    }

    /// Whether the menu item (its `role`) named `name` quits its app, logs out or turns the computer
    /// off: work may be lost, so it is asked as every quit is.
    pub fn quits(role: &str, name: &str) -> bool {
        let text = plain(name);
        pressed(role).as_deref() == Some("menuitem")
            && words(Kind::Quits).any(|word| holds(&text, word))
    }

    /// Whether what is named `name` puts something in the place of what is there, which a move or a
    /// new name alone does not (ADR 0974).
    pub fn replaces(name: &str) -> bool {
        has(name, Kind::Replaces)
    }

    /// What letting go of a drag on what is named `name` may cost: the Trash takes it.
    pub fn dropped_on(name: &str) -> Option<Risk> {
        TRASH
            .contains(&name.trim().to_lowercase().as_str())
            .then_some(Risk::Delete)
    }

    /// What the person's own spoken press waits for: the number for what leaves the computer or
    /// cannot be undone, a yes for what runs or records, and nothing for the rest, which they said.
    pub fn tier(self) -> Tier {
        match self {
            Risk::Pay | Risk::Delete | Risk::Send => Tier::Code,
            Risk::Run | Risk::Record => Tier::Confirm,
            Risk::Move | Risk::Agree => Tier::Now,
        }
    }
}

/// `role` without its `AX`, lower case, for what a press reaches: none for what only opens or holds
/// others.
fn pressed(role: &str) -> Option<String> {
    let role = role.trim().to_lowercase();
    let role = role.strip_prefix("ax").unwrap_or(&role);
    (!OPENERS.contains(&role) && !HOLDERS.contains(&role)).then(|| role.to_owned())
}

/// A name as the table's words are looked for in it: normalized, with a space at each end.
fn spaced(name: &str) -> String {
    format!(" {} ", normalize(name))
}

/// The same with every phrase that only looks costly taken out.
fn plain(name: &str) -> String {
    words(Kind::Harmless).fold(spaced(name), |text, word| without(&text, word))
}

/// Whether a script writes this word with no spaces around it: Hangul, kana and Han.
fn unspaced(word: &str) -> bool {
    word.chars().any(|c| {
        matches!(c, '\u{1100}'..='\u{11ff}' | '\u{3040}'..='\u{30ff}' | '\u{3130}'..='\u{318f}'
            | '\u{3400}'..='\u{9fff}' | '\u{ac00}'..='\u{d7af}' | '\u{f900}'..='\u{faff}')
    })
}

/// Whether `text` (`spaced`) has `word`.
fn holds(text: &str, word: &str) -> bool {
    if unspaced(word) {
        text.contains(word)
    } else {
        text.contains(&format!(" {word} "))
    }
}

/// `text` with every `phrase` taken out.
fn without(text: &str, phrase: &str) -> String {
    if unspaced(phrase) {
        text.replace(phrase, " ")
    } else {
        text.replace(&format!(" {phrase} "), "  ")
    }
}

/// Whether a name ends with an ellipsis: more is asked before anything happens.
fn opens_more(name: &str) -> bool {
    let name = name.trim_end();
    name.ends_with('…') || name.ends_with("...")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_table_is_read_whole_and_each_word_is_as_a_name_is_compared() {
        let lines = include_str!("risk/words.txt").lines();
        for line in lines.filter(|l| !l.trim().is_empty() && !l.starts_with('#')) {
            assert!(!read(line).is_empty(), "{line}");
        }
        assert!(WORDS.len() > 350, "{}", WORDS.len());
        for (_, word) in WORDS.iter() {
            assert!(!word.is_empty() && normalize(word) == *word, "{word:?}");
        }
        let costs = Risk::ALL.map(Kind::Costs);
        let others = Kind::OTHERS.map(|(_, kind)| kind);
        for kind in costs.into_iter().chain(others) {
            assert!(words(kind).next().is_some(), "{kind:?}");
        }
    }

    #[test]
    fn a_name_that_only_agrees_says_no_cost_of_its_own() {
        for word in words(Kind::Yes) {
            assert_eq!(Risk::named(word), None, "{word}");
        }
    }
}
