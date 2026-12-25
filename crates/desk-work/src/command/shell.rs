//! The shell's grammar as far as finding every command in a line takes: separators, redirections, text
//! given in the line, and its words (`quoted`).

use super::words::unwrap;
use super::{Line, Simple, Word};

/// How deep substitutions and shells inside one another are followed.
pub(super) const DEPTH: usize = 12;
/// Words that come before a command, or end one, without being it.
const BEFORE: [&str; 13] = [
    "if", "then", "elif", "else", "while", "until", "do", "!", "{", "}", "fi", "done", "esac",
];
/// Words whose line up to its end names no program: a loop's list, a `case`'s value.
const LISTS: [&str; 4] = ["for", "select", "case", "function"];

/// `line` taken apart.
pub(super) fn read(line: &str) -> Line {
    let mut out = Line::default();
    nested(line, 0, &mut out);
    out
}

/// The commands of `line`, `depth` lines inside the first, onto `out`.
pub(super) fn nested(line: &str, depth: usize, out: &mut Line) {
    if depth > DEPTH {
        out.unclear = true;
        return;
    }
    Reader::new(line, depth, out).run();
}

/// Where the reading of one line stands.
pub(super) struct Reader<'a> {
    pub(super) chars: Vec<char>,
    pub(super) at: usize,
    pub(super) depth: usize,
    /// The words that end the text given below the line, and whether it is taken as it is.
    ends: Vec<(String, bool)>,
    now: Simple,
    /// In a loop's or a `case`'s own words.
    list: bool,
    pub(super) out: &'a mut Line,
}

impl<'a> Reader<'a> {
    pub(super) fn new(line: &str, depth: usize, out: &'a mut Line) -> Self {
        Self {
            chars: line.chars().collect(),
            at: 0,
            depth,
            ends: Vec::new(),
            now: Simple::default(),
            list: false,
            out,
        }
    }

    pub(super) fn peek(&self, ahead: usize) -> Option<char> {
        self.chars.get(self.at + ahead).copied()
    }

    fn run(&mut self) {
        while let Some(c) = self.peek(0) {
            match c {
                '\n' => {
                    self.at += 1;
                    self.given();
                    self.end();
                }
                ' ' | '\t' | '\r' => self.at += 1,
                '\\' if self.peek(1) == Some('\n') => self.at += 2,
                '#' => {
                    while self.peek(0).is_some_and(|c| c != '\n') {
                        self.at += 1;
                    }
                }
                '&' if self.peek(1) == Some('>') => {
                    self.at += 2;
                    self.redirect(true);
                }
                '(' if self.peek(1) == Some('(') && self.now.words.is_empty() => {
                    self.at += 2;
                    self.sum();
                }
                ';' | '&' | '|' | '(' | ')' => {
                    self.at += 1;
                    self.end();
                }
                '<' | '>' => self.arrow(),
                '0'..='9' if self.numbered_arrow() => {}
                _ => {
                    let word = self.word();
                    self.take(word);
                }
            }
        }
        self.end();
    }

    /// A word of the command being read, or one of the grammar's own.
    fn take(&mut self, word: Word) {
        if self.list && word.text == "{" {
            // `function name {`: what follows is its body.
            self.now = Simple::default();
            self.list = false;
            return;
        }
        if self.now.words.is_empty() {
            if BEFORE.contains(&word.text.as_str()) {
                self.list = false;
                return;
            }
            self.list |= LISTS.contains(&word.text.as_str());
            let named = word.text.split_once('=').is_some_and(|(name, _)| {
                !name.is_empty() && name.chars().all(|c| c.is_alphanumeric() || c == '_')
            });
            if named {
                self.now.sets.push(word.text);
                return;
            }
        }
        self.now.words.push(word);
    }

    /// The command being read is over.
    fn end(&mut self) {
        let command = std::mem::take(&mut self.now);
        let list = std::mem::take(&mut self.list);
        if list || (command.words.is_empty() && command.writes.is_empty()) {
            return;
        }
        unwrap(command, self.depth, self.out);
    }

    /// `2>` and the like: a number right before an arrow is no word.
    fn numbered_arrow(&mut self) -> bool {
        let mut ahead = 0;
        while self.peek(ahead).is_some_and(|c| c.is_ascii_digit()) {
            ahead += 1;
        }
        if !matches!(self.peek(ahead), Some('<' | '>')) {
            return false;
        }
        self.at += ahead;
        self.arrow();
        true
    }

    fn arrow(&mut self) {
        let into = self.peek(0) == Some('>');
        match (self.peek(0), self.peek(1)) {
            // `<(…)` and `>(…)`: a line of its own.
            (_, Some('(')) => {
                self.at += 2;
                self.inner(')');
                self.now.words.push(Word {
                    text: "/dev/fd".to_owned(),
                    loose: true,
                    pattern: false,
                });
            }
            (Some('<'), Some('<')) if self.peek(2) == Some('<') => {
                self.at += 3;
                let text = self.next_word().text;
                self.now.given.push(text);
            }
            (Some('<'), Some('<')) => {
                self.at += 2;
                if self.peek(0) == Some('-') {
                    self.at += 1;
                }
                self.blanks();
                let quoted = matches!(self.peek(0), Some('\'' | '"' | '\\'));
                let end = self.word().text;
                self.ends.push((end, quoted));
            }
            _ => {
                self.at += 1;
                self.redirect(into);
            }
        }
    }

    /// Where a redirection goes, after its first arrow.
    fn redirect(&mut self, into: bool) {
        let mut writes = into;
        while let Some(c @ ('>' | '|' | '&')) = self.peek(0) {
            self.at += 1;
            writes |= c == '>';
        }
        let to = self.next_word();
        let descriptor = to.text.chars().all(|c| c.is_ascii_digit() || c == '-');
        if writes && !descriptor && !to.text.starts_with("/dev/") {
            self.now.writes.push(to.text);
        }
    }

    fn blanks(&mut self) {
        while matches!(self.peek(0), Some(' ' | '\t')) {
            self.at += 1;
        }
    }

    fn next_word(&mut self) -> Word {
        self.blanks();
        self.word()
    }

    /// The texts given below this line (`<<END`), each up to its end.
    fn given(&mut self) {
        for (end, quoted) in std::mem::take(&mut self.ends) {
            let mut text = String::new();
            while self.at < self.chars.len() {
                let rest = &self.chars[self.at..];
                let long = rest.iter().position(|c| *c == '\n').unwrap_or(rest.len());
                let line: String = rest[..long].iter().collect();
                self.at += (long + 1).min(rest.len());
                if line.trim_start_matches('\t') == end {
                    break;
                }
                text.push_str(&line);
                text.push('\n');
            }
            if !quoted {
                self.within(&text);
            }
            self.now.given.push(text);
        }
    }
}
