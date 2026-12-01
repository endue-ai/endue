//! What the CLI prints, as text a terminal shows as text.

/// `line` as a terminal shows it as text: what an app, a page or an agent wrote cannot move the
/// cursor, retitle the window or reach the clipboard. Control characters but tab and newline show
/// as `\u{..}`.
pub(crate) fn shown(line: &str) -> String {
    line.chars()
        .map(|c| {
            if c.is_control() && c != '\t' && c != '\n' {
                format!("\\u{{{:x}}}", c as u32)
            } else {
                c.to_string()
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_line_shows_its_control_characters_as_text() {
        assert_eq!(super::shown("ok\ttab"), "ok\ttab");
        assert_eq!(
            super::shown("a\u{1b}]52;c;eA==\u{7}b"),
            "a\\u{1b}]52;c;eA==\\u{7}b"
        );
    }
}
