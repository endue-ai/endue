//! A patch's text as what it does to each file.

use super::{Change, Hunk, Line};

const BEGIN: &str = "*** Begin Patch";
const END: &str = "*** End Patch";
const ADD: &str = "*** Add File:";
const DELETE: &str = "*** Delete File:";
const UPDATE: &str = "*** Update File:";
const MOVE: &str = "*** Move to:";
const LAST: &str = "*** End of File";

/// A line of a patch that says nothing the format knows, counted from 1.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Misread {
    pub line: usize,
    pub why: &'static str,
}

impl std::fmt::Display for Misread {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "line {} of the patch: {}", self.line, self.why)
    }
}

/// What `patch` does, file by file. What stands around it (a shell's `<<'EOF'`, a code fence) and a
/// missing first or last line are passed over.
pub fn parse(patch: &str) -> Result<Vec<Change>, Misread> {
    let lines: Vec<&str> = patch.lines().collect();
    let begin = lines
        .iter()
        .position(|line| line.trim() == BEGIN)
        .map_or(0, |at| at + 1);
    let end = lines
        .iter()
        .rposition(|line| line.trim() == END)
        .unwrap_or(lines.len());
    let mut out: Vec<Change> = Vec::new();
    for (at, line) in lines.iter().enumerate().take(end).skip(begin) {
        let wrong = |why| Misread { line: at + 1, why };
        if let Some(path) = named(line, ADD) {
            out.push(Change::Add {
                path: path.ok_or_else(|| wrong("the file has no name"))?,
                text: String::new(),
            });
        } else if let Some(path) = named(line, DELETE) {
            out.push(Change::Delete {
                path: path.ok_or_else(|| wrong("the file has no name"))?,
            });
        } else if let Some(path) = named(line, UPDATE) {
            out.push(Change::Update {
                path: path.ok_or_else(|| wrong("the file has no name"))?,
                to: None,
                hunks: Vec::new(),
            });
        } else if let Some(change) = out.last_mut() {
            onto(change, line).map_err(wrong)?;
        } else if !line.trim().is_empty() {
            return Err(wrong(
                "it must begin with `*** Add File: `, `*** Update File: ` or `*** Delete File: ` and a path",
            ));
        }
    }
    for change in &mut out {
        if let Change::Update { to, hunks, .. } = change {
            // An `@@` with nothing under it changes nothing.
            hunks.retain(|hunk| !hunk.lines.is_empty());
            if hunks.is_empty() && to.is_none() {
                return Err(Misread {
                    line: end,
                    why: "a file to update has no lines that change",
                });
            }
        }
    }
    if out.is_empty() {
        return Err(Misread {
            line: 1,
            why: "it changes no file",
        });
    }
    Ok(out)
}

/// The path after `mark`, when the line has that mark.
fn named(line: &str, mark: &str) -> Option<Option<String>> {
    let path = line.trim().strip_prefix(mark)?.trim();
    Some((!path.is_empty()).then(|| path.to_owned()))
}

/// One line after a file's own line.
fn onto(change: &mut Change, line: &str) -> Result<(), &'static str> {
    match change {
        Change::Add { text, .. } => {
            let Some(line) = line.strip_prefix('+') else {
                return if line.trim().is_empty() {
                    Ok(())
                } else {
                    Err("each line of a file to add begins with `+`")
                };
            };
            text.push_str(line);
            text.push('\n');
            Ok(())
        }
        Change::Delete { .. } if line.trim().is_empty() => Ok(()),
        Change::Delete { .. } => Err("a file to delete has no lines"),
        Change::Update { to, hunks, .. } => {
            if let Some(path) = named(line, MOVE) {
                *to = Some(path.ok_or("the file has no new name")?);
                return Ok(());
            }
            if line.trim() == LAST {
                if let Some(hunk) = hunks.last_mut() {
                    hunk.last = true;
                }
                return Ok(());
            }
            if let Some(under) = line.strip_prefix("@@") {
                under_line(hunks, under);
                return Ok(());
            }
            let line = match line.split_at_checked(1) {
                Some((" ", rest)) => Line::Keep(rest.to_owned()),
                Some(("-", rest)) => Line::Take(rest.to_owned()),
                Some(("+", rest)) => Line::Put(rest.to_owned()),
                // An empty line that stays, whose blank was lost.
                None => Line::Keep(String::new()),
                Some(_) => {
                    return Err("a line of an update begins with a space, `-`, `+` or `@@`");
                }
            };
            if hunks.is_empty() {
                hunks.push(Hunk::default());
            }
            if let Some(hunk) = hunks.last_mut() {
                hunk.lines.push(line);
            }
            Ok(())
        }
    }
}

/// A new hunk under the line `@@` names; several such lines in a row name one place more closely.
fn under_line(hunks: &mut Vec<Hunk>, under: &str) {
    if hunks.last().is_none_or(|hunk| !hunk.lines.is_empty()) {
        hunks.push(Hunk::default());
    }
    let under = under.strip_prefix(' ').unwrap_or(under).trim_end();
    // `-12,7 +12,9 @@ fn main() {`: a diff's line numbers say nothing here, the line after them does.
    let under = match under.split_once("@@") {
        Some((numbers, rest)) if numbers.trim().starts_with('-') => rest.trim(),
        _ => under,
    };
    if !under.trim().is_empty()
        && let Some(hunk) = hunks.last_mut()
    {
        hunk.under.push(under.to_owned());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn keep(line: &str) -> Line {
        Line::Keep(line.to_owned())
    }

    #[test]
    fn a_patch_says_what_happens_to_each_file() {
        let patch = "*** Begin Patch\n*** Add File: docs/새 글.md\n+# 제목\n+\n+본문\n\
                     *** Update File: src/a.rs\n*** Move to: src/b.rs\n@@ impl A {\n@@ fn go(&self) {\n keep\n\n-old\n+new\n\
                     @@\n end\n*** End of File\n*** Delete File: gone.txt\n*** End Patch\n";
        let changes = parse(patch).unwrap();
        assert_eq!(
            changes[0],
            Change::Add {
                path: "docs/새 글.md".to_owned(),
                text: "# 제목\n\n본문\n".to_owned()
            }
        );
        assert_eq!(
            changes[1],
            Change::Update {
                path: "src/a.rs".to_owned(),
                to: Some("src/b.rs".to_owned()),
                hunks: vec![
                    Hunk {
                        under: vec!["impl A {".to_owned(), "fn go(&self) {".to_owned()],
                        lines: vec![
                            keep("keep"),
                            keep(""),
                            Line::Take("old".to_owned()),
                            Line::Put("new".to_owned())
                        ],
                        last: false,
                    },
                    Hunk {
                        under: Vec::new(),
                        lines: vec![keep("end")],
                        last: true,
                    }
                ],
            }
        );
        assert_eq!(
            changes[2],
            Change::Delete {
                path: "gone.txt".to_owned()
            }
        );
    }

    #[test]
    fn what_stands_around_a_patch_is_passed_over() {
        let body = "*** Update File: a\n-x\n+y\n";
        let bare = parse(body).unwrap();
        for patch in [
            format!("*** Begin Patch\n{body}*** End Patch"),
            format!("apply_patch <<'EOF'\n*** Begin Patch\n{body}*** End Patch\nEOF\n"),
            format!("```\n*** Begin Patch\n{body}*** End Patch\n```"),
            format!(
                "*** Begin Patch\r\n{}*** End Patch\r\n",
                body.replace('\n', "\r\n")
            ),
        ] {
            assert_eq!(parse(&patch).unwrap(), bare, "{patch}");
        }
    }

    #[test]
    fn a_diffs_line_numbers_are_not_a_place() {
        let patch = "*** Update File: a\n@@ -12,7 +12,9 @@ fn main() {\n-x\n+y\n@@ -30,2 +32,2 @@\n-z\n+w\n";
        let Change::Update { hunks, .. } = &parse(patch).unwrap()[0] else {
            panic!("an update");
        };
        assert_eq!(hunks[0].under, ["fn main() {"]);
        assert!(hunks[1].under.is_empty());
    }

    #[test]
    fn a_line_the_format_does_not_know_is_named() {
        let line = |patch: &str| parse(patch).unwrap_err().line;
        assert_eq!(line("*** Begin Patch\nhello\n*** End Patch"), 2);
        assert_eq!(line("*** Add File: a\nno plus\n"), 2);
        assert_eq!(line("*** Update File: a\n-x\n*y\n"), 3);
        assert_eq!(line("*** Delete File: a\n-x\n"), 2);
        assert_eq!(line("*** Update File:\n"), 1);
        assert_eq!(parse("").unwrap_err().why, "it changes no file");
        assert!(parse("*** Update File: a\n@@ fn x\n").is_err());
        // Moving a file without changing it is a change.
        assert!(parse("*** Update File: a\n*** Move to: b\n").is_ok());
    }
}
