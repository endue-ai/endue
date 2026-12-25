//! Where some lines are among a file's, although they were not copied to the letter: as they are, then
//! without the blanks at their ends, then without their indentation, then with plain quotes, dashes
//! and spaces for the typographic ones a model may have written.

/// How alike two lines must be, the strictest first.
const LIKE: [fn(&str, &str) -> bool; 4] = [
    |a, b| a == b,
    |a, b| a.trim_end() == b.trim_end(),
    |a, b| a.trim() == b.trim(),
    |a, b| plain(a.trim()) == plain(b.trim()),
];

/// Lines found in a file.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Seen {
    /// The first of them, counted from 0.
    pub at: usize,
    /// Whether their indentation is as it was written.
    pub indented: bool,
}

/// Where `wanted` is in `lines` from `from` on, the first place of the strictest likeness; the end of
/// the file is tried first when `last` says they are its last lines.
pub(crate) fn seek(lines: &[&str], wanted: &[&str], from: usize, last: bool) -> Option<Seen> {
    let end = lines.len().checked_sub(wanted.len())?;
    LIKE.iter().enumerate().find_map(|(how, like)| {
        let is = |at: &usize| {
            lines[*at..*at + wanted.len()]
                .iter()
                .zip(wanted)
                .all(|(a, b)| like(a, b))
        };
        let at = if last && end >= from && is(&end) {
            Some(end)
        } else {
            (from..=end).find(is)
        };
        at.map(|at| Seen {
            at,
            indented: how < 2,
        })
    })
}

/// How many places in `lines` the lines `wanted` are at, blanks at their ends aside.
pub(crate) fn places(lines: &[&str], wanted: &[&str]) -> Vec<usize> {
    if wanted.is_empty() || wanted.len() > lines.len() {
        return Vec::new();
    }
    (0..=lines.len() - wanted.len())
        .filter(|at| {
            lines[*at..*at + wanted.len()]
                .iter()
                .zip(wanted)
                .all(|(a, b)| a.trim_end() == b.trim_end())
        })
        .collect()
}

/// The first line of `lines`, counted from 1, that is like the first of `wanted` that says anything:
/// where whoever missed should look again.
pub(crate) fn near(lines: &[&str], wanted: &[&str]) -> Option<usize> {
    let first = plain(
        wanted
            .iter()
            .map(|line| line.trim())
            .find(|line| !line.is_empty())?,
    );
    lines
        .iter()
        .position(|line| plain(line.trim()) == first)
        .map(|at| at + 1)
}

fn plain(line: &str) -> String {
    line.chars()
        .map(|letter| match letter {
            '\u{2010}'..='\u{2015}' | '\u{2212}' => '-',
            '\u{2018}'..='\u{201b}' => '\'',
            '\u{201c}'..='\u{201f}' => '"',
            '\u{a0}' | '\u{2002}'..='\u{200a}' | '\u{202f}' | '\u{205f}' | '\u{3000}' => ' ',
            other => other,
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_strictest_likeness_wins_over_the_first_place() {
        let lines = ["  a", "a ", "a"];
        assert_eq!(seek(&lines, &["a"], 0, false).unwrap().at, 2);
        assert_eq!(seek(&lines, &["a"], 3, false), None);
        assert_eq!(seek(&["  a", "a "], &["a"], 0, false).unwrap().at, 1);
        let loose = seek(&["  a"], &["a"], 0, false).unwrap();
        assert!(!loose.indented);
        assert!(seek(&["say \u{201c}hi\u{201d}"], &["say \"hi\""], 0, false).is_some());
    }

    #[test]
    fn the_last_lines_are_looked_for_at_the_end_first() {
        let lines = ["}", "x", "}"];
        assert_eq!(seek(&lines, &["}"], 0, true).unwrap().at, 2);
        assert_eq!(seek(&lines, &["}"], 0, false).unwrap().at, 0);
        assert_eq!(seek(&lines, &["x"], 0, true).unwrap().at, 1);
        assert_eq!(seek(&[], &["x"], 0, true), None);
    }
}
