//! What a program prints, as a person would read it in the end: its bytes as text, colours and cursor
//! moves taken out, and of a line written over itself (a progress bar) only what was left of it.

/// A program's output on its way to text. A character, a control sequence or a line that is cut
/// between two pieces is put together again.
#[derive(Debug, Default)]
pub struct Printed {
    /// Bytes of a character that has not come whole.
    half: Vec<u8>,
    /// The line being written, and where in it the next character goes.
    line: Vec<char>,
    at: usize,
    state: State,
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
enum State {
    #[default]
    Text,
    /// After ESC.
    Escape,
    /// In `ESC [ …`, up to its letter.
    Control,
    /// In `ESC ] …` or another string, up to BEL or `ESC \\`.
    Told,
    ToldEscape,
    /// One character after `ESC (` and the like.
    One,
}

/// The longest line held; more of it is left out.
const LINE: usize = 64 * 1024;

impl Printed {
    /// The whole lines `bytes` end, each with its line end.
    pub fn more(&mut self, bytes: &[u8]) -> String {
        self.half.extend_from_slice(bytes);
        let bytes = std::mem::take(&mut self.half);
        let mut out = String::new();
        let mut rest = bytes.as_slice();
        while !rest.is_empty() {
            match std::str::from_utf8(rest) {
                Ok(text) => {
                    self.text(text, &mut out);
                    break;
                }
                Err(why) => {
                    let (good, bad) = rest.split_at(why.valid_up_to());
                    self.text(std::str::from_utf8(good).unwrap_or_default(), &mut out);
                    let Some(long) = why.error_len() else {
                        self.half = bad.to_vec();
                        break;
                    };
                    self.put(char::REPLACEMENT_CHARACTER, &mut out);
                    rest = &bad[long..];
                }
            }
        }
        out
    }

    /// The line not ended yet: a question, or a bar still moving.
    pub fn line(&self) -> String {
        let line: String = self.line.iter().collect();
        line.trim_end().to_owned()
    }

    /// What is left once no more comes.
    pub fn end(&mut self) -> String {
        self.at = 0;
        let line: String = std::mem::take(&mut self.line).into_iter().collect();
        line.trim_end().to_owned()
    }

    fn text(&mut self, text: &str, out: &mut String) {
        for c in text.chars() {
            self.put(c, out);
        }
    }

    fn put(&mut self, c: char, out: &mut String) {
        match (self.state, c) {
            (State::Text, '\u{1b}') => self.state = State::Escape,
            (State::Text, '\n') => {
                self.at = 0;
                let line: String = self.line.drain(..).collect();
                out.push_str(line.trim_end_matches([' ', '\r']));
                out.push('\n');
            }
            (State::Text, '\r') => self.at = 0,
            (State::Text, '\u{8}') => self.at = self.at.saturating_sub(1),
            (State::Text, '\t') => self.write('\t'),
            (State::Text, c) if c.is_control() => {}
            (State::Text, c) => self.write(c),
            (State::Escape, '[') => self.state = State::Control,
            (State::Escape, ']' | 'P' | 'X' | '^' | '_') => self.state = State::Told,
            (State::Escape, '(' | ')' | '*' | '+' | '#' | '%') => self.state = State::One,
            (State::Escape | State::One, _) => self.state = State::Text,
            (State::Control, '@'..='~') => {
                self.state = State::Text;
                match c {
                    // The line, or the rest of it, is wiped.
                    'K' => self.line.truncate(self.at),
                    'G' => self.at = 0,
                    _ => {}
                }
            }
            (State::Control, _) => {}
            (State::Told, '\u{7}') => self.state = State::Text,
            (State::Told, '\u{1b}') => self.state = State::ToldEscape,
            (State::Told, _) => {}
            (State::ToldEscape, _) => {
                self.state = if c == '\\' { State::Text } else { State::Told };
            }
        }
    }

    fn write(&mut self, c: char) {
        if self.at < self.line.len() {
            self.line[self.at] = c;
        } else if self.line.len() < LINE {
            self.line.push(c);
        } else {
            return;
        }
        self.at += 1;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn all(pieces: &[&[u8]]) -> String {
        let mut printed = Printed::default();
        let mut out: String = pieces.iter().map(|piece| printed.more(piece)).collect();
        out.push_str(&printed.end());
        out
    }

    #[test]
    fn colours_and_titles_are_taken_out() {
        assert_eq!(
            all(&[b"\x1b[1;32mok\x1b[0m done\r\n\x1b]0;title\x07next\x1b(B\x1b]8;;http://a\x1b\\link\x1b]8;;\x1b\\\n"]),
            "ok done\nnextlink\n"
        );
    }

    #[test]
    fn a_bar_leaves_only_its_last_state() {
        assert_eq!(all(&[b" 10%\r 50%\r100% done\n"]), "100% done\n");
        assert_eq!(all(&[b"downloading 1 of 20\r\x1b[Kdone\n"]), "done\n");
        assert_eq!(all(&[b"abc\x08\x08X\n"]), "aXc\n");
        assert_eq!(all(&[b"windows\r\nends\r\n"]), "windows\nends\n");
    }

    #[test]
    fn a_character_and_a_sequence_cut_in_two_are_whole_again() {
        let text = "한글 \u{1b}[31m빨강\u{1b}[0m\n".as_bytes();
        for cut in 0..text.len() {
            assert_eq!(all(&[&text[..cut], &text[cut..]]), "한글 빨강\n", "{cut}");
        }
        let each: Vec<&[u8]> = text.chunks(1).collect();
        assert_eq!(all(&each), "한글 빨강\n");
    }

    #[test]
    fn a_line_not_ended_is_known_and_bytes_that_are_no_text_do_not_stop_it() {
        let mut printed = Printed::default();
        assert_eq!(printed.more(b"one\nPassword: "), "one\n");
        assert_eq!(printed.line(), "Password:");
        assert_eq!(printed.end(), "Password:");
        assert_eq!(printed.end(), "");
        assert_eq!(all(&[b"a\xff\xfeb\n\xe2\x82"]), "a\u{fffd}\u{fffd}b\n");
    }

    #[test]
    fn a_line_without_end_is_held_to_a_bound() {
        let mut printed = Printed::default();
        for _ in 0..40 {
            printed.more(&[b'x'; 8_192]);
        }
        assert_eq!(printed.line().len(), LINE);
    }
}
