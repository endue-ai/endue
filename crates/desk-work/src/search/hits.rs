//! One file's lines that match, and how they are shown.

use std::fs;
use std::ops::Range;
use std::path::Path;

use regex::Regex;

use crate::secret::holds_secrets;
use crate::text::{MOST_EDITED, SNIFF, Text, looks_binary};

/// The characters a line shows; of a longer one the part around the match is shown.
const LINE: usize = 500;
/// The lines one match shows when it runs over several.
const OVER: usize = 10;

/// Why a file was not searched.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Skipped {
    Secret,
    Large,
    NoText,
}

/// The matches of one file.
#[derive(Debug, Default)]
pub(super) struct Hits {
    pub count: usize,
    /// Whether the file holds more than were asked for.
    pub more: bool,
    /// Each match with the lines around it: their numbers and what they show.
    blocks: Vec<Vec<Shown>>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Shown {
    number: usize,
    matched: bool,
    text: String,
}

/// The lines of the file at `path` that `pattern` matches, `most` at most, with `around` lines before
/// and after each.
pub(super) fn hits(
    path: &Path,
    pattern: &Regex,
    around: usize,
    most: usize,
) -> Result<Hits, Skipped> {
    if holds_secrets(path) {
        return Err(Skipped::Secret);
    }
    let size = fs::metadata(path).map_err(|_| Skipped::NoText)?.len();
    if size > MOST_EDITED {
        return Err(Skipped::Large);
    }
    let bytes = fs::read(path).map_err(|_| Skipped::NoText)?;
    let head = usize::try_from(SNIFF).map_or(&bytes[..], |head| &bytes[..bytes.len().min(head)]);
    if looks_binary(head) {
        return Err(Skipped::NoText);
    }
    match Text::of(&bytes) {
        Some(text) => Ok(of(&text.text, pattern, around, most)),
        None => Ok(of(&String::from_utf8_lossy(&bytes), pattern, around, most)),
    }
}

fn of(text: &str, pattern: &Regex, around: usize, most: usize) -> Hits {
    let mut out = Hits::default();
    if !pattern.is_match(text) {
        return out;
    }
    let lines: Vec<&str> = text.split_inclusive('\n').collect();
    // Where each line starts.
    let mut starts = Vec::with_capacity(lines.len());
    let mut at = 0;
    for line in &lines {
        starts.push(at);
        at += line.len();
    }
    let line_of = |offset: usize| starts.partition_point(|start| *start <= offset).max(1) - 1;
    let mut from = 0;
    while from < text.len()
        && let Some(found) = pattern.find_at(text, from)
        && found.start() < text.len()
    {
        if out.count == most {
            out.more = true;
            break;
        }
        let first = line_of(found.start());
        // A match that ends with a line's end is over with that line.
        let last = line_of(found.end().max(found.start() + 1) - 1).min(first + OVER - 1);
        let shown = first.saturating_sub(around)..(last + around + 1).min(lines.len());
        let block = shown.map(|line| {
            let matched = (first..=last).contains(&line);
            let near = if line == first {
                found.start() - starts[line]
            } else {
                0
            };
            Shown {
                number: line + 1,
                matched,
                text: part(lines[line].trim_end_matches(['\n', '\r']), near),
            }
        });
        out.blocks.push(block.collect());
        out.count += 1;
        from = starts.get(last + 1).copied().unwrap_or(text.len());
    }
    out
}

/// `line`, or the part of a long one around the byte `near`.
fn part(line: &str, near: usize) -> String {
    if line.chars().nth(LINE).is_none() {
        return line.to_owned();
    }
    let before = line.get(..near).unwrap_or_default().chars().count();
    let first = before.saturating_sub(LINE / 3);
    let part: String = line.chars().skip(first).take(LINE).collect();
    let more = line.chars().nth(first + LINE).is_some();
    format!(
        "{}{part}{}",
        if first > 0 { "…" } else { "" },
        if more { "…" } else { "" }
    )
}

impl Hits {
    /// The matches of `which` as text: a line a match and the lines around it share is shown once, and
    /// `--` stands where lines between are left out.
    pub(super) fn shown(&self, which: Range<usize>) -> String {
        let mut lines: Vec<&Shown> = Vec::new();
        for line in self.blocks.get(which).unwrap_or_default().iter().flatten() {
            match lines.iter_mut().rev().find(|had| had.number <= line.number) {
                Some(had) if had.number == line.number => {
                    if line.matched {
                        *had = line;
                    }
                }
                _ => lines.push(line),
            }
        }
        let around = self.blocks.iter().any(|block| block.len() > 1);
        let mut out = String::new();
        let mut before: Option<usize> = None;
        for line in lines {
            if around && before.is_some_and(|before| before + 1 < line.number) {
                out.push_str("--\n");
            }
            let mark = if line.matched { ':' } else { '-' };
            out.push_str(&format!("{}{mark} {}\n", line.number, line.text));
            before = Some(line.number);
        }
        out
    }
}
