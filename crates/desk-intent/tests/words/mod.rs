//! What desk-spoken's everyday words ask for, as its files say it: the acts, and the ways to say them.

use std::path::Path;

use desk_spoken::Lang;

/// A line of the words: an act, what goes with it (`on`, a number) and the ways to ask for it.
pub struct Words {
    pub act: String,
    pub with: String,
    pub ways: String,
}

impl Words {
    /// Whether they say a number, whichever it is.
    pub fn number(&self) -> bool {
        self.ways.contains("{n}") || self.with.parse::<u32>().is_ok()
    }

    /// Whether they may name an app, or a window.
    pub fn names(&self) -> bool {
        self.ways.contains("{}")
    }
}

/// The words of `lang`, line by line.
pub fn words(lang: Lang) -> Vec<Words> {
    let all = Path::new(env!("CARGO_MANIFEST_DIR")).join("../desk-spoken/src/everyday");
    let text = std::fs::read_to_string(all.join(format!("{}.txt", lang.code()))).unwrap();
    let lines = text.lines().filter(|line| !line.starts_with('#'));
    let said = lines.filter_map(|line| line.split_once(" | "));
    let acts = said.filter(|(act, _)| !["before", "after", "drop"].contains(act));
    acts.map(|(act, ways)| {
        let (act, with) = act.split_once(' ').unwrap_or((act, ""));
        Words {
            act: act.to_owned(),
            with: with.to_owned(),
            ways: ways.to_owned(),
        }
    })
    .collect()
}
