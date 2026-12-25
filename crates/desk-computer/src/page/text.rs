//! A page's words put together: what stands between two of them comes from the blocks they are in
//! and, where that leaves it open, from where they are on the page.

use std::collections::HashSet;

use crate::Rect;

/// What stands between two pieces of text, the widest that lies between them.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, PartialOrd, Ord)]
pub(super) enum Gap {
    /// Nothing: a word goes on.
    #[default]
    None,
    Space,
    /// A new line.
    Line,
    /// An empty line.
    Part,
    /// The next cell of a table's row, whatever blocks the cells hold.
    Cell,
    /// The next row of a table.
    Row,
}

/// How far apart two pieces on one line are when a space stands between them, in points.
const APART: f64 = 1.0;

#[derive(Debug, Default)]
pub(super) struct Text {
    out: String,
    most: usize,
    /// How many characters it has, and how many pieces were put in.
    chars: usize,
    pieces: usize,
    full: bool,
    gap: Gap,
    /// Where the last piece is, and whether white space ended it.
    last: Option<Rect>,
    open: bool,
    /// The last piece, when it is a control's name: its label may say it again.
    named: Option<String>,
    /// What was said where: a table tells a cell in its row and again in its column.
    said: HashSet<(String, [u64; 4])>,
}

impl Text {
    pub(super) fn new(most: usize) -> Self {
        Self {
            most,
            ..Self::default()
        }
    }

    pub(super) fn pieces(&self) -> usize {
        self.pieces
    }

    /// Whether no more fits.
    pub(super) fn is_full(&self) -> bool {
        self.full
    }

    pub(super) fn into_text(self) -> String {
        self.out
    }

    pub(super) fn gap(&mut self, gap: Gap) {
        self.gap = self.gap.max(gap);
    }

    /// Put in a control's `name`.
    pub(super) fn name(&mut self, name: &str, frame: Option<Rect>) {
        self.say(name, frame);
        self.named = Some(plain(name));
    }

    /// Put in the words of a text at `frame`.
    pub(super) fn say(&mut self, words: &str, frame: Option<Rect>) {
        let text = plain(words);
        if text.is_empty() {
            self.gap(Gap::Space);
            return;
        }
        if self.named.take().is_some_and(|name| name == text) {
            return;
        }
        if frame.is_some_and(|frame| !self.said.insert((text.clone(), sides(frame)))) {
            return;
        }
        let between = self.between(words, frame);
        let room = self.most.saturating_sub(self.chars);
        for c in between.chars().chain(text.chars()).take(room) {
            self.out.push(c);
        }
        let wanted = between.chars().count() + text.chars().count();
        self.full = wanted > room;
        self.chars += wanted.min(room);
        self.pieces += 1;
        self.gap = Gap::None;
        self.last = frame;
        self.open = words.ends_with(char::is_whitespace);
    }

    fn between(&self, words: &str, frame: Option<Rect>) -> &'static str {
        if self.out.is_empty() {
            return "";
        }
        let hole = self
            .last
            .zip(frame)
            .and_then(|(last, next)| beside(last, next));
        match self.gap {
            Gap::Row => "\n",
            Gap::Cell => " | ",
            Gap::Part => "\n\n",
            // Blocks set side by side read as one line.
            Gap::Line if hole.is_some() => " ",
            Gap::Line => "\n",
            Gap::Space => " ",
            Gap::None => {
                let space = self.open
                    || words.starts_with(char::is_whitespace)
                    || hole.is_some_and(|hole| hole > APART);
                if space { " " } else { "" }
            }
        }
    }
}

/// `words` with every run of white space as one space, and none round them.
fn plain(words: &str) -> String {
    words.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// A frame to the point, to tell whether two are the same place.
fn sides(frame: Rect) -> [u64; 4] {
    // Nothing added makes a nought below zero the one nought.
    [frame.x, frame.y, frame.width, frame.height].map(|side| (side.round() + 0.0).to_bits())
}

/// How far right of `last` `next` begins, when both are single lines on the same one.
fn beside(last: Rect, next: Rect) -> Option<f64> {
    let (low, high) = (last.height.min(next.height), last.height.max(next.height));
    let shared = (last.y + last.height).min(next.y + next.height) - last.y.max(next.y);
    let hole = next.x - (last.x + last.width);
    (high <= low * 2.0 && shared >= low / 2.0 && hole >= -APART).then_some(hole)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(x: f64, y: f64, width: f64) -> Option<Rect> {
        Some(Rect::new(x, y, width, 16.0))
    }

    #[test]
    fn a_word_goes_on_and_a_new_block_begins_a_line() {
        let mut text = Text::new(100);
        text.say("This is a ", None);
        text.say("link", None);
        text.say(", you see", None);
        text.gap(Gap::Line);
        text.say("Next\n  one", None);
        text.gap(Gap::Line);
        text.gap(Gap::Part);
        text.say("Heading", None);
        assert_eq!(
            text.into_text(),
            "This is a link, you see\nNext one\n\nHeading"
        );
    }

    #[test]
    fn where_it_is_tells_what_the_blocks_do_not() {
        let mut text = Text::new(200);
        text.say("이름", at(0.0, 10.0, 30.0));
        text.gap(Gap::Line);
        text.say("날짜", at(120.0, 12.0, 30.0));
        text.gap(Gap::Line);
        text.say("견적서", at(0.0, 40.0, 40.0));
        // One word in two pieces, then two words with nothing between them but room.
        text.say(".pdf", at(40.0, 40.0, 20.0));
        text.say("12MB", at(80.0, 40.0, 30.0));
        // A column beside a tall paragraph is not its next words.
        text.gap(Gap::Line);
        text.say("Long text", Some(Rect::new(0.0, 80.0, 200.0, 160.0)));
        text.gap(Gap::Line);
        text.say("Aside", at(220.0, 80.0, 40.0));
        assert_eq!(
            text.into_text(),
            "이름 날짜\n견적서.pdf 12MB\nLong text\nAside"
        );
    }

    #[test]
    fn a_tables_cells_stand_in_rows_and_are_said_once() {
        let mut text = Text::new(200);
        let rows = [["Total", "0"], ["Left", "0"]];
        for (y, row) in [0.0, 20.0].into_iter().zip(rows) {
            text.gap(Gap::Row);
            for (x, cell) in [0.0, 60.0].into_iter().zip(row) {
                text.gap(Gap::Cell);
                text.gap(Gap::Line);
                text.say(cell, at(x, y, 40.0));
            }
        }
        // The same cells again, told by their column.
        text.gap(Gap::Line);
        text.say("Total", at(0.0, 0.0, 40.0));
        text.say("Left", at(0.0, 20.0, 40.0));
        assert_eq!(text.into_text(), "Total | 0\nLeft | 0");
    }

    #[test]
    fn a_name_its_label_says_again_is_said_once() {
        let mut text = Text::new(200);
        text.name("Buy  milk", None);
        text.say("Buy milk", None);
        text.gap(Gap::Line);
        text.say("Buy milk", None);
        assert_eq!(text.into_text(), "Buy milk\nBuy milk");
    }

    #[test]
    fn it_ends_at_the_character_where_no_more_fits() {
        let mut text = Text::new(5);
        text.say("가나다", None);
        assert!(!text.is_full());
        text.gap(Gap::Line);
        text.say("a", None);
        assert!(!text.is_full(), "exactly full is not cut");
        text.say("라마", None);
        assert!(text.is_full());
        assert_eq!(text.into_text(), "가나다\na");
        let mut none = Text::new(0);
        none.say("  ", None);
        assert!(!none.is_full());
        none.say("a", None);
        assert!(none.is_full() && none.into_text().is_empty());
    }
}
