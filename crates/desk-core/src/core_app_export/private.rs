//! What looks private in an app's text before it leaves the desk (ADR 0961): mail addresses, phone
//! numbers and the paths of a person's home folder are listed for the person to look at; anything
//! shaped like a key stops the export and is named by its file, line and kind, never by its text.
//! Shapes, not proof: a list to look at, and for keys the shapes keys are known to take.

use std::sync::OnceLock;

use desk_bridge::{AppPrivateFinding, AppPrivateKind};
use regex::Regex;

/// The most findings one export lists, and the most characters of each.
const MOST: usize = 200;
const LONGEST: usize = 200;

/// The shapes keys take, by what each is, as a sentence names it.
const KEYS: [(&str, &str); 9] = [
    ("a private key", r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----"),
    ("an AWS access key", r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b"),
    (
        "a GitHub token",
        r"\b(?:gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{60,})\b",
    ),
    ("a Slack token", r"\bxox[abposr]-[A-Za-z0-9-]{10,}"),
    ("a Google API key", r"\bAIza[0-9A-Za-z_-]{35}"),
    ("a Stripe key", r"\b[rs]k_(?:live|test)_[0-9A-Za-z]{16,}"),
    ("an API key", r"\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}"),
    (
        "a JSON web token",
        r"\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}",
    ),
    (
        "a secret written in the code",
        r#"(?i)\b(?:api[_-]?key|secret|token|password|passwd)\b["']?\s*[:=]\s*["'][A-Za-z0-9_\-+/=.]{20,}["']"#,
    ),
];

/// The key shapes, compiled; each one compiles (`every_shape_compiles`).
fn keys_shapes() -> &'static [(&'static str, Regex)] {
    static SHAPES: OnceLock<Vec<(&str, Regex)>> = OnceLock::new();
    SHAPES.get_or_init(|| {
        KEYS.iter()
            .filter_map(|(kind, shape)| Some((*kind, Regex::new(shape).ok()?)))
            .collect()
    })
}

/// The shapes of what else looks private, by what each is.
const LOOKS: [(AppPrivateKind, &str); 3] = [
    (
        AppPrivateKind::Mail,
        r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b",
    ),
    // International (+82 10-1234-5678), national with its separators (010-1234-5678,
    // 020 7946 0958) and North American ((555) 123-4567, 555-123-4567).
    (
        AppPrivateKind::Phone,
        r"\+\d{1,3}(?:[ .-]?\(?\d{1,4}\)?){2,5}|\(?\b0\d{1,3}\)?[ .-]\d{3,4}[ .-]\d{4}\b|\(\d{3}\) ?\d{3}[ .-]\d{4}\b|\b\d{3}[.-]\d{3}[.-]\d{4}\b",
    ),
    (
        AppPrivateKind::Home,
        r#"/(?:Users|home)/[^/\s"'`<>]+|\b[A-Za-z]:(?:\\\\|\\)Users(?:\\\\|\\)[^\\\s"'`<>]+"#,
    ),
];

/// The other shapes, compiled; each one compiles (`every_shape_compiles`).
fn looks_shapes() -> &'static [(AppPrivateKind, Regex)] {
    static SHAPES: OnceLock<Vec<(AppPrivateKind, Regex)>> = OnceLock::new();
    SHAPES.get_or_init(|| {
        LOOKS
            .iter()
            .filter_map(|(kind, shape)| Some((*kind, Regex::new(shape).ok()?)))
            .collect()
    })
}

/// The line `at` is on in `text`, counted from 1.
fn line_of(text: &str, at: usize) -> u64 {
    let before = text[..at].bytes().filter(|b| *b == b'\n').count();
    u64::try_from(before).unwrap_or(u64::MAX).saturating_add(1)
}

/// What looks like a key in `text`, as `<file> line <n> (a <kind>)`: never the key itself.
/// One line says the first shape of `KEYS` it holds: the most particular.
pub(super) fn keys(file: &str, text: &str) -> Vec<String> {
    let mut found: Vec<(u64, usize, &str)> = keys_shapes()
        .iter()
        .enumerate()
        .flat_map(|(n, (kind, shape))| {
            shape
                .find_iter(text)
                .map(move |m| (line_of(text, m.start()), n, *kind))
        })
        .collect();
    found.sort_unstable();
    found.dedup_by_key(|(line, _, _)| *line);
    found
        .into_iter()
        .map(|(line, _, kind)| format!("{file} line {line} ({kind})"))
        .collect()
}

/// What else looks private in `text`, in the order it comes, at most `MOST`.
pub(super) fn looks(file: &str, text: &str) -> Vec<AppPrivateFinding> {
    let mut found: Vec<(usize, AppPrivateKind, &str)> = looks_shapes()
        .iter()
        .flat_map(|(kind, shape)| {
            shape
                .find_iter(text)
                .map(move |m| (m.start(), *kind, m.as_str()))
        })
        .filter(|(_, kind, text)| {
            *kind != AppPrivateKind::Phone || (8..=15).contains(&digits(text))
        })
        .collect();
    found.sort_by_key(|(at, _, _)| *at);
    found
        .into_iter()
        .take(MOST)
        .map(|(at, kind, said)| AppPrivateFinding {
            file: file.to_owned(),
            line: line_of(text, at),
            kind,
            text: said.trim().chars().take(LONGEST).collect(),
        })
        .collect()
}

fn digits(text: &str) -> usize {
    text.chars().filter(char::is_ascii_digit).count()
}

#[cfg(test)]
mod tests {
    use super::{KEYS, LOOKS, keys, keys_shapes, looks, looks_shapes};
    use desk_bridge::AppPrivateKind;

    #[test]
    fn every_shape_compiles() {
        assert_eq!(keys_shapes().len(), KEYS.len());
        assert_eq!(looks_shapes().len(), LOOKS.len());
    }

    fn kinds(text: &str) -> Vec<(AppPrivateKind, String)> {
        looks("a.js", text)
            .into_iter()
            .map(|f| (f.kind, f.text))
            .collect()
    }

    #[test]
    fn mail_phones_and_homes_are_found_where_they_are() {
        use AppPrivateKind::{Home, Mail, Phone};
        assert_eq!(
            kinds("to: ana@example.org"),
            [(Mail, "ana@example.org".into())]
        );
        for phone in [
            "+82 10-1234-5678",
            "010-1234-5678",
            "(555) 123-4567",
            "555-123-4567",
            "+44 20 7946 0958",
        ] {
            assert_eq!(
                kinds(&format!("call {phone} now")),
                [(Phone, phone.into())],
                "{phone}"
            );
        }
        assert_eq!(kinds("\"/Users/ana/x\""), [(Home, "/Users/ana".into())]);
        assert_eq!(kinds("'/home/ana/x'"), [(Home, "/home/ana".into())]);
        assert_eq!(
            kinds(r#""C:\\Users\\ana\\x""#),
            [(Home, r"C:\\Users\\ana".into())]
        );
        let found = looks("a.js", "one\ntwo ana@example.org");
        assert_eq!(found[0].line, 2);
    }

    #[test]
    fn code_is_not_mistaken_for_what_is_private() {
        for text in [
            "@media (max-width: 600px) {}",
            "import x from \"@endue-ai/ui\";",
            "const when = \"2026-12-24\";",
            "const n = 1234567890123456789;",
            "version 1.2.3",
            "color: #123456;",
            "const big = 12345678;",
        ] {
            assert!(kinds(text).is_empty(), "{text}: {:?}", kinds(text));
        }
    }

    #[test]
    fn keys_are_named_by_kind_and_line_never_by_their_text() {
        let aws = format!("AKIA{}", "Q7".repeat(8));
        let said = keys("a.js", &format!("x\nconst k = \"{aws}\";"));
        assert_eq!(said, ["a.js line 2 (an AWS access key)"]);
        let block = format!("-----BEGIN {} KEY-----", "RSA PRIVATE");
        assert_eq!(keys("k.pem", &block), ["k.pem line 1 (a private key)"]);
        let written = format!("const password = \"{}\";", "x1".repeat(12));
        assert_eq!(
            keys("a.js", &written),
            ["a.js line 1 (a secret written in the code)"]
        );
        assert!(keys("a.js", "const token = await ask();").is_empty());
        assert!(keys("a.js", "const skip = \"sk-short\";").is_empty());
    }
}
