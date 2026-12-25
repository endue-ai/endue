//! Text of a file replaced by other text: every edit must find the text it names, once unless it means
//! every place, and either all of them are made or none is.

use crate::seek::{near, places};

/// One replacement.
#[derive(Debug, Clone, Copy)]
pub struct Edit<'a> {
    pub old: &'a str,
    pub new: &'a str,
    /// Replace it wherever it is, not in the one place it must be.
    pub all: bool,
}

/// Why an edit was not made, and which one (counted from 1).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Missed {
    pub edit: usize,
    pub why: Why,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Why {
    /// It names no text.
    Empty,
    /// Its two texts are the same.
    Same,
    /// The text is not there; the line that looks like its first one.
    NotThere(Option<usize>),
    /// The text is there this many times.
    Many(usize),
}

impl std::fmt::Display for Missed {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "edit {}: ", self.edit)?;
        match self.why {
            Why::Empty => write!(f, "`old` is empty; name the text to replace"),
            Why::Same => write!(f, "`old` and `new` are the same"),
            Why::NotThere(Some(line)) => write!(
                f,
                "the text is not there as given; line {line} begins like it, read there again"
            ),
            Why::NotThere(None) => write!(f, "the text is not there; read the file again"),
            Why::Many(times) => write!(
                f,
                "the text is there {times} times; give more lines around it, or `all` for every one"
            ),
        }
    }
}

/// `text` with every one of `edits` made, in order.
pub fn edit(text: &str, edits: &[Edit<'_>]) -> Result<String, Missed> {
    let mut text = text.to_owned();
    for (at, edit) in edits.iter().enumerate() {
        text = one(&text, edit).map_err(|why| Missed { edit: at + 1, why })?;
    }
    Ok(text)
}

fn one(text: &str, edit: &Edit<'_>) -> Result<String, Why> {
    // A file with LF is edited with LF, however the edit was sent.
    let lf = |said: &str| {
        if text.contains("\r\n") {
            said.to_owned()
        } else {
            said.replace("\r\n", "\n")
        }
    };
    let (old, new) = (lf(edit.old), lf(edit.new));
    if old.is_empty() {
        return Err(Why::Empty);
    }
    if old == new {
        return Err(Why::Same);
    }
    if let Some(done) = exact(text, &old, &new, edit.all)? {
        return Ok(done);
    }
    // The numbers a read shows before each line, copied with the text.
    if let Some(bare) = unnumbered(&old) {
        let new = unnumbered(&new).unwrap_or_else(|| new.clone());
        if let Some(done) = exact(text, &bare, &new, edit.all)? {
            return Ok(done);
        }
    }
    by_lines(text, &old, &new, edit.all)
}

fn exact(text: &str, old: &str, new: &str, all: bool) -> Result<Option<String>, Why> {
    match text.matches(old).count() {
        0 => Ok(None),
        1 => Ok(Some(text.replacen(old, new, 1))),
        _ if all => Ok(Some(text.replace(old, new))),
        times => Err(Why::Many(times)),
    }
}

/// The same with whole lines that differ only in the blanks at their ends.
fn by_lines(text: &str, old: &str, new: &str, all: bool) -> Result<String, Why> {
    let lines: Vec<&str> = text.split('\n').collect();
    let whole = old.strip_suffix('\n').unwrap_or(old);
    let wanted: Vec<&str> = whole.split('\n').collect();
    let found = places(&lines, &wanted);
    // A single line without anything around it says too little to be taken loosely.
    let found = if wanted.iter().all(|line| line.trim().is_empty()) {
        Vec::new()
    } else {
        found
    };
    match found.len() {
        0 => return Err(Why::NotThere(near(&lines, &wanted))),
        1 => {}
        _ if all => {}
        times => return Err(Why::Many(times)),
    }
    // Where each line starts, and one past the end of the text.
    let mut starts = vec![0];
    starts.extend(lines.iter().scan(0, |at, line| {
        *at += line.len() + 1;
        Some(*at)
    }));
    let line_end = usize::from(whole.len() < old.len());
    let mut out = String::with_capacity(text.len());
    let mut at = 0;
    for place in found {
        let start = starts[place];
        // Two places that share a line are one.
        if start < at {
            continue;
        }
        out.push_str(&text[at..start]);
        out.push_str(new);
        at = (starts[place + wanted.len()] - 1 + line_end).min(text.len());
    }
    out.push_str(&text[at..]);
    Ok(out)
}

/// `text` without the `12: ` before each of its lines, or none when a line has no such number.
fn unnumbered(text: &str) -> Option<String> {
    let bare: Option<Vec<&str>> = text
        .split('\n')
        .map(|line| {
            if line.is_empty() {
                return Some(line);
            }
            let (number, rest) = line.split_once(':')?;
            let is = !number.is_empty() && number.bytes().all(|byte| byte.is_ascii_digit());
            is.then(|| rest.strip_prefix(' ').unwrap_or(rest))
        })
        .collect();
    bare.map(|lines| lines.join("\n"))
        .filter(|bare| bare != text)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn swap<'a>(old: &'a str, new: &'a str) -> Edit<'a> {
        Edit {
            old,
            new,
            all: false,
        }
    }

    fn why(text: &str, one: Edit<'_>) -> Why {
        edit(text, &[one]).unwrap_err().why
    }

    #[test]
    fn edits_are_made_in_order_and_all_or_none() {
        let text = "let a = 1;\nlet b = 2;\n";
        let done = edit(
            text,
            &[
                swap("a = 1", "a = 3"),
                swap("a = 3;\nlet b", "a = 4;\nlet c"),
            ],
        );
        assert_eq!(done.unwrap(), "let a = 4;\nlet c = 2;\n");
        let missed = edit(text, &[swap("a = 1", "a = 3"), swap("nothing", "x")]).unwrap_err();
        assert_eq!(missed.edit, 2);
        assert_eq!(missed.why, Why::NotThere(None));
    }

    #[test]
    fn a_text_in_several_places_needs_more_around_it_or_all() {
        let text = "x = 1\ny = 1\n";
        assert_eq!(why(text, swap("1", "2")), Why::Many(2));
        let all = Edit {
            all: true,
            ..swap("1", "2")
        };
        assert_eq!(edit(text, &[all]).unwrap(), "x = 2\ny = 2\n");
    }

    #[test]
    fn nothing_to_do_is_an_error() {
        assert_eq!(why("a", swap("", "b")), Why::Empty);
        assert_eq!(why("a", swap("a", "a")), Why::Same);
    }

    #[test]
    fn blanks_at_line_ends_do_not_matter() {
        let text = "fn a() {   \n    one();\n}\nend\n";
        let done = edit(text, &[swap("fn a() {\n    one();\n}\n", "fn a() {}\n")]).unwrap();
        assert_eq!(done, "fn a() {}\nend\n");
        let done = edit(
            text,
            &[swap("fn a() {\n    one();", "fn a() {\n    two();")],
        )
        .unwrap();
        assert_eq!(done, "fn a() {\n    two();\n}\nend\n");
        // Taken away whole.
        let done = edit(text, &[swap("fn a() {\n    one();\n}\n", "")]).unwrap();
        assert_eq!(done, "end\n");
        // The last line has no end to take away.
        let done = edit("a\nb  ", &[swap("b\n", "c\n")]).unwrap();
        assert_eq!(done, "a\nc\n");
        let twice = "a \nb\na\t\nb\n";
        assert_eq!(why(twice, swap("a\nb", "c")), Why::Many(2));
    }

    #[test]
    fn the_numbers_a_read_shows_are_no_part_of_the_text() {
        let text = "one\ntwo\n\nthree\n";
        let done = edit(text, &[swap("2: two\n\n4: three", "2: 둘\n\n4: 셋")]).unwrap();
        assert_eq!(done, "one\n둘\n\n셋\n");
        let done = edit(text, &[swap("2: two", "zwei")]).unwrap();
        assert_eq!(done, "one\nzwei\n\nthree\n");
        // Text that has numbers of its own is taken as it is.
        let yaml = "8080: web\n";
        assert_eq!(
            edit(yaml, &[swap("8080: web", "8080: api")]).unwrap(),
            "8080: api\n"
        );
    }

    #[test]
    fn a_miss_says_which_line_looks_like_it() {
        let text = "a\n    if ready {\n        go();\n";
        let missed = why(text, swap("if ready {\n    stop();", "x"));
        assert_eq!(missed, Why::NotThere(Some(2)));
    }

    #[test]
    fn line_ends_sent_as_crlf_match_a_file_with_lf() {
        assert_eq!(
            edit("a\nb\n", &[swap("a\r\nb", "a\r\nc")]).unwrap(),
            "a\nc\n"
        );
    }
}
