//! One word of a line: its quotes and escapes, and what the shell makes of it as it runs, whose own
//! lines are read too.

use super::Word;
use super::shell::{DEPTH, Reader, nested};

impl Reader<'_> {
    /// One word, up to a blank or a separator.
    pub(super) fn word(&mut self) -> Word {
        let mut word = Word::default();
        let start = self.at;
        while let Some(c) = self.peek(0) {
            match c {
                ' ' | '\t' | '\r' | '\n' | ';' | '&' | '|' | '<' | '>' | '(' | ')' => break,
                '\\' => {
                    if let Some(next) = self.peek(1).filter(|next| *next != '\n') {
                        word.text.push(next);
                    }
                    self.at = (self.at + 2).min(self.chars.len());
                }
                '\'' => {
                    self.at += 1;
                    self.until('\'', &mut word);
                }
                '"' => {
                    self.at += 1;
                    self.double(&mut word);
                }
                '$' | '`' => self.made(&mut word),
                _ => {
                    word.pattern |= matches!(c, '*' | '?') || (c == ']' && word.text.contains('['));
                    word.loose |= c == '{' && self.braces();
                    word.text.push(c);
                    self.at += 1;
                }
            }
        }
        if self.at == start {
            // Not a word at all: never stand still.
            self.at += 1;
        }
        word
    }

    /// `{a,b}` and `{1..3}`, which the shell writes out; `{}` it leaves.
    fn braces(&self) -> bool {
        let rest = &self.chars[self.at..];
        let close = rest.iter().take(4_096).position(|c| *c == '}');
        let inside = close.map_or(&[][..], |close| &rest[1..close]);
        inside.contains(&',') || inside.windows(2).any(|two| two == ['.', '.'])
    }

    fn until(&mut self, close: char, word: &mut Word) {
        while let Some(c) = self.peek(0) {
            self.at += 1;
            if c == close {
                return;
            }
            word.text.push(c);
        }
        self.out.unclear = true;
    }

    fn double(&mut self, word: &mut Word) {
        while let Some(c) = self.peek(0) {
            match c {
                '"' => {
                    self.at += 1;
                    return;
                }
                '\\' => {
                    match self.peek(1) {
                        Some(next @ ('"' | '\\' | '$' | '`')) => word.text.push(next),
                        Some('\n') | None => {}
                        Some(next) => word.text.extend(['\\', next]),
                    }
                    self.at = (self.at + 2).min(self.chars.len());
                }
                '$' | '`' => self.made(word),
                _ => {
                    word.text.push(c);
                    self.at += 1;
                }
            }
        }
        self.out.unclear = true;
    }

    /// `$…` or a backtick: what the shell makes as it runs, with the lines in it read too.
    fn made(&mut self, word: &mut Word) {
        let start = self.at;
        match (self.peek(0), self.peek(1)) {
            (Some('`'), _) => {
                self.at += 1;
                self.inner('`');
            }
            (_, Some('(')) if self.peek(2) == Some('(') => {
                self.at += 3;
                self.sum();
            }
            (_, Some('(')) => {
                self.at += 2;
                self.inner(')');
            }
            (_, Some('{')) => {
                self.at += 2;
                let mut inside = Word::default();
                self.until('}', &mut inside);
                self.within(&inside.text);
            }
            // `$'…'` is a quote of its own, with escapes no program's name needs.
            (_, Some('\'')) => {
                self.at += 2;
                self.until('\'', word);
                word.loose |= word.text.contains('\\');
                return;
            }
            (_, Some(c)) if c.is_alphanumeric() || "_@*#?$!-".contains(c) => {
                self.at += 2;
                while self
                    .peek(0)
                    .is_some_and(|c| c.is_alphanumeric() || c == '_')
                {
                    self.at += 1;
                }
            }
            _ => {
                self.at += 1;
                word.text.push('$');
                return;
            }
        }
        word.loose = true;
        word.text.extend(&self.chars[start..self.at]);
    }

    /// The line up to `close`, which opens and closes like it inside, read as one of its own.
    pub(super) fn inner(&mut self, close: char) {
        let start = self.at;
        let mut open = 1;
        let mut quote = None;
        while let Some(c) = self.peek(0) {
            self.at += 1;
            match (quote, c) {
                (_, '\\') if quote != Some('\'') => self.at += 1,
                (Some(q), c) if q == c => quote = None,
                (Some('\''), _) => {}
                (None, '\'' | '"') if close != '`' => quote = Some(c),
                (_, '(') if close == ')' && quote.is_none() => open += 1,
                (_, c) if c == close && quote.is_none() => {
                    open -= 1;
                    if open == 0 {
                        break;
                    }
                }
                _ => {}
            }
        }
        self.at = self.at.min(self.chars.len());
        if open > 0 {
            self.out.unclear = true;
        }
        let end = if open == 0 { self.at - 1 } else { self.at };
        let line: String = self.chars[start..end].iter().collect();
        nested(&line, self.depth + 1, self.out);
    }

    /// `((…))` after its two parentheses: a sum, or two groups that begin together.
    pub(super) fn sum(&mut self) {
        let start = self.at;
        let mut open = 2;
        while let Some(c) = self.peek(0) {
            self.at += 1;
            open += i32::from(c == '(') - i32::from(c == ')');
            if open == 0 {
                break;
            }
        }
        self.out.unclear |= open > 0;
        let text: String = self.chars[start..self.at].iter().collect();
        // A sum never has two names side by side; a command almost always has.
        let words: Vec<&str> = text.split_whitespace().collect();
        let command = words.windows(2).any(|two| {
            two[0].ends_with(char::is_alphanumeric)
                && two[1].starts_with(|c: char| c.is_alphanumeric() || "-./~$".contains(c))
                && !(two[1] == "-" || two[1] == "/")
        });
        if command {
            nested(&text, self.depth + 1, self.out);
        } else {
            self.within(&text);
        }
    }

    /// The substitutions inside `text` that is no line itself.
    pub(super) fn within(&mut self, text: &str) {
        if !text.contains("$(") && !text.contains('`') {
            return;
        }
        if self.depth >= DEPTH {
            self.out.unclear = true;
            return;
        }
        let mut inside = Reader::new(text, self.depth + 1, self.out);
        while let Some(c) = inside.peek(0) {
            match c {
                '\\' => inside.at += 2,
                '$' | '`' => inside.made(&mut Word::default()),
                _ => inside.at += 1,
            }
        }
    }
}
