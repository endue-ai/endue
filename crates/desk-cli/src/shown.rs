//! What the CLI prints, as text a terminal shows as text.

/// `line` as a terminal shows it as text: what an app, a page or an agent wrote cannot move the
/// cursor, retitle the window, reach the clipboard or turn the line around. Control characters but
/// tab and newline, and those nobody sees, show as JSON writes them (`\u202e`), so a line of JSON
/// says the same as before.
pub(crate) fn shown(line: &str) -> String {
    let mut out = String::with_capacity(line.len());
    for c in line.chars() {
        if (c.is_control() && c != '\t' && c != '\n') || desk_text::hidden(c) {
            for unit in c.encode_utf16(&mut [0; 2]) {
                out.push_str(&format!("\\u{unit:04x}"));
            }
        } else {
            out.push(c);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::shown;

    #[test]
    fn a_line_shows_its_control_characters_as_text() {
        assert_eq!(shown("ok\ttab"), "ok\ttab");
        assert_eq!(
            shown("a\u{1b}]52;c;eA==\u{7}b"),
            "a\\u001b]52;c;eA==\\u0007b"
        );
        assert_eq!(
            shown("gpj\u{202e}.exe 👩\u{200d}💻"),
            "gpj\\u202e.exe 👩\u{200d}💻"
        );
    }

    #[test]
    fn a_line_of_json_says_the_same_as_before() {
        let said = serde_json::json!({ "name": "준\u{202e}\u{9b}2K\u{e0041}", "n": 1 });
        let line = shown(&said.to_string());
        assert_eq!(line, r#"{"n":1,"name":"준\u202e\u009b2K\udb40\udc41"}"#);
        assert_eq!(
            serde_json::from_str::<serde_json::Value>(&line).unwrap(),
            said
        );
    }
}
