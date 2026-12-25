//! Hunks made in a file's text: each is found by its own lines, after the one before it, and keeps the
//! lines the file has where they were not copied to the letter.

use super::{Hunk, Line};
use crate::seek::{near, seek};

/// A hunk whose place was not found, counted from 1, with the line it looks like.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Lost {
    pub hunk: usize,
    pub near: Option<usize>,
}

impl std::fmt::Display for Lost {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "hunk {}: its lines are not there", self.hunk)?;
        match self.near {
            Some(line) => write!(f, "; line {line} looks like its first, read there again"),
            None => write!(f, "; read the file again"),
        }
    }
}

/// `text` with every one of `hunks` made, or which one could not be.
pub fn apply(text: &str, hunks: &[Hunk]) -> Result<String, Lost> {
    let ended = text.ends_with('\n');
    let body = text.strip_suffix('\n').unwrap_or(text);
    let lines: Vec<&str> = if text.is_empty() {
        Vec::new()
    } else {
        body.split('\n').collect()
    };
    let mut out: Vec<String> = Vec::with_capacity(lines.len());
    // The lines of the file already written to the answer.
    let mut done = 0;
    for (at, hunk) in hunks.iter().enumerate() {
        let lost = |near| Lost { hunk: at + 1, near };
        let mut from = done;
        for under in &hunk.under {
            let wanted = [under.as_str()];
            let seen =
                seek(&lines, &wanted, from, false).ok_or_else(|| lost(near(&lines, &wanted)))?;
            from = seen.at + 1;
        }
        let there: Vec<&str> = hunk
            .lines
            .iter()
            .filter_map(|line| match line {
                Line::Keep(line) | Line::Take(line) => Some(line.as_str()),
                Line::Put(_) => None,
            })
            .collect();
        let (start, shift) = if there.is_empty() {
            // Only new lines: under the line named, else at the end of the file.
            let start = if hunk.under.is_empty() {
                lines.len()
            } else {
                from
            };
            (start, Shift::default())
        } else {
            let seen = seek(&lines, &there, from, hunk.last)
                // The line `@@` names may be the first of the hunk's own.
                .or_else(|| {
                    let above = from.checked_sub(1).filter(|above| *above >= done)?;
                    seek(&lines, &there, above, hunk.last)
                })
                .ok_or_else(|| lost(near(&lines, &there)))?;
            let shift = if seen.indented {
                Shift::default()
            } else {
                Shift::between(&there, &lines[seen.at..])
            };
            (seen.at, shift)
        };
        out.extend(lines[done..start].iter().map(|line| (*line).to_owned()));
        let mut at = start;
        for line in &hunk.lines {
            match line {
                Line::Keep(_) => {
                    out.push(lines[at].to_owned());
                    at += 1;
                }
                Line::Take(_) => at += 1,
                Line::Put(line) => out.push(shift.of(line)),
            }
        }
        done = at;
    }
    out.extend(lines[done..].iter().map(|line| (*line).to_owned()));
    let mut text = out.join("\n");
    // A file ends with a line's end, unless it did not before.
    if (ended || lines.is_empty()) && !out.is_empty() {
        text.push('\n');
    }
    Ok(text)
}

/// How a file is indented further, or less far, than the hunk says.
#[derive(Debug, Default)]
struct Shift {
    more: String,
    less: String,
}

impl Shift {
    fn between(said: &[&str], there: &[&str]) -> Self {
        let blank = |line: &str| line[..line.len() - line.trim_start().len()].to_owned();
        let Some((said, there)) = said
            .iter()
            .zip(there)
            .find(|(said, _)| !said.trim().is_empty())
        else {
            return Self::default();
        };
        let (said, there) = (blank(said), blank(there));
        if let Some(more) = there.strip_suffix(&said) {
            Self {
                more: more.to_owned(),
                less: String::new(),
            }
        } else if let Some(less) = said.strip_suffix(&there) {
            Self {
                more: String::new(),
                less: less.to_owned(),
            }
        } else {
            Self::default()
        }
    }

    fn of(&self, line: &str) -> String {
        if line.trim().is_empty() {
            return line.to_owned();
        }
        let line = line.strip_prefix(&self.less).unwrap_or(line);
        format!("{}{line}", self.more)
    }
}

#[cfg(test)]
mod tests {
    use super::super::{Change, parse};
    use super::*;

    /// `text` after the update whose hunks are `hunks`.
    fn patched(text: &str, hunks: &str) -> Result<String, Lost> {
        let changes = parse(&format!("*** Update File: a\n{hunks}")).unwrap();
        let Change::Update { hunks, .. } = &changes[0] else {
            panic!("an update");
        };
        apply(text, hunks)
    }

    #[test]
    fn hunks_are_made_where_their_lines_are() {
        let text = "a\nb\nc\nd\ne\n";
        let done = patched(text, " a\n-b\n+B\n c\n@@\n-e\n+E\n+f\n").unwrap();
        assert_eq!(done, "a\nB\nc\nd\nE\nf\n");
    }

    #[test]
    fn a_line_named_above_tells_two_places_apart() {
        let text = "fn a() {\n    x = 1;\n}\nfn b() {\n    x = 1;\n}\n";
        let done = patched(text, "@@ fn b() {\n-    x = 1;\n+    x = 2;\n").unwrap();
        assert_eq!(done, "fn a() {\n    x = 1;\n}\nfn b() {\n    x = 2;\n}\n");
        // Named above and written again as the hunk's first line.
        let done = patched(text, "@@ fn b() {\n fn b() {\n-    x = 1;\n+    x = 2;\n").unwrap();
        assert_eq!(done, "fn a() {\n    x = 1;\n}\nfn b() {\n    x = 2;\n}\n");
    }

    #[test]
    fn new_lines_alone_go_under_the_line_named_or_to_the_end() {
        assert_eq!(patched("a\nb\n", "@@ a\n+x\n").unwrap(), "a\nx\nb\n");
        assert_eq!(patched("a\nb\n", "+x\n").unwrap(), "a\nb\nx\n");
        assert_eq!(patched("", "+x\n").unwrap(), "x\n");
        assert_eq!(patched("a", "+x\n").unwrap(), "a\nx");
    }

    #[test]
    fn the_last_lines_are_the_ones_at_the_end() {
        let text = "}\nx\n}\n";
        let done = patched(text, "@@\n-}\n+};\n*** End of File\n").unwrap();
        assert_eq!(done, "}\nx\n};\n");
    }

    #[test]
    fn lines_not_copied_to_the_letter_stay_as_the_file_has_them() {
        let text = "\u{201c}title\u{201d}  \nold\n";
        let done = patched(text, " \"title\"\n-old\n+new\n").unwrap();
        assert_eq!(done, "\u{201c}title\u{201d}  \nnew\n");
    }

    #[test]
    fn new_lines_follow_the_files_indentation() {
        let text = "class A:\n        def go(self):\n                one()\n";
        let done = patched(
            text,
            " def go(self):\n-        one()\n+        two()\n+\n+        three()\n",
        );
        assert_eq!(
            done.unwrap(),
            "class A:\n        def go(self):\n                two()\n\n                three()\n"
        );
        let less = patched("a\n  b\n", "     a\n-      b\n+      c\n").unwrap();
        assert_eq!(less, "a\n  c\n");
    }

    #[test]
    fn a_hunk_that_is_not_there_is_named_with_what_looks_like_it() {
        let text = "a\nb\nc\n";
        let lost = patched(text, "-a\n+A\n@@\n-c\n-d\n+x\n").unwrap_err();
        assert_eq!((lost.hunk, lost.near), (2, Some(3)));
        let lost = patched(text, "@@ fn none\n-a\n+A\n").unwrap_err();
        assert_eq!((lost.hunk, lost.near), (1, None));
        // A hunk before the one already made is not looked for backwards.
        assert_eq!(patched(text, "-c\n+C\n@@\n-a\n+A\n").unwrap_err().hunk, 2);
    }

    #[test]
    fn a_file_emptied_is_empty() {
        assert_eq!(patched("a\n", "-a\n").unwrap(), "");
    }
}
